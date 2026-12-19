// KIT-032: what a site's Stripe account gets at deploy besides the webhook.
// Called by scripts/kit-stripe.mjs. Each function takes the Stripe client
// and the database client it works with, so it can be tried without either
// service.

import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

/**
 * KIT-038 (J107, J109): the site's products come from kit.products.json at
 * the root of the site: for each of the four keys a name, a description, a
 * picture and a price in dollars. The two offers after the purchase also
 * have an "offerPrice", which is what those pages charge; "price" is the
 * regular price they show. A site owner changes that file, and the next
 * deploy brings Stripe and the site's database in line with it.
 */
const PRODUCTS_FILE = new URL("../kit.products.json", import.meta.url);

const PRODUCT_KEYS = ["main-product", "order-bump", "upsell-1", "upsell-2"];

/** Dollars to cents. Null when the value is not a price. */
function cents(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value <= 0 || value > 99999) return null;
  return Math.round(value * 100);
}

/**
 * Reads the text of kit.products.json. Returns the products that can be
 * used, and one line for each that cannot. It never throws.
 */
export function parseProducts(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { specs: [], problems: ["kit.products.json is not valid JSON"] };
  }
  if (data == null || typeof data !== "object" || Array.isArray(data)) {
    return { specs: [], problems: ["kit.products.json does not hold the products"] };
  }

  const specs = [];
  const problems = [];
  for (const key of PRODUCT_KEYS) {
    const entry = data[key];
    if (entry == null || typeof entry !== "object") {
      problems.push(`${key} is missing`);
      continue;
    }
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    const description = typeof entry.description === "string" ? entry.description.trim() : "";
    const image =
      typeof entry.image === "string" && entry.image.trim().length > 0 ? entry.image.trim() : null;
    const standard = cents(entry.price);
    if (name.length === 0 || standard == null) {
      problems.push(`${key} needs a name and a price`);
      continue;
    }
    const prices = [{ variant: "standard", amount: standard }];
    if (entry.offerPrice != null) {
      const offer = cents(entry.offerPrice);
      if (offer == null) {
        problems.push(`${key} has an offerPrice that is not a price`);
        continue;
      }
      prices.push({ variant: "upsell", amount: offer });
    }
    specs.push({ key, name, description, image, prices });
  }
  return { specs, problems };
}

/** The products of this site, read from kit.products.json. It never throws. */
export function readProducts() {
  let text;
  try {
    text = readFileSync(PRODUCTS_FILE, "utf8");
  } catch {
    return { specs: [], problems: ["kit.products.json could not be read"] };
  }
  return parseProducts(text);
}

const CURRENCY = "usd";

async function listAll(listing) {
  const out = [];
  for await (const item of listing) out.push(item);
  return out;
}

/**
 * Registers the site's domain with Stripe, which Apple Pay requires on a
 * page that uses Stripe's own fields. A domain that is already there is
 * left as it is, also when the account's owner has switched it off.
 */
export async function ensureDomain(stripe, domain) {
  const listed = await listAll(stripe.paymentMethodDomains.list({ limit: 100 }));
  let found = listed.find((entry) => entry.domain_name === domain) ?? null;
  let made = false;
  if (!found) {
    found = await stripe.paymentMethodDomains.create({ domain_name: domain });
    made = true;
  }
  return { made, applePay: found?.apple_pay?.status ?? "unknown" };
}

/**
 * KIT-039: a name of its own for this website, kept in its database. An owner
 * may run several websites of this kit on one Stripe account, and each has a
 * product with the key "main-product". The name on a Stripe product says
 * which website it belongs to, so one website never takes or renames the
 * product of another.
 */
const SITE_SETTING = "site_id";

export async function siteIdOf(client) {
  const read = () =>
    client.query("select value from public.kit_settings where key = $1", [SITE_SETTING]);
  const found = await read();
  if (found.rows[0]?.value) return found.rows[0].value;
  await client.query(
    `insert into public.kit_settings (key, value, updated_at)
     values ($1, $2, now())
     on conflict (key) do nothing`,
    [SITE_SETTING, randomUUID()],
  );
  return (await read()).rows[0].value;
}

/**
 * The Stripe product of a key: the one the site already uses, one of this
 * website left from an earlier run, or a new one. A product made before
 * KIT-039 carries no website's name: it is taken only on a sandbox, which
 * belongs to one website.
 */
async function stripeProductFor(stripe, spec, knownId, listed, site, mode) {
  let product = null;
  if (knownId) {
    try {
      product = await stripe.products.retrieve(knownId);
    } catch (err) {
      if (err?.code !== "resource_missing" && err?.statusCode !== 404) throw err;
    }
    if (product && (product.deleted === true || product.active === false)) product = null;
  }
  if (!product) {
    const all = await listed();
    const mine = (entry) =>
      entry.metadata?.site_kit_site === site ||
      (mode === "test" && entry.metadata?.site_kit_site == null);
    product =
      all.find(
        (entry) =>
          entry.active !== false && entry.metadata?.site_kit_key === spec.key && mine(entry),
      ) ?? null;
  }
  if (!product) {
    return await stripe.products.create({
      name: spec.name,
      ...(spec.description ? { description: spec.description } : {}),
      metadata: { site_kit: "1", site_kit_key: spec.key, site_kit_site: site },
    });
  }
  if (product.name !== spec.name || (product.description ?? "") !== spec.description) {
    product = await stripe.products.update(product.id, {
      name: spec.name,
      description: spec.description,
    });
  }
  return product;
}

/** One Stripe price for each price of the product, and the regular one as the product's default. */
async function stripePricesFor(stripe, product, spec) {
  const stripePrices = await listAll(
    stripe.prices.list({ product: product.id, active: true, limit: 100 }),
  );
  const priceFor = {};
  for (const wanted of spec.prices) {
    let price =
      stripePrices.find(
        (entry) =>
          entry.type === "one_time" &&
          entry.currency === CURRENCY &&
          entry.unit_amount === wanted.amount &&
          entry.nickname === wanted.variant,
      ) ?? null;
    if (!price) {
      price = await stripe.prices.create({
        product: product.id,
        unit_amount: wanted.amount,
        currency: CURRENCY,
        nickname: wanted.variant,
        metadata: { site_kit: "1" },
      });
    }
    priceFor[wanted.variant] = price;
  }

  const currentDefault =
    typeof product.default_price === "string"
      ? product.default_price
      : (product.default_price?.id ?? null);
  if (currentDefault !== priceFor.standard.id) {
    await stripe.products.update(product.id, { default_price: priceFor.standard.id });
  }
  return priceFor;
}

/** KIT-039: the setting that says which Stripe account the products in the database were made in. */
const ACCOUNT_SETTING = "stripe_products_account";

/**
 * KIT-039: a name for the Stripe account a site is on: the mode and a short
 * hash of the publishable key. That key names the account and is not a
 * secret. A site starts on a sandbox and is later connected to its owner's
 * own account, and the product ids of one account mean nothing in the other.
 */
export function accountMark(mode, publishableKey) {
  const key = typeof publishableKey === "string" ? publishableKey.trim() : "";
  if (key.length === 0) return mode;
  return `${mode}:${createHash("sha256").update(key).digest("hex").slice(0, 16)}`;
}

/**
 * Brings Stripe and the site's database in line with kit.products.json.
 *
 * In the account the site is on: its sandbox, or its owner's own account once
 * that is connected (KIT-039). A product the database does not hold yet is made. A
 * product whose name, description, picture or prices differ from the file
 * is changed to match it. A product that already matches is not touched,
 * and nothing is asked of Stripe for it. One product that fails does not
 * stop the others. A Stripe price is never changed: a new amount gets a
 * new price, and the old one stays in Stripe.
 */
export async function ensureProducts(
  stripe,
  client,
  mode,
  specs,
  publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
) {
  const result = { skipped: null, made: [], changed: [], kept: [], failed: [] };
  if (mode !== "test" && mode !== "live") return { ...result, skipped: "no Stripe account" };
  if (specs.length === 0) return result;

  // KIT-039: the products the database holds may have been made in another
  // Stripe account: the sandbox the site started on, when it now runs on its
  // owner's own account. Then every product is looked up or made in the
  // account of today, and its row takes the ids of that account.
  const mark = accountMark(mode, publishableKey);
  const marked = await client.query("select value from public.kit_settings where key = $1", [
    ACCOUNT_SETTING,
  ]);
  const before = marked.rows[0]?.value ?? null;
  const moved = before == null ? mode === "live" : before !== mark;
  const site = await siteIdOf(client);

  const keys = specs.map((spec) => spec.key);
  const existing = await client.query(
    `select id, key, name, description, image_url, stripe_product_id, price_amount
       from public.products where key = any($1::text[])`,
    [keys],
  );
  const rows = new Map(existing.rows.map((row) => [row.key, row]));
  const amounts = new Map();
  if (rows.size > 0) {
    const priced = await client.query(
      `select product_id, variant, amount from public.product_prices
        where product_id = any($1::uuid[])`,
      [[...rows.values()].map((row) => row.id)],
    );
    for (const row of priced.rows) {
      amounts.set(`${row.product_id}:${row.variant}`, Number(row.amount));
    }
  }

  let all = null;
  const listed = async () => {
    if (all == null) all = await listAll(stripe.products.list({ limit: 100 }));
    return all;
  };

  for (const spec of specs) {
    const standard = spec.prices.find((wanted) => wanted.variant === "standard");
    const row = rows.get(spec.key) ?? null;
    if (row) {
      const sameWords =
        row.name === spec.name &&
        (row.description ?? "") === spec.description &&
        (row.image_url ?? null) === spec.image;
      const samePrices =
        Number(row.price_amount) === standard.amount &&
        spec.prices.every(
          (wanted) => amounts.get(`${row.id}:${wanted.variant}`) === wanted.amount,
        );
      if (sameWords && samePrices && !moved) {
        result.kept.push(spec.key);
        continue;
      }
    }

    try {
      const product = await stripeProductFor(
        stripe,
        spec,
        row?.stripe_product_id ?? null,
        listed,
        site,
        mode,
      );
      const priceFor = await stripePricesFor(stripe, product, spec);

      await client.query("begin");
      try {
        let productId = row?.id ?? null;
        if (productId == null) {
          const inserted = await client.query(
            `insert into public.products
               (key, name, description, stripe_product_id, stripe_default_price_id,
                product_type, price_amount, currency, is_active, image_url)
             values ($1, $2, $3, $4, $5, 'one_time', $6, $7, true, $8)
             returning id`,
            [
              spec.key,
              spec.name,
              spec.description,
              product.id,
              priceFor.standard.id,
              standard.amount,
              CURRENCY,
              spec.image,
            ],
          );
          productId = inserted.rows[0].id;
        } else {
          await client.query(
            `update public.products
                set name = $2, description = $3, stripe_product_id = $4,
                    stripe_default_price_id = $5, price_amount = $6, currency = $7,
                    image_url = $8
              where id = $1`,
            [
              productId,
              spec.name,
              spec.description,
              product.id,
              priceFor.standard.id,
              standard.amount,
              CURRENCY,
              spec.image,
            ],
          );
        }
        for (const wanted of spec.prices) {
          await client.query(
            `insert into public.product_prices
               (product_id, variant, stripe_price_id, amount, currency)
             values ($1, $2, $3, $4, $5)
             on conflict (product_id, variant) do update
               set stripe_price_id = excluded.stripe_price_id,
                   amount = excluded.amount,
                   currency = excluded.currency`,
            [productId, wanted.variant, priceFor[wanted.variant].id, wanted.amount, CURRENCY],
          );
        }
        await client.query("commit");
      } catch (err) {
        await client.query("rollback").catch(() => {});
        throw err;
      }
      (row ? result.changed : result.made).push(spec.key);
    } catch (err) {
      result.failed.push({ key: spec.key, err });
    }
  }

  // KIT-039: remember the account, once every product is in it.
  if (result.failed.length === 0 && before !== mark) {
    await client.query(
      `insert into public.kit_settings (key, value, updated_at)
       values ($1, $2, now())
       on conflict (key) do update set value = excluded.value, updated_at = now()`,
      [ACCOUNT_SETTING, mark],
    );
  }

  return result;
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
//
// KIT-039: an owner may run several websites of this kit on one Stripe account.
// So the only endpoint that is ever removed for having another address is the
// one this website registered itself, before its address changed. An endpoint
// of another website stays.
export async function ensureWebhook(stripe, client, mode, url) {
  const secretKey = `stripe_webhook_secret_${mode}`;
  const urlKey = `stripe_webhook_url_${mode}`;

  const listed = await stripe.webhookEndpoints.list({ limit: 100 });
  const ours = listed.data.filter((endpoint) => endpoint.metadata?.site_kit === "1");
  const storedSecret = await readSetting(client, secretKey);
  const storedUrl = await readSetting(client, urlKey);

  for (const endpoint of ours) {
    if (endpoint.url !== url && storedUrl != null && endpoint.url === storedUrl) {
      await stripe.webhookEndpoints.del(endpoint.id);
    }
  }

  const matching = ours.find((endpoint) => endpoint.url === url);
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
