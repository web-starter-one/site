import Stripe from "stripe";
import { connect, databaseUrl } from "./kit-db.mjs";
import { ensureDomain, ensureProducts, readProducts } from "./kit-stripe-setup.mjs";

function modeOf(key) {
  if (!key) return null;
  if (key.startsWith("sk_test") || key.startsWith("rk_test")) return "test";
  if (key.startsWith("sk_live") || key.startsWith("rk_live")) return "live";
  return null;
}

function set(name) {
  const value = process.env[name];
  return typeof value === "string" && value.length > 0;
}

function redact(text) {
  let out = String(text ?? "");
  for (const name of [
    "POSTGRES_URL_NON_POOLING",
    "POSTGRES_URL",
    "POSTGRES_PASSWORD",
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "SUPABASE_SERVICE_ROLE_KEY",
  ]) {
    const value = process.env[name];
    if (typeof value === "string" && value.length > 0) {
      out = out.split(value).join("");
    }
  }
  out = out.replace(/postgres(?:ql)?:\/\/\S+/gi, "");
  out = out.replace(/whsec_\S+/g, "");
  out = out.replace(/\b(?:sk|rk)_(?:test|live)_\S+/g, "");
  return out;
}

function failLine(err, step = "") {
  const code = err?.code ?? err?.statusCode ?? err?.status ?? "";
  let message = redact(err?.message ?? err ?? "");
  const secret = err?.secret;
  if (typeof secret === "string" && secret.length > 0) {
    message = message.split(secret).join("");
  }
  const label = step ? `${step}: ` : "";
  return `kit-stripe: FAILED ${label}${code} ${message.slice(0, 200)}`.trim();
}

async function upsertSetting(client, key, value) {
  await client.query(
    `insert into public.kit_settings (key, value, updated_at)
     values ($1, $2, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, value],
  );
}

async function readSetting(client, key) {
  const result = await client.query(
    "select value from public.kit_settings where key = $1",
    [key],
  );
  return result.rows[0]?.value ?? null;
}

// The webhook: one endpoint of ours at the site's address, its secret kept
// in the site's database. Returns the line to print.
async function ensureWebhook(stripe, client, mode, url) {
  const secretKey = `stripe_webhook_secret_${mode}`;
  const urlKey = `stripe_webhook_url_${mode}`;

  const listed = await stripe.webhookEndpoints.list({ limit: 100 });
  const ours = listed.data.filter((endpoint) => endpoint.metadata?.site_kit === "1");

  for (const endpoint of ours) {
    if (endpoint.url !== url) {
      await stripe.webhookEndpoints.del(endpoint.id);
    }
  }

  const matching = ours.find((endpoint) => endpoint.url === url);
  const storedSecret = await readSetting(client, secretKey);
  const storedUrl = await readSetting(client, urlKey);
  if (matching && storedSecret && storedUrl === url) {
    return `kit-stripe: webhook kept (${mode})`;
  }

  if (matching) {
    await stripe.webhookEndpoints.del(matching.id);
  }

  const created = await stripe.webhookEndpoints.create({
    url,
    description: "Site kit",
    metadata: { site_kit: "1" },
    enabled_events: [
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded",
      "checkout.session.async_payment_failed",
      "payment_intent.succeeded",
      "invoice.paid",
      "invoice.payment_failed",
      "customer.subscription.updated",
      "customer.subscription.deleted",
    ],
  });

  const returnedSecret = created.secret;
  if (typeof returnedSecret !== "string" || returnedSecret.length === 0) {
    return "kit-stripe: FAILED missing_secret webhook secret was not returned";
  }

  await upsertSetting(client, secretKey, returnedSecret);
  await upsertSetting(client, urlKey, url);
  return `kit-stripe: webhook created (${mode})`;
}

// KIT-032: three steps, each on its own. A step that fails prints its line
// and the next one still runs; the build never fails here.
async function main() {
  const mode = modeOf(process.env.STRIPE_SECRET_KEY);
  const missing = [];
  if (!set("STRIPE_SECRET_KEY") || (mode !== "test" && mode !== "live")) {
    missing.push("STRIPE_SECRET_KEY");
  }
  if (!set("VERCEL_PROJECT_PRODUCTION_URL")) missing.push("VERCEL_PROJECT_PRODUCTION_URL");
  if (databaseUrl() == null) {
    if (!set("POSTGRES_URL_NON_POOLING")) missing.push("POSTGRES_URL_NON_POOLING");
    if (!set("POSTGRES_URL")) missing.push("POSTGRES_URL");
  }

  if (
    !set("STRIPE_SECRET_KEY") ||
    !set("VERCEL_PROJECT_PRODUCTION_URL") ||
    (mode !== "test" && mode !== "live") ||
    databaseUrl() == null
  ) {
    console.log(`kit-stripe: skipped, not set: ${missing.join(", ")}`);
    process.exit(0);
  }

  let client;
  try {
    client = await connect();
  } catch (err) {
    console.log(failLine(err));
    process.exit(0);
  }
  if (client == null) {
    console.log("kit-stripe: skipped, not set: POSTGRES_URL_NON_POOLING, POSTGRES_URL");
    process.exit(0);
  }

  const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

  // 1. The webhook.
  if (set("STRIPE_WEBHOOK_SECRET")) {
    console.log("kit-stripe: webhook secret is a setting, skipped");
  } else {
    try {
      console.log(
        await ensureWebhook(stripe, client, mode, `https://${domain}/api/webhooks/stripe`),
      );
    } catch (err) {
      console.log(failLine(err));
    }
  }

  // 2. The site's domain, for Apple Pay.
  try {
    const result = await ensureDomain(stripe, domain);
    console.log(
      `kit-stripe: domain ${result.made ? "registered" : "kept"} (${mode}), apple pay ${result.applePay}`,
    );
  } catch (err) {
    console.log(failLine(err, "domain"));
  }

  // 3. The products of kit.products.json, in a sandbox only (KIT-038).
  try {
    const { specs, problems } = readProducts();
    for (const problem of problems) {
      console.log(`kit-stripe: products, ${problem}`);
    }
    const result = await ensureProducts(stripe, client, mode, specs);
    if (result.skipped) {
      console.log(`kit-stripe: products skipped, ${result.skipped}`);
    } else {
      console.log(
        `kit-stripe: products made ${result.made.length}, changed ${result.changed.length}, kept ${result.kept.length}`,
      );
      for (const failure of result.failed) {
        console.log(failLine(failure.err, `product ${failure.key}`));
      }
    }
  } catch (err) {
    console.log(failLine(err, "products"));
  }

  await client.end().catch(() => {});
  process.exit(0);
}

main();
