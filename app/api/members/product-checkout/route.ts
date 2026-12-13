import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe/server";
import { EXCLUDED_PAYMENT_METHOD_TYPES } from "@/lib/stripe/payment-methods";
import {
  attributionToStripeMetadata,
  readAttributionFromCookies,
} from "@/lib/tracking/attribution";
import { persistCheckoutAttribution } from "@/lib/meta/checkout-attribution";
import { ensureStripeCustomer } from "@/lib/stripe/ensure-customer";
import { stripeChargeDescription } from "@/lib/stripe/merchant-label";
import { testStripeMetadata, isAnalyticsTestContext } from "@/lib/tracking/test-context";
import { MEMBERS_DASHBOARD_ONE_TIME_PRODUCTS } from "@/lib/members/dashboard-catalog";
import { PRODUCT_CONTENT } from "@/lib/members/product-content";
import { productIdsForKey } from "@/lib/products/catalog-access";
import {
  UPSELL_1_KEY,
  UPSELL_2_KEY,
  isProductKey,
  type ProductKey,
} from "@/lib/products/keys";
import { loadPrice, loadProductByKey } from "@/lib/products/lookup";

export const runtime = "nodejs";

const ALLOWED = new Set<string>(MEMBERS_DASHBOARD_ONE_TIME_PRODUCTS);

/**
 * Hosted Stripe Checkout fallback when the members off-session charge
 * fails or there is no card on file. Returns to /members on success.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const slug = typeof body?.slug === "string" ? body.slug : null;
  const content = slug ? PRODUCT_CONTENT[slug] : null;
  if (!slug || !isProductKey(slug) || !ALLOWED.has(slug) || !content) {
    return NextResponse.json({ error: "Invalid product." }, { status: 400 });
  }
  const key = slug as ProductKey;

  const admin = createAdminClient();
  const { origin } = new URL(request.url);

  const [{ data: customerRow }, charge] = await Promise.all([
    admin
      .from("customers")
      .select("email, stripe_customer_id")
      .eq("id", user.id)
      .maybeSingle(),
    loadMembersCatalogCharge(admin, key),
  ]);

  if (!charge) {
    console.error(
      `members product-checkout: "${key}" has no catalog charge price — refusing to start checkout.`
    );
    return NextResponse.json(
      { error: "This product is no longer available." },
      { status: 500 }
    );
  }

  const accessIds = await productIdsForKey(admin, key);
  if (accessIds.length > 0) {
    const { data: alreadyOwned } = await admin
      .from("purchases")
      .select("id")
      .eq("customer_id", user.id)
      .eq("status", "succeeded")
      .in("product_id", accessIds)
      .limit(1)
      .maybeSingle();
    if (alreadyOwned) {
      return NextResponse.json({ url: `${origin}/members` });
    }
  }

  const stripeCustomerId = await ensureStripeCustomer(admin, {
    id: user.id,
    email: customerRow?.email ?? user.email,
    user_metadata: user.user_metadata,
  });

  const attribution = attributionToStripeMetadata(
    await readAttributionFromCookies()
  );
  const testMeta = testStripeMetadata(
    await isAnalyticsTestContext({ customerId: user.id })
  );

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    excluded_payment_method_types: EXCLUDED_PAYMENT_METHOD_TYPES,
    customer: stripeCustomerId,
    line_items: [{ price: charge.stripePriceId, quantity: 1 }],
    success_url: `${origin}/members?purchased=1`,
    cancel_url: `${origin}/members?buy=${encodeURIComponent(slug)}`,
    metadata: {
      supabase_customer_id: user.id,
      members_catalog_slug: slug,
      product_key: key,
      ...attribution,
      ...testMeta,
    },
    payment_intent_data: {
      setup_future_usage: "off_session",
      description: stripeChargeDescription([charge.name]),
      metadata: {
        supabase_customer_id: user.id,
        members_product_id: charge.productId,
        upsell_product_id: charge.productId,
        source: "members_catalog_checkout",
        product_key: key,
        ...attribution,
        ...testMeta,
      },
    },
  });

  if (session.id) {
    await persistCheckoutAttribution(admin, {
      customerId: user.id,
      stripeCheckoutSessionId: session.id,
    });
  }

  if (!session.url) {
    return NextResponse.json(
      { error: "Could not start checkout." },
      { status: 500 }
    );
  }

  return NextResponse.json({ url: session.url });
}

/** Upsell 1 and upsell 2 members buy is the $47 standard price, not the $37 upsell. */
async function loadMembersCatalogCharge(
  admin: ReturnType<typeof createAdminClient>,
  key: ProductKey
): Promise<{
  productId: string;
  name: string;
  stripePriceId: string;
} | null> {
  if (key === UPSELL_1_KEY || key === UPSELL_2_KEY) {
    const loaded = await loadPrice(admin, key, "standard");
    if (!loaded?.product.is_active) return null;
    if (loaded.price.amount === 3700) {
      console.error(
        `members product-checkout: "${key}" standard variant is $37 — refusing to start checkout.`
      );
      return null;
    }
    return {
      productId: loaded.product.id,
      name: loaded.product.name,
      stripePriceId: loaded.price.stripe_price_id,
    };
  }

  const product = await loadProductByKey(admin, key);
  if (!product?.is_active || !product.stripe_default_price_id) return null;
  return {
    productId: product.id,
    name: product.name,
    stripePriceId: product.stripe_default_price_id,
  };
}
