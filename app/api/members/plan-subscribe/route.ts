import { kitConfig } from "@/kit.config";
import { NextResponse, after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe/server";
import { FIRE_APP_PRODUCT_KEY, FIRE_APP_TRIAL_DAYS } from "@/lib/checkout/config";
import { loadProductByKey } from "@/lib/products/lookup";
import {
  attributionToStripeMetadata,
  readAttributionFromCookies,
} from "@/lib/tracking/attribution";
import { recordEvent } from "@/lib/tracking/record";
import { upsertFireSubscriptionFromStripe } from "@/lib/subscriptions/fire-subscription";
import {
  customerHasFireSubscriptionRow,
  findGrantingFireSubscription,
} from "@/lib/subscriptions/granting-fire-sub";
import { getCustomerPaymentMethodId } from "@/lib/stripe/customer-payment-method";
import { sendMetaStartTrial } from "@/lib/meta/capi-start-trial";
import { testStripeMetadata, isAnalyticsTestContext } from "@/lib/tracking/test-context";

export const runtime = "nodejs";

/**
 * Start Fire App from the members dashboard (no live checkout session).
 * First-time: 7-day trial on the card on file.
 * Repeat (any prior fire_subscriptions row): paid subscription, no trial.
 */
export async function POST() {
  if (!kitConfig.monthlyPlan) { return NextResponse.json({ error: "Not available." }, { status: 404 }); }
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const admin = createAdminClient();

  const [{ data: customerRow }, product, granting, hadPriorSubscription] =
    await Promise.all([
      admin
        .from("customers")
        .select("stripe_customer_id")
        .eq("id", user.id)
        .maybeSingle(),
      loadProductByKey(admin, FIRE_APP_PRODUCT_KEY),
      findGrantingFireSubscription(admin, user.id),
      customerHasFireSubscriptionRow(admin, user.id),
    ]);

  if (!product?.is_active || !product.stripe_default_price_id) {
    return NextResponse.json(
      { error: "Fire App is not available." },
      { status: 404 }
    );
  }

  // Any granting Fire sub (Fire App or Fire App Pro) — nothing to start.
  if (granting) {
    return NextResponse.json({ started: true, alreadyActive: true });
  }

  const stripeCustomerId = customerRow?.stripe_customer_id;
  if (!stripeCustomerId) {
    return NextResponse.json(
      { started: false, reason: "no_card", error: "No card on file." },
      { status: 402 }
    );
  }

  const paymentMethodId = await getCustomerPaymentMethodId(stripeCustomerId);
  if (!paymentMethodId) {
    return NextResponse.json(
      { started: false, reason: "no_card", error: "No card on file." },
      { status: 402 }
    );
  }

  const attribution = attributionToStripeMetadata(
    await readAttributionFromCookies()
  );

  let subscription;
  try {
    const isTest = await isAnalyticsTestContext({ customerId: user.id });
    subscription = await stripe.subscriptions.create({
      customer: stripeCustomerId,
      items: [{ price: product.stripe_default_price_id }],
      ...(hadPriorSubscription
        ? {}
        : { trial_period_days: FIRE_APP_TRIAL_DAYS }),
      default_payment_method: paymentMethodId,
      description: product.name,
      metadata: {
        supabase_customer_id: user.id,
        fire_app_product_id: product.id,
        source: "members_subscribe",
        ...attribution,
        ...testStripeMetadata(isTest),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("members plan-subscribe failed:", message);
    return NextResponse.json({
      started: false,
      reason: "subscription_failed",
      error: "Could not start your subscription.",
    });
  }

  await upsertFireSubscriptionFromStripe(admin, subscription);

  if (!hadPriorSubscription) {
    after(async () => {
      try {
        await sendMetaStartTrial({
          subscriptionId: subscription.id,
          customerId: user.id,
          checkoutSessionId: null,
          eventTime:
            typeof subscription.created === "number"
              ? subscription.created
              : Math.floor(Date.now() / 1000),
        });
      } catch (err) {
        console.error("members plan-subscribe: sendMetaStartTrial error in after():", err);
      }
    });
  }

  const amount = hadPriorSubscription ? product.price_amount : 0;

  const { data: existingPurchase } = await admin
    .from("purchases")
    .select("id")
    .eq("customer_id", user.id)
    .eq("product_id", product.id)
    .eq("status", "succeeded")
    .limit(1)
    .maybeSingle();

  if (!existingPurchase) {
    const isTestPurchase = await isAnalyticsTestContext({ customerId: user.id });
    const { error: insertError } = await admin.from("purchases").insert({
      customer_id: user.id,
      product_id: product.id,
      stripe_checkout_session_id: null,
      stripe_payment_intent_id: null,
      amount,
      currency: product.currency,
      status: "succeeded" as const,
      billing_reason: hadPriorSubscription ? null : "trial_start",
      is_test: isTestPurchase,
    });
    if (insertError) {
      console.error(
        "members plan-subscribe purchase insert:",
        insertError.message
      );
    }
  }

  const { utm, visitorId } = await readAttributionFromCookies();
  await recordEvent(admin, {
    eventName: "purchase_completed",
    visitorId: visitorId ?? "unknown",
    customerId: user.id,
    utm,
    metadata: {
      subscription_id: subscription.id,
      source: "members_subscribe",
      trial: !hadPriorSubscription,
      products: [{ product_id: product.id, amount, currency: product.currency }],
    },
  });

  return NextResponse.json({
    started: true,
    trial: !hadPriorSubscription,
    subscriptionId: subscription.id,
  });
}
