import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe/server";
import {
  attributionToStripeMetadata,
  readAttributionFromCookies,
} from "@/lib/tracking/attribution";
import { getCustomerPaymentMethodId } from "@/lib/stripe/customer-payment-method";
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
import { stripeChargeDescription } from "@/lib/stripe/merchant-label";
import { testStripeMetadata, isAnalyticsTestContext } from "@/lib/tracking/test-context";

export const runtime = "nodejs";

const ALLOWED = new Set<string>(MEMBERS_DASHBOARD_ONE_TIME_PRODUCTS);

/**
 * Off-session charge for an unowned one-time product from the members
 * dashboard. Mirrors /api/upsell/accept (saved card + confirm). On charge
 * failure the client opens /api/members/product-checkout instead.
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

  const [{ data: customerRow }, charge] = await Promise.all([
    admin
      .from("customers")
      .select("stripe_customer_id")
      .eq("id", user.id)
      .maybeSingle(),
    loadMembersCatalogCharge(admin, key),
  ]);

  if (!charge) {
    console.error(
      `members product-purchase: "${key}" has no priced catalog row — refusing to charge.`
    );
    return NextResponse.json(
      { error: "This product is no longer available." },
      { status: 500 }
    );
  }

  const accessIds = await productIdsForKey(admin, key);
  const { data: existing } = await admin
    .from("purchases")
    .select("id")
    .eq("customer_id", user.id)
    .eq("status", "succeeded")
    .in("product_id", accessIds.length > 0 ? accessIds : [charge.productId])
    .limit(1)
    .maybeSingle();

  if (existing) {
    return NextResponse.json({ purchased: true, alreadyOwned: true });
  }

  const stripeCustomerId = customerRow?.stripe_customer_id;
  if (!stripeCustomerId) {
    return NextResponse.json(
      { purchased: false, reason: "no_card", error: "No card on file." },
      { status: 402 }
    );
  }

  const paymentMethodId = await getCustomerPaymentMethodId(stripeCustomerId);
  if (!paymentMethodId) {
    return NextResponse.json(
      { purchased: false, reason: "no_card", error: "No card on file." },
      { status: 402 }
    );
  }

  const attribution = attributionToStripeMetadata(
    await readAttributionFromCookies()
  );
  const testMeta = testStripeMetadata(
    await isAnalyticsTestContext({ customerId: user.id })
  );

  let paymentIntent;
  try {
    paymentIntent = await stripe.paymentIntents.create({
      amount: charge.amount,
      currency: charge.currency,
      customer: stripeCustomerId,
      payment_method: paymentMethodId,
      off_session: true,
      confirm: true,
      description: stripeChargeDescription([charge.name]),
      metadata: {
        supabase_customer_id: user.id,
        members_product_id: charge.productId,
        // Same key the webhook already listens for (upsell path).
        upsell_product_id: charge.productId,
        source: "members_catalog",
        product_key: key,
        ...attribution,
        ...testMeta,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error(`members product-purchase charge failed (${slug}):`, message);
    return NextResponse.json({
      purchased: false,
      reason: "charge_failed",
      error: "Could not charge your card on file.",
    });
  }

  if (paymentIntent.status !== "succeeded") {
    return NextResponse.json({
      purchased: false,
      reason: "not_completed",
      error: "Payment did not complete.",
    });
  }

  const { error } = await admin.from("purchases").upsert(
    [
      {
        customer_id: user.id,
        product_id: charge.productId,
        stripe_checkout_session_id: null,
        stripe_payment_intent_id: paymentIntent.id,
        amount: paymentIntent.amount,
        currency: paymentIntent.currency,
        status: "succeeded" as const,
        is_test: await isAnalyticsTestContext({ customerId: user.id }),
      },
    ],
    { onConflict: "stripe_payment_intent_id,product_id", ignoreDuplicates: true }
  );

  if (error) {
    console.error(
      `members product-purchase record failed for PI ${paymentIntent.id}:`,
      error.message
    );
  }

  // purchase_completed is recorded by payment_intent.succeeded webhook
  // (same as upsells) using metadata + cookie-stamped attribution on the PI.

  return NextResponse.json({ purchased: true });
}

/** Upsell 1 and upsell 2 members buy is the $47 standard price, not the $37 upsell. */
async function loadMembersCatalogCharge(
  admin: ReturnType<typeof createAdminClient>,
  key: ProductKey
): Promise<{
  productId: string;
  name: string;
  amount: number;
  currency: string;
} | null> {
  if (key === UPSELL_1_KEY || key === UPSELL_2_KEY) {
    const loaded = await loadPrice(admin, key, "standard");
    if (!loaded?.product.is_active) return null;
    // Members buy is $47 standard — never the $37 upsell variant.
    if (loaded.price.amount === 3700) {
      console.error(
        `members product-purchase: "${key}" standard variant is $37 — refusing to charge.`
      );
      return null;
    }
    return {
      productId: loaded.product.id,
      name: loaded.product.name,
      amount: loaded.price.amount,
      currency: loaded.price.currency,
    };
  }

  const product = await loadProductByKey(admin, key);
  if (
    !product?.is_active ||
    typeof product.price_amount !== "number" ||
    !product.stripe_default_price_id
  ) {
    return null;
  }
  return {
    productId: product.id,
    name: product.name,
    amount: product.price_amount,
    currency: product.currency,
  };
}
