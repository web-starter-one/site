import { kitConfig } from "@/kit.config";
import { NextResponse, after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe/server";
import { FIRE_APP_PRODUCT_KEY, FIRE_APP_TRIAL_DAYS } from "@/lib/checkout/config";
import { loadProductByKey } from "@/lib/products/lookup";
import { verifyUpsellContext } from "@/lib/upsell/context";
import { attributionFromStripeMetadata } from "@/lib/tracking/attribution";
import { recordEvent } from "@/lib/tracking/record";
import { upsertFireSubscriptionFromStripe } from "@/lib/subscriptions/fire-subscription";
import {
  customerHasFireSubscriptionRow,
  findGrantingFireSubscription,
} from "@/lib/subscriptions/granting-fire-sub";
import { sendMetaStartTrial } from "@/lib/meta/capi-start-trial";
import { clientHintsFromRequest } from "@/lib/meta/capi";
import { testStripeMetadata, isAnalyticsTestContext } from "@/lib/tracking/test-context";
import {
  ACTIVE_OFFER_FLOW_KEY,
  getOfferFlow,
} from "@/lib/offers/flows";

export const runtime = "nodejs";

// Starts the monthly plan's free trial when the customer
// checked that bump at checkout. Gated exactly like the one-click
// upsells (lib/upsell/context.ts, the same helper app/api/upsell/accept
// uses): only ever acted on for a Stripe-verified, actually-paid
// checkout session that belongs to the signed-in user. The browser's
// "I checked this box" is only ever a request to try — never trusted by
// itself, and never able to name a different product or price.
//
// The trial can't be a line item on the one-time payment session —
// Stripe doesn't allow mixing a subscription price with one-time prices
// in one Checkout Session — so it's started here as its own
// Subscription, right after the main payment succeeds, reusing the same
// card that payment just saved (setup_future_usage: "off_session" on
// that PaymentIntent is what makes the saved payment method available
// here, same as it does for the post-purchase upsells).
export async function POST(request: Request) {
  if (!kitConfig.monthlyPlan) { return NextResponse.json({ started: false, error: "Not available." }, { status: 404 }); }
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;

  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const checkoutSessionId =
    typeof body?.checkoutSessionId === "string" ? body.checkoutSessionId : null;

  // Same gate as the upsell accept route — re-verified here because
  // this is where a real subscription actually gets created.
  const context = await verifyUpsellContext(checkoutSessionId, user.id);
  if (!context) {
    return NextResponse.json(
      { started: false, error: "This offer is no longer valid." },
      { status: 403 }
    );
  }

  const flowKey = context.metadata?.offer_flow || ACTIVE_OFFER_FLOW_KEY;
  const flow = getOfferFlow(flowKey);
  if (flow.bumps.length === 0) {
    return NextResponse.json(
      { started: false, error: "Bumps are not enabled for this checkout" },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  const product = await loadProductByKey(admin, FIRE_APP_PRODUCT_KEY);

  if (!product?.is_active) {
    return NextResponse.json(
      { started: false, error: "This offer is no longer available." },
      { status: 404 }
    );
  }

  // Idempotency guard: if this checkout session already started this
  // trial (double-click, page refresh, a retried call), report success
  // without creating a second subscription.
  const { data: existing } = await admin
    .from("purchases")
    .select("id")
    .eq("stripe_checkout_session_id", context.checkoutSessionId)
    .eq("product_id", product.id)
    .maybeSingle();

  if (existing) {
    return NextResponse.json({ started: true, alreadyRecorded: true });
  }

  // Any granting Fire sub (Fire App or Fire App Pro) — do not create a
  // second Stripe subscription. Checkout UI ignores this JSON and still
  // redirects to upsell.
  const granting = await findGrantingFireSubscription(admin, user.id);
  if (granting) {
    return NextResponse.json({ started: true, alreadyActive: true });
  }

  const hadPriorSubscription = await customerHasFireSubscriptionRow(
    admin,
    user.id
  );

  let subscription;
  try {
    const isTest = await isAnalyticsTestContext({ customerId: user.id });
    subscription = await stripe.subscriptions.create({
      customer: context.stripeCustomerId,
      items: [{ price: product.stripe_default_price_id }],
      ...(hadPriorSubscription ? {} : { trial_period_days: FIRE_APP_TRIAL_DAYS }),
      default_payment_method: context.paymentMethodId,
      description: product.name,
      metadata: {
        supabase_customer_id: user.id,
        origin_checkout_session_id: context.checkoutSessionId,
        fire_app_product_id: product.id,
        offer_flow: flow.key,
        ...testStripeMetadata(isTest),
      },
    });
  } catch (err) {
    // A saved card that can't be attached to a subscription, etc. —
    // never a dead end for the buyer; they've already paid for the main
    // order, this just means the trial itself didn't start.
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error(
      `Fire App trial subscription failed for checkout session ${context.checkoutSessionId}:`,
      message
    );
    return NextResponse.json({ started: false, reason: "subscription_failed" });
  }

  // Durably track the Stripe subscription (status / period end) for
  // account management and access checks. Renewals and cancel sync land
  // via /api/webhooks/stripe.
  await upsertFireSubscriptionFromStripe(admin, subscription);

  // Meta standard StartTrial — after the response; event_id = subscription
  // id (Meta + in-process once-only). Skipped on alreadyRecorded / alreadyActive
  // and on lapsed resubscribe (paid, no trial — same as members plan-subscribe).
  if (!hadPriorSubscription) {
    const hints = clientHintsFromRequest(request);
    after(async () => {
      try {
        await sendMetaStartTrial({
          subscriptionId: subscription.id,
          customerId: user.id,
          checkoutSessionId: context.checkoutSessionId,
          eventTime:
            typeof subscription.created === "number"
              ? subscription.created
              : Math.floor(Date.now() / 1000),
          clientIpAddress: hints.clientIpAddress,
          clientUserAgent: hints.clientUserAgent,
        });
      } catch (err) {
        console.error("checkout plan-trial: sendMetaStartTrial error in after():", err);
      }
    });
  }

  // No PaymentIntent exists for a $0-due-today trial invoice, so there's
  // no payment_intent.succeeded webhook to durably record this the way
  // recordPurchase/recordUpsellPurchase do — this insert is the only
  // purchase record of the trial start. Lapsed resubscribe books the
  // catalog amount with no trial_start billing_reason (match members).
  const amount = hadPriorSubscription ? product.price_amount : 0;
  const isTestPurchase = await isAnalyticsTestContext({
    customerId: user.id,
    stripeMetadata: subscription.metadata ?? null,
  });
  const { data: insertedRows, error } = await admin
    .from("purchases")
    .upsert(
      [
        {
          customer_id: user.id,
          product_id: product.id,
          stripe_checkout_session_id: context.checkoutSessionId,
          stripe_payment_intent_id: null,
          amount,
          currency: product.currency,
          status: "succeeded" as const,
          billing_reason: hadPriorSubscription ? null : "trial_start",
          is_test: isTestPurchase,
        },
      ],
      { onConflict: "stripe_checkout_session_id,product_id", ignoreDuplicates: true }
    )
    .select("product_id, amount, currency");

  if (error) {
    console.error(
      `Failed to record Fire App trial purchase for subscription ${subscription.id}:`,
      error.message
    );
  }

  if (insertedRows && insertedRows.length > 0) {
    const attribution = attributionFromStripeMetadata(context.metadata);
    await recordEvent(admin, {
      eventName: "purchase_completed",
      visitorId: attribution.visitorId ?? "unknown",
      customerId: user.id,
      utm: attribution.utm,
      stripeMetadata: subscription.metadata ?? null,
      metadata: {
        origin_checkout_session_id: context.checkoutSessionId,
        subscription_id: subscription.id,
        offer_flow: flow.key,
        products: insertedRows,
      },
    });
  }

  return NextResponse.json({ started: true, subscriptionId: subscription.id });
}
