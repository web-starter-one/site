import { NextResponse, after } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe/server";
import {
  isLastTokenInOfferFlow,
  originProductKeyFromMetadata,
  tokenBelongsToFlow,
  upsellPageByToken,
} from "@/lib/upsell/config";
import {
  ACTIVE_OFFER_FLOW_KEY,
  getOfferFlow,
} from "@/lib/offers/flows";
import { productIdsForKey } from "@/lib/products/catalog-access";
import { loadPrice } from "@/lib/products/lookup";
import { verifyUpsellContext } from "@/lib/upsell/context";
import {
  attributionToStripeMetadata,
  readAttributionFromCookies,
} from "@/lib/tracking/attribution";
import {
  clientHintsFromRequest,
  sendMetaPurchaseForSession,
  sweepAbandonedMetaPurchases,
} from "@/lib/meta/capi-purchase";
import { sendWelcomeEmailForCheckoutSession } from "@/lib/email/send-welcome";
import { stripeChargeDescription } from "@/lib/stripe/merchant-label";
import { testStripeMetadata, isAnalyticsTestContext } from "@/lib/tracking/test-context";
import { recordEvent } from "@/lib/tracking/record";
import { SALES_PAGE_VERSION_COOKIE } from "@/lib/tracking/cookies";
import { DEFAULT_SALES_PAGE_VERSION_STAMP } from "@/lib/sales-pages/versions";

export const runtime = "nodejs";

// Charges the saved card for one upsell page, off-session, in one click.
// Nothing the browser sends can set a price or a product — the request
// only supplies which token was accepted; the product, its price, and
// the payment method all come from public.products and Stripe's own
// record of the original checkout, looked up server-side.
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;

  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : "";
  const checkoutSessionId =
    typeof body?.checkoutSessionId === "string" ? body.checkoutSessionId : null;

  const page = upsellPageByToken(token);
  if (!page) {
    return NextResponse.json({ error: "Invalid order token" }, { status: 400 });
  }

  // Same gate as the page itself — re-verified here because this is
  // where money actually moves. A request without a valid, paid,
  // matching-user checkout session is refused, full stop.
  const context = await verifyUpsellContext(checkoutSessionId, user.id);
  if (!context) {
    return NextResponse.json(
      { accepted: false, error: "This offer is no longer valid." },
      { status: 403 }
    );
  }

  const flowKey = context.metadata?.offer_flow || ACTIVE_OFFER_FLOW_KEY;
  const flow = getOfferFlow(flowKey);
  if (!flow.upsells.includes(token)) {
    return NextResponse.json({ error: "Invalid order token" }, { status: 400 });
  }

  // Last page in this checkout's flow: fire aggregate Meta CAPI Purchase
  // after the response. Decline has no session-aware server endpoint —
  // that path uses /thank-you + the abandoner sweep instead.
  if (isLastTokenInOfferFlow(token, flow)) {
    const hints = clientHintsFromRequest(request);
    after(async () => {
      try {
        await sendMetaPurchaseForSession(context.checkoutSessionId, hints);
        await sendWelcomeEmailForCheckoutSession(context.checkoutSessionId);
        await sweepAbandonedMetaPurchases();
      } catch (err) {
        console.error("meta CAPI Purchase (upsell accept after): send failed:", err);
      }
    });
  }

  const { key, variant } = page;
  const admin = createAdminClient();

  const loaded = await loadPrice(admin, key, variant);

  if (
    !loaded?.product.is_active ||
    typeof loaded.price.amount !== "number"
  ) {
    console.error(
      `Upsell accept: "${key}" (${variant}) has no priced public.products row — refusing to charge.`
    );
    return NextResponse.json(
      { accepted: false, error: "This offer is no longer available." },
      { status: 500 }
    );
  }

  const { product, price } = loaded;

  const accessIds = await productIdsForKey(admin, key);

  // Already owns this catalog product (either price) — do not charge again.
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
      return NextResponse.json({ accepted: true, alreadyRecorded: true });
    }
  }

  // Idempotency guard: if this exact upsell was already accepted for
  // this checkout (double-click, page refresh, back button), report
  // success without charging a second time.
  const { data: existing } = await admin
    .from("purchases")
    .select("id")
    .eq("stripe_checkout_session_id", context.checkoutSessionId)
    .eq("product_id", product.id)
    .maybeSingle();

  if (existing) {
    return NextResponse.json({ accepted: true, alreadyRecorded: true });
  }

  // Stamps the PaymentIntent with this browser's visitor id + UTM tags
  // (same purpose as on the original Checkout Session — see
  // app/api/checkout/session/route.ts) so the payment_intent.succeeded
  // webhook can attach the same attribution to its purchase_completed
  // event. This request has live cookies to read since it's a real,
  // signed-in browser call, unlike the webhook that later confirms it.
  const attribution = attributionToStripeMetadata(await readAttributionFromCookies());
  const testMeta = testStripeMetadata(
    await isAnalyticsTestContext({ customerId: user.id })
  );

  const cookieStore = await cookies();
  const salesPageVersion =
    cookieStore.get(SALES_PAGE_VERSION_COOKIE)?.value?.trim() ||
    DEFAULT_SALES_PAGE_VERSION_STAMP;

  let paymentIntent;
  try {
    paymentIntent = await stripe.paymentIntents.create({
      amount: price.amount,
      currency: price.currency,
      customer: context.stripeCustomerId,
      payment_method: context.paymentMethodId,
      off_session: true,
      confirm: true,
      description: stripeChargeDescription([product.name]),
      metadata: {
        supabase_customer_id: user.id,
        origin_checkout_session_id: context.checkoutSessionId,
        upsell_product_id: product.id,
        product_key: key,
        price_variant: variant,
        offer_flow: flow.key,
        sales_page_version: salesPageVersion,
        ...attribution,
        ...testMeta,
      },
    });
  } catch (err) {
    // Declined card, authentication required with no one present to
    // authenticate, etc. — never a dead end, the caller just moves the
    // buyer along to the next step.
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error(
      `Upsell charge failed for checkout session ${context.checkoutSessionId}, product ${product.id}:`,
      message
    );
    try {
      const { visitorId, utm } = await readAttributionFromCookies();
      const declineCategory =
        (err as { decline_code?: string; code?: string })?.decline_code ??
        (err as { decline_code?: string; code?: string })?.code ??
        "card_declined";
      await recordEvent(admin, {
        eventName: "order_charge_failed",
        visitorId: visitorId ?? user.id,
        customerId: user.id,
        pagePath: `/order/${token}`,
        utm,
        metadata: {
          token,
          product_key: key,
          decline_category: declineCategory,
        },
      });
    } catch (trackErr) {
      console.error("Failed to record order_charge_failed event:", trackErr);
    }
    return NextResponse.json({ accepted: false, reason: "charge_failed" });
  }

  if (paymentIntent.status !== "succeeded") {
    console.error(
      `Upsell PaymentIntent ${paymentIntent.id} did not succeed synchronously (status: ${paymentIntent.status}).`
    );
    try {
      const { visitorId, utm } = await readAttributionFromCookies();
      const declineCategory =
        paymentIntent.last_payment_error?.decline_code ??
        paymentIntent.last_payment_error?.code ??
        paymentIntent.status;
      await recordEvent(admin, {
        eventName: "order_charge_failed",
        visitorId: visitorId ?? user.id,
        customerId: user.id,
        pagePath: `/order/${token}`,
        utm,
        metadata: {
          token,
          product_key: key,
          decline_category: declineCategory,
        },
      });
    } catch (trackErr) {
      console.error("Failed to record order_charge_failed event:", trackErr);
    }
    return NextResponse.json({ accepted: false, reason: "not_completed" });
  }

  // Best-effort immediate record, so the buyer's purchase shows up
  // right away. The payment_intent.succeeded webhook (see
  // app/api/webhooks/stripe/route.ts) does the same upsert idempotently
  // and is the durable source of truth if this write doesn't happen for
  // any reason (e.g. this request dies right after Stripe confirms).
  const { error } = await admin.from("purchases").upsert(
    [
      {
        customer_id: user.id,
        product_id: product.id,
        stripe_checkout_session_id: context.checkoutSessionId,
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
      `Failed to record upsell purchase for PaymentIntent ${paymentIntent.id}:`,
      error.message
    );
  }

  return NextResponse.json({ accepted: true });
}
