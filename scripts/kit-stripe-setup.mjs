// KIT-032: what a site's Stripe account gets at deploy besides the webhook.
// Called by scripts/kit-stripe.mjs. Each function takes the Stripe client
// and the database client it works with, so it can be tried without either
// service.

/**
 * The kit's example offer (J11, J36, J41): the four demo products, with the
 * prices the selling pages show. The offers after the purchase charge the
 * "upsell" price; "standard" is the regular price.
 */
export const DEMO_PRODUCTS = [
  {
    key: "main-product",
    name: "Demo Main Product",
    description: "The complete step-by-step guide, with lifetime access.",
    image: "/template/product-main.svg",
    prices: [{ variant: "standard", amount: 3700 }],
  },
  {
    key: "order-bump",
    name: "Demo Order Bump",
    description:
      "Add the fast track and get your first result in half the time. One payment, yours to keep.",
    image: "/template/product-bump.svg",
    prices: [{ variant: "standard", amount: 7700 }],
  },
  {
    key: "upsell-1",
    name: "Demo Upsell 1",
    description: "The complete step-by-step system.",
    image: "/template/cover-upsell-1.svg",
    prices: [
      { variant: "standard", amount: 49700 },
      { variant: "upsell", amount: 19700 },
    ],
  },
  {
    key: "upsell-2",
    name: "Demo Upsell 2",
    description: "The done-for-you pack.",
    image: "/template/cover-upsell-2.svg",
    prices: [
      { variant: "standard", amount: 19700 },
      { variant: "upsell", amount: 9700 },
    ],
  },
];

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
 * Makes the demo products in a Stripe sandbox and in the site's database.
 *
 * Only in test mode, and only for a product key the database does not hold
 * yet. A product the site already has is never touched, so a site that has
 * changed its products keeps them. A Stripe product left from an earlier
 * run is found by its key and used again.
 */
export async function ensureDemoProducts(stripe, client, mode) {
  if (mode !== "test") return { skipped: "not a sandbox", made: [], kept: [] };

  const keys = DEMO_PRODUCTS.map((spec) => spec.key);
  const existing = await client.query(
    "select key from public.products where key = any($1::text[])",
    [keys],
  );
  const have = new Set(existing.rows.map((row) => row.key));
  const todo = DEMO_PRODUCTS.filter((spec) => !have.has(spec.key));
  const kept = DEMO_PRODUCTS.filter((spec) => have.has(spec.key)).map((spec) => spec.key);
  if (todo.length === 0) return { skipped: null, made: [], kept };

  const stripeProducts = await listAll(stripe.products.list({ limit: 100 }));
  const made = [];

  for (const spec of todo) {
    let product =
      stripeProducts.find(
        (entry) => entry.active !== false && entry.metadata?.site_kit_key === spec.key,
      ) ?? null;
    if (!product) {
      product = await stripe.products.create({
        name: spec.name,
        description: spec.description,
        metadata: { site_kit: "1", site_kit_key: spec.key },
      });
    }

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

    const standard = spec.prices.find((wanted) => wanted.variant === "standard");
    const standardPrice = priceFor.standard;
    const currentDefault =
      typeof product.default_price === "string"
        ? product.default_price
        : (product.default_price?.id ?? null);
    if (currentDefault !== standardPrice.id) {
      await stripe.products.update(product.id, { default_price: standardPrice.id });
    }

    await client.query("begin");
    try {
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
          standardPrice.id,
          standard.amount,
          CURRENCY,
          spec.image,
        ],
      );
      const productId = inserted.rows[0].id;
      for (const wanted of spec.prices) {
        await client.query(
          `insert into public.product_prices
             (product_id, variant, stripe_price_id, amount, currency)
           values ($1, $2, $3, $4, $5)`,
          [productId, wanted.variant, priceFor[wanted.variant].id, wanted.amount, CURRENCY],
        );
      }
      await client.query("commit");
    } catch (err) {
      await client.query("rollback").catch(() => {});
      throw err;
    }
    made.push(spec.key);
  }

  return { skipped: null, made, kept };
}
