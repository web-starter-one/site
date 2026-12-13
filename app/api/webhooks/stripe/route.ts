import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveCheckoutBuyer } from "@/lib/checkout/buyer";
import { attributionFromStripeMetadata } from "@/lib/tracking/attribution";
import { recordEvent } from "@/lib/tracking/record";
import { isAnalyticsTestContext } from "@/lib/tracking/test-context";
import { findProductByStripePriceId, monthlyAmountForStripePriceId } from "@/lib/products/lookup";
import {
  FIRE_APP_PRODUCT_KEY,
  FIRE_APP_PRO_PRODUCT_KEY,
} from "@/lib/products/keys";
import {
  subscriptionItemPriceId,
  upsertFireSubscriptionFromStripe,
} from "@/lib/subscriptions/fire-subscription";
import { recordFirePlanPurchase } from "@/lib/purchases/record-fire-plan-purchase";
import { setPaymentIntentDescription } from "@/lib/stripe/merchant-label";
import { captureBuyerDisplayNameIfEmpty } from "@/lib/stripe/capture-display-name";
import { recordSubscriptionEvent } from "@/lib/subscriptions/subscription-events";
import { sendMetaSubscribe } from "@/lib/meta/capi-subscription";
import { sendMetaStartTrial } from "@/lib/meta/capi-start-trial";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getKitSetting, stripeMode } from "@/lib/kit/settings";

export const runtime = "nodejs";

// This is the standard, reliable mechanism for recording a sale: Stripe
// calls this endpoint directly, server-to-server, once a Checkout Session
// has actually been paid — so we're always trusting Stripe's own signed
// event, never anything the browser tells us. Works the same on
// localhost (via `stripe listen --forward-to`) and on Vercel (via a
// webhook endpoint registered in the Stripe dashboard), no extra
// infrastructure required.
//
// Checkout Sessions are the source of truth for the original order,
// because embedded Checkout can add a Stripe-native cross-sell product to
// the session that our own code never chose — the session's line items
// are the only reliable list of everything that was actually bought.
//
// Post-purchase upsells are different: they're one-click, off-session
// PaymentIntents our own server creates directly (see
// app/api/upsell/accept/route.ts), so payment_intent.succeeded is their
// source of truth instead.
export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET
    ? process.env.STRIPE_WEBHOOK_SECRET
    : await getKitSetting("stripe_webhook_secret_" + stripeMode());

  if (!webhookSecret) {
    console.error(
      "STRIPE_WEBHOOK_SECRET is not set — refusing to process webhook events."
    );
    return NextResponse.json(
      { error: "Webhook secret not configured" },
      { status: 500 }
    );
  }

  if (!signature) {
    return NextResponse.json(
      { error: "Missing stripe-signature header" },
      { status: 400 }
    );
  }

  const rawBody = await request.text();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("Stripe webhook signature verification failed:", message);
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  // checkout.session.completed covers synchronous payment methods (card,
  // which is effectively everything on this session). The async variant
  // is handled too for completeness, in case a payment method that
  // confirms after a delay is ever enabled — both land on the same
  // handler, gated on payment_status actually being "paid".
  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.payment_status === "paid") {
      await recordPurchase(session);
    }
  }

  if (event.type === "checkout.session.async_payment_failed") {
    console.error(
      `Webhook: checkout session ${event.data.object.id} failed asynchronously — nothing recorded.`
    );
  }

  // Post-purchase upsells and members-catalog off-session charges are
  // PaymentIntents our server creates (never a Checkout Session), so this
  // event confirms them. Metadata key upsell_product_id (also stamped on
  // members_catalog charges) gates handling so the original checkout's
  // PaymentIntent — already recorded via checkout.session.completed —
  // is ignored here.
  if (event.type === "payment_intent.succeeded") {
    const paymentIntent = event.data.object as Stripe.PaymentIntent;
    if (
      paymentIntent.metadata?.upsell_product_id ||
      paymentIntent.metadata?.members_product_id
    ) {
      await recordUpsellPurchase(paymentIntent);
    }
  }

  // Fire App subscription lifecycle — sync public.fire_subscriptions and
  // record paid renewals. Trial $0 invoices are skipped for purchases
  // (the trial route already wrote the $0 row) but still refresh status.
  // subscription_events ledger writes are additive and never affect the
  // response (failures are logged + swallowed inside recordSubscriptionEvent).
  if (event.type === "invoice.paid") {
    await handleInvoicePaid(event.id, event.data.object as Stripe.Invoice);
  }

  if (event.type === "invoice.payment_failed") {
    await handleInvoicePaymentFailed(
      event.id,
      event.data.object as Stripe.Invoice
    );
  }

  if (event.type === "customer.subscription.updated") {
    const admin = createAdminClient();
    const subscription = event.data.object as Stripe.Subscription;
    const prior = await loadFireSubscriptionPrior(admin, subscription.id);
    await upsertFireSubscriptionFromStripe(admin, subscription);
    await ledgerSubscriptionUpdated(admin, event, subscription, prior);
  }

  if (event.type === "customer.subscription.deleted") {
    const admin = createAdminClient();
    const subscription = event.data.object as Stripe.Subscription;
    const prior = await loadFireSubscriptionPrior(admin, subscription.id);
    // Force canceled so access ends even if Stripe still sent another status.
    await upsertFireSubscriptionFromStripe(admin, {
      ...subscription,
      status: "canceled",
      cancel_at_period_end: false,
    });
    await ledgerSubscriptionDeleted(admin, event, subscription, prior);
  }

  return NextResponse.json({ received: true });
}

type FireSubPrior = {
  status: string;
  stripe_price_id: string | null;
  customer_id: string;
};

async function loadFireSubscriptionPrior(
  admin: SupabaseClient,
  stripeSubscriptionId: string
): Promise<FireSubPrior | null> {
  try {
    const { data } = await admin
      .from("fire_subscriptions")
      .select("status, stripe_price_id, customer_id")
      .eq("stripe_subscription_id", stripeSubscriptionId)
      .maybeSingle();
    return data ?? null;
  } catch {
    return null;
  }
}

async function monthlyAmountForPriceIdLogged(
  admin: SupabaseClient,
  priceId: string | null
): Promise<number> {
  if (!priceId) {
    console.error("Webhook MRR: missing Price id — recording 0, not a Fire App default.");
    return 0;
  }
  try {
    const amount = await monthlyAmountForStripePriceId(admin, priceId);
    if (amount == null) {
      console.error(
        `Webhook MRR: unmatched Price ${priceId} — recording 0, not a Fire App default.`
      );
      return 0;
    }
    return amount;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Webhook MRR: ${message}`);
    return 0;
  }
}

function resolveCustomerId(
  subscription: Stripe.Subscription,
  prior: FireSubPrior | null
): string | null {
  if (prior?.customer_id) return prior.customer_id;
  return typeof subscription.metadata?.supabase_customer_id === "string"
    ? subscription.metadata.supabase_customer_id
    : null;
}

function eventOccurredAt(event: Stripe.Event): Date {
  return typeof event.created === "number"
    ? new Date(event.created * 1000)
    : new Date();
}

async function ledgerSubscriptionUpdated(
  admin: SupabaseClient,
  event: Stripe.Event,
  subscription: Stripe.Subscription,
  prior: FireSubPrior | null
): Promise<void> {
  const newPriceId = subscriptionItemPriceId(subscription);
  const oldPriceId = prior?.stripe_price_id ?? null;
  const customerId = resolveCustomerId(subscription, prior);
  const occurredAt = eventOccurredAt(event);
  const prevAttrs = event.data.previous_attributes as
    | { status?: string }
    | undefined;
  const priorStatus = prevAttrs?.status ?? prior?.status ?? null;

  if (oldPriceId && newPriceId && oldPriceId !== newPriceId) {
    const [oldProduct, newProduct] = await Promise.all([
      findProductByStripePriceId(admin, oldPriceId),
      findProductByStripePriceId(admin, newPriceId),
    ]);
    const oldKey = oldProduct?.key ?? null;
    const newKey = newProduct?.key ?? null;
    const fireAndPro =
      (oldKey === FIRE_APP_PRODUCT_KEY && newKey === FIRE_APP_PRO_PRODUCT_KEY) ||
      (oldKey === FIRE_APP_PRO_PRODUCT_KEY && newKey === FIRE_APP_PRODUCT_KEY);
    if (fireAndPro && oldProduct && newProduct) {
      const isUpgrade = newKey === FIRE_APP_PRO_PRODUCT_KEY;
      const delta = newProduct.price_amount - oldProduct.price_amount;
      const mrrDelta =
        subscription.status === "trialing" || priorStatus === "trialing"
          ? 0
          : isUpgrade
            ? delta
            : -delta;
      await recordSubscriptionEvent(admin, {
        occurredAt,
        stripeEventId: event.id,
        subscriptionId: subscription.id,
        customerId,
        eventType: isUpgrade ? "upgrade" : "downgrade",
        mrrDelta,
        amount: null,
        priceId: newPriceId,
        details: {
          from_price_id: oldPriceId,
          to_price_id: newPriceId,
          status: subscription.status,
          prior_status: priorStatus,
        },
      });
      return;
    }
  }

  if (priorStatus === "trialing" && subscription.status === "active") {
    await recordSubscriptionEvent(admin, {
      occurredAt,
      stripeEventId: event.id,
      subscriptionId: subscription.id,
      customerId,
      eventType: "trial_converted",
      mrrDelta: await monthlyAmountForPriceIdLogged(admin, newPriceId),
      amount: null,
      priceId: newPriceId,
      details: { prior_status: priorStatus, status: subscription.status },
    });
  }
}

async function ledgerSubscriptionDeleted(
  admin: SupabaseClient,
  event: Stripe.Event,
  subscription: Stripe.Subscription,
  prior: FireSubPrior | null
): Promise<void> {
  const priceId = prior?.stripe_price_id ?? subscriptionItemPriceId(subscription);
  const priorStatus = prior?.status ?? subscription.status;
  const mrrDelta =
    priorStatus === "trialing"
      ? 0
      : -(await monthlyAmountForPriceIdLogged(admin, priceId));
  await recordSubscriptionEvent(admin, {
    occurredAt: eventOccurredAt(event),
    stripeEventId: event.id,
    subscriptionId: subscription.id,
    customerId: resolveCustomerId(subscription, prior),
    eventType: "cancellation",
    mrrDelta,
    amount: null,
    priceId,
    details: {
      prior_status: priorStatus,
      was_trialing: priorStatus === "trialing",
    },
  });
}

async function recordPurchase(session: Stripe.Checkout.Session) {
  // KIT-023 (J49): a checkout started by a signed-in member carries the
  // account in its metadata. A checkout started without a sign-in does
  // not: the account is found or made here from the purchase's email.
  let resolvedCustomerId: string | null =
    session.metadata?.supabase_customer_id ?? null;
  if (!resolvedCustomerId) {
    try {
      const buyer = await resolveCheckoutBuyer(createAdminClient(), session);
      resolvedCustomerId = buyer?.customerId ?? null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        `Webhook: checkout session ${session.id}: could not find or make the buyer's account: ${message}`
      );
    }
  }

  if (!resolvedCustomerId) {
    console.error(
      `Webhook: checkout session ${session.id} has no account and no usable email. The purchase cannot be recorded.`
    );
    return;
  }
  const supabaseCustomerId: string = resolvedCustomerId;

  // The session object on the event doesn't include line items — they
  // have to be fetched separately. This also picks up any cross-sell
  // product the customer added inside embedded Checkout, since it
  // becomes just another line item on the same session.
  const lineItems = await stripe.checkout.sessions.listLineItems(session.id, {
    limit: 100,
  });

  const priceIds = lineItems.data
    .map((item) => item.price?.id)
    .filter((id): id is string => Boolean(id));

  if (priceIds.length === 0) {
    console.error(
      `Webhook: checkout session ${session.id} has no line items with a price — cannot record purchase.`
    );
    return;
  }

  const admin = createAdminClient();
  const isTest = await isAnalyticsTestContext({
    customerId: supabaseCustomerId,
    stripeMetadata: session.metadata ?? null,
  });

  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id ?? null;

  const rows = [];
  for (const item of lineItems.data) {
    const priceId = item.price?.id;
    if (!priceId) continue;
    let product;
    try {
      product = await findProductByStripePriceId(admin, priceId);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        `Webhook: checkout session ${session.id} price ${priceId}: ${message}`
      );
      continue;
    }
    if (!product) {
      console.error(
        `Webhook: unmatched Price ${priceId} on session ${session.id} — skipping purchase row, not falling back to Fire App.`
      );
      continue;
    }
    rows.push({
      customer_id: supabaseCustomerId,
      product_id: product.id,
      stripe_checkout_session_id: session.id,
      stripe_payment_intent_id: paymentIntentId,
      amount: item.amount_total,
      currency: item.currency,
      status: "succeeded" as const,
      is_test: isTest,
    });
  }

  if (rows.length === 0) {
    console.error(
      `Webhook: no line items on session ${session.id} matched a row in public.products.`
    );
    return;
  }

  // onConflict matches the composite unique constraint added in
  // 0005_purchases_checkout_session_multi_item.sql. ignoreDuplicates
  // makes this safe to run more than once for the same event — Stripe
  // retries webhook delivery on timeout/error, so this handler must be
  // idempotent. Chaining .select() means rows skipped as duplicates
  // come back empty, not re-listed — that's how the code below tells a
  // genuinely new purchase from a retry, so purchase_completed only
  // ever fires once per row.
  const { data: insertedRows, error } = await admin
    .from("purchases")
    .upsert(rows, {
      onConflict: "stripe_checkout_session_id,product_id",
      ignoreDuplicates: true,
    })
    .select("product_id, amount, currency");

  if (error) {
    console.error(
      `Webhook: failed to insert purchases for session ${session.id}:`,
      error.message
    );
    return;
  }

  await captureBuyerDisplayNameIfEmpty({
    admin,
    customerId: supabaseCustomerId,
    checkoutSession: session,
    paymentIntentId,
  });

  if (insertedRows && insertedRows.length > 0) {
    let paymentMethodType: string | null = null;
    try {
      if (paymentIntentId) {
        const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
        if (typeof pi.payment_method === "string") {
          const pm = await stripe.paymentMethods.retrieve(pi.payment_method);
          paymentMethodType = pm.type;
        } else if (pi.payment_method && typeof pi.payment_method === "object") {
          paymentMethodType = (pi.payment_method as Stripe.PaymentMethod).type ?? null;
        } else if (pi.payment_method_types && pi.payment_method_types.length > 0) {
          paymentMethodType = pi.payment_method_types[0];
        }
      }
    } catch (pmErr) {
      console.warn(`Webhook: could not resolve payment method type for session ${session.id}:`, pmErr);
    }

    const attribution = attributionFromStripeMetadata(session.metadata);
    // Prefer Meta ad IDs from checkout_attribution (same-session snapshot
    // written at session create) over Stripe metadata — the DB row is the
    // dedicated source of truth and already keyed by this session id.
    const { data: attrRow } = await admin
      .from("checkout_attribution")
      .select("campaign_id, adset_id, ad_id")
      .eq("stripe_checkout_session_id", session.id)
      .maybeSingle();
    if (attrRow?.campaign_id) attribution.utm.campaign_id = attrRow.campaign_id;
    if (attrRow?.adset_id) attribution.utm.adset_id = attrRow.adset_id;
    if (attrRow?.ad_id) attribution.utm.ad_id = attrRow.ad_id;

    const offerFlow = session.metadata?.offer_flow ?? "flow_1";
    const salesPageVersion = session.metadata?.sales_page_version ?? "main-product:v1";
    await recordEvent(admin, {
      eventName: "purchase_completed",
      visitorId: attribution.visitorId ?? "unknown",
      customerId: supabaseCustomerId,
      utm: attribution.utm,
      salesPageVersion,
      stripeMetadata: session.metadata ?? null,
      metadata: {
        checkout_session_id: session.id,
        offer_flow: offerFlow,
        sales_page_version: salesPageVersion,
        products: insertedRows,
        ...(paymentMethodType ? { payment_method_type: paymentMethodType } : {}),
      },
    });
  }
}

async function recordUpsellPurchase(paymentIntent: Stripe.PaymentIntent) {
  const supabaseCustomerId = paymentIntent.metadata?.supabase_customer_id;
  const productId =
    paymentIntent.metadata?.upsell_product_id ||
    paymentIntent.metadata?.members_product_id;
  const originCheckoutSessionId =
    paymentIntent.metadata?.origin_checkout_session_id ?? null;

  if (!supabaseCustomerId || !productId) {
    console.error(
      `Webhook: PaymentIntent ${paymentIntent.id} is missing expected product metadata — cannot record purchase.`
    );
    return;
  }

  const admin = createAdminClient();
  const isTest = await isAnalyticsTestContext({
    customerId: supabaseCustomerId,
    stripeMetadata: paymentIntent.metadata ?? null,
  });

  // onConflict matches the composite unique constraint added in
  // 0004_purchases_multi_item_support.sql. ignoreDuplicates makes this
  // safe alongside the best-effort write already attempted in
  // app/api/upsell/accept/route.ts, and safe against Stripe's own
  // webhook retries. Chaining .select() lets the code below tell a
  // genuinely new row from a duplicate skip, the same way
  // recordPurchase does, so purchase_completed only fires once.
  const { data: insertedRows, error } = await admin
    .from("purchases")
    .upsert(
      [
        {
          customer_id: supabaseCustomerId,
          product_id: productId,
          stripe_checkout_session_id: originCheckoutSessionId,
          stripe_payment_intent_id: paymentIntent.id,
          amount: paymentIntent.amount,
          currency: paymentIntent.currency,
          status: "succeeded" as const,
          is_test: isTest,
        },
      ],
      { onConflict: "stripe_payment_intent_id,product_id", ignoreDuplicates: true }
    )
    .select("product_id, amount, currency");

  if (error) {
    console.error(
      `Webhook: failed to insert upsell purchase for PaymentIntent ${paymentIntent.id}:`,
      error.message
    );
    return;
  }

  await captureBuyerDisplayNameIfEmpty({
    admin,
    customerId: supabaseCustomerId,
    paymentIntent,
    paymentIntentId: paymentIntent.id,
  });

  if (insertedRows && insertedRows.length > 0) {
    let paymentMethodType: string | null = null;
    try {
      if (typeof paymentIntent.payment_method === "string") {
        const pm = await stripe.paymentMethods.retrieve(paymentIntent.payment_method);
        paymentMethodType = pm.type;
      } else if (paymentIntent.payment_method && typeof paymentIntent.payment_method === "object") {
        paymentMethodType = (paymentIntent.payment_method as Stripe.PaymentMethod).type ?? null;
      } else if (paymentIntent.payment_method_types && paymentIntent.payment_method_types.length > 0) {
        paymentMethodType = paymentIntent.payment_method_types[0];
      }
    } catch (pmErr) {
      console.warn(`Webhook: could not resolve payment method type for PaymentIntent ${paymentIntent.id}:`, pmErr);
    }

    const attribution = attributionFromStripeMetadata(paymentIntent.metadata);
    let upsellOfferFlow = paymentIntent.metadata?.offer_flow;
    let upsellSalesPageVersion = paymentIntent.metadata?.sales_page_version;
    if ((!upsellOfferFlow || !upsellSalesPageVersion) && originCheckoutSessionId) {
      const { data: attr } = await admin
        .from("checkout_attribution")
        .select("offer_flow, sales_page_version")
        .eq("stripe_checkout_session_id", originCheckoutSessionId)
        .maybeSingle();
      if (attr?.offer_flow && !upsellOfferFlow) upsellOfferFlow = attr.offer_flow;
      if (attr?.sales_page_version && !upsellSalesPageVersion) {
        upsellSalesPageVersion = attr.sales_page_version;
      }
    }
    const finalSpv = upsellSalesPageVersion ?? "main-product:v1";
    await recordEvent(admin, {
      eventName: "purchase_completed",
      visitorId: attribution.visitorId ?? "unknown",
      customerId: supabaseCustomerId,
      utm: attribution.utm,
      salesPageVersion: finalSpv,
      stripeMetadata: paymentIntent.metadata ?? null,
      metadata: {
        origin_checkout_session_id: originCheckoutSessionId,
        payment_intent_id: paymentIntent.id,
        offer_flow: upsellOfferFlow ?? "flow_1",
        sales_page_version: finalSpv,
        products: insertedRows,
        ...(paymentMethodType ? { payment_method_type: paymentMethodType } : {}),
      },
    });
  }
}

// Stripe API 2025+ nests the subscription under invoice.parent and the
// PaymentIntent under invoice.payments — older top-level fields are gone
// from the typed SDK.
function invoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const raw = invoice.parent?.subscription_details?.subscription;
  if (!raw) return null;
  return typeof raw === "string" ? raw : raw.id;
}

function invoicePaymentIntentId(invoice: Stripe.Invoice): string | null {
  for (const payment of invoice.payments?.data ?? []) {
    const pi = payment.payment?.payment_intent;
    if (typeof pi === "string") return pi;
    if (pi && typeof pi === "object" && "id" in pi) return pi.id;
  }
  return null;
}

/** Price ids on invoice lines (Stripe API 2025+ `pricing.price_details.price`). */
function invoiceLinePriceIds(invoice: Stripe.Invoice): string[] {
  const ids: string[] = [];
  for (const line of invoice.lines?.data ?? []) {
    const fromPricing = line.pricing?.price_details?.price;
    if (typeof fromPricing === "string") {
      ids.push(fromPricing);
    }
  }
  return [...new Set(ids)];
}

async function recordZeroAmountPlanChangePurchase({
  admin,
  invoice,
  subscription,
  customerId,
}: {
  admin: SupabaseClient;
  invoice: Stripe.Invoice;
  subscription: Stripe.Subscription;
  customerId: string | null;
}): Promise<void> {
  const subscriptionId = invoiceSubscriptionId(invoice);
  const { data: subRow } = subscriptionId
    ? await admin
        .from("fire_subscriptions")
        .select("customer_id")
        .eq("stripe_subscription_id", subscriptionId)
        .maybeSingle()
    : { data: null };

  const resolvedCustomerId =
    subRow?.customer_id ??
    customerId ??
    (typeof subscription.metadata?.supabase_customer_id === "string"
      ? subscription.metadata.supabase_customer_id
      : null);

  if (!resolvedCustomerId) {
    console.error(
      `Webhook: $0 subscription_update invoice ${invoice.id} — no customer_id.`
    );
    return;
  }

  const linePriceIds = invoiceLinePriceIds(invoice);
  const subscriptionPriceId = subscriptionItemPriceId(subscription);
  const candidatePriceIds = [
    ...linePriceIds,
    ...(subscriptionPriceId ? [subscriptionPriceId] : []),
  ];

  let product = null;
  for (const priceId of candidatePriceIds) {
    try {
      product = await findProductByStripePriceId(admin, priceId);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        `Webhook: $0 subscription_update invoice ${invoice.id} price ${priceId}: ${message}`
      );
      continue;
    }
    if (product) break;
  }

  if (!product) {
    console.error(
      `Webhook: $0 subscription_update invoice ${invoice.id} unmatched Price ${candidatePriceIds.join(", ") || "(none)"} — skipping purchase row.`
    );
    return;
  }

  await recordFirePlanPurchase(admin, {
    customerId: resolvedCustomerId,
    productId: product.id,
    amount: 0,
    currency: invoice.currency,
    billingReason: invoice.billing_reason ?? "subscription_update",
    stripePaymentIntentId: null,
  });
}

async function handleInvoicePaid(stripeEventId: string, invoice: Stripe.Invoice) {
  const subscriptionId = invoiceSubscriptionId(invoice);
  if (!subscriptionId) return;

  const admin = createAdminClient();

  let subscription: Stripe.Subscription;
  try {
    subscription = await stripe.subscriptions.retrieve(subscriptionId);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error(
      `Webhook: invoice.paid ${invoice.id} — could not load subscription ${subscriptionId}:`,
      message
    );
    return;
  }

  await upsertFireSubscriptionFromStripe(admin, subscription);

  const occurredAt =
    typeof invoice.status_transitions?.paid_at === "number"
      ? new Date(invoice.status_transitions.paid_at * 1000)
      : typeof invoice.created === "number"
        ? new Date(invoice.created * 1000)
        : new Date();
  const customerIdFromMeta =
    typeof subscription.metadata?.supabase_customer_id === "string"
      ? subscription.metadata.supabase_customer_id
      : null;
  const priceId = subscriptionItemPriceId(subscription);

  const billingReason = invoice.billing_reason ?? null;

  // $0 trial create stays on the trial-start purchase the API already
  // wrote. $0 plan-change invoices (upgrade during trial) still need a
  // billing-history row.
  if (!invoice.amount_paid || invoice.amount_paid <= 0) {
    if (billingReason === "subscription_update") {
      await recordZeroAmountPlanChangePurchase({
        admin,
        invoice,
        subscription,
        customerId: customerIdFromMeta,
      });
      return;
    }
    if (
      billingReason === "subscription_create" ||
      subscription.status === "trialing"
    ) {
      await recordSubscriptionEvent(admin, {
        occurredAt,
        stripeEventId,
        subscriptionId,
        customerId: customerIdFromMeta,
        eventType: "trial_started",
        mrrDelta: 0,
        amount: 0,
        priceId,
        details: {
          invoice_id: invoice.id,
          billing_reason: billingReason,
          status: subscription.status,
        },
      });

      // Meta standard StartTrial on trial start: also called from here so server-to-server
      // delivery succeeds even if the buyer closes checkout or the route's after() callback
      // drops before the send completes.
      // The event_id stays the Stripe subscription id, so Meta deduplicates the route send
      // and the webhook send within its window (in addition to fire_subscriptions.capi_start_trial_sent_at).
      let trialCustomerId = customerIdFromMeta;
      if (!trialCustomerId) {
        const { data: subRow } = await admin
          .from("fire_subscriptions")
          .select("customer_id")
          .eq("stripe_subscription_id", subscriptionId)
          .maybeSingle();
        trialCustomerId = subRow?.customer_id ?? null;
      }

      if (trialCustomerId) {
        const originCheckoutSessionId =
          typeof subscription.metadata?.origin_checkout_session_id === "string"
            ? subscription.metadata.origin_checkout_session_id
            : null;

        try {
          await sendMetaStartTrial({
            subscriptionId,
            customerId: trialCustomerId,
            checkoutSessionId: originCheckoutSessionId,
            eventTime: occurredAt,
          });
        } catch (err) {
          console.error("Webhook: sendMetaStartTrial error:", err);
        }
      }
    }
    return;
  }

  // Renewal / first paid invoice — MRR movement (if any) is recorded on
  // customer.subscription.updated as trial_converted / upgrade / etc.
  await recordSubscriptionEvent(admin, {
    occurredAt,
    stripeEventId,
    subscriptionId,
    customerId: customerIdFromMeta,
    eventType: "payment_succeeded",
    mrrDelta: 0,
    amount: invoice.amount_paid,
    priceId,
    details: {
      invoice_id: invoice.id,
      billing_reason: invoice.billing_reason ?? null,
      currency: invoice.currency,
    },
  });

  let paymentIntentId = invoicePaymentIntentId(invoice);
  if (!paymentIntentId) {
    try {
      const expanded = await stripe.invoices.retrieve(invoice.id, {
        expand: ["payments.data.payment.payment_intent"],
      });
      paymentIntentId = invoicePaymentIntentId(expanded);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      console.error(
        `Webhook: invoice.paid ${invoice.id} — could not expand payments:`,
        message
      );
    }
  }

  if (!paymentIntentId) {
    console.error(
      `Webhook: invoice.paid ${invoice.id} has amount_paid but no payment_intent — skipping purchase row.`
    );
    return;
  }

  // Attribute the renewal to Fire App vs Fire Pro by invoice line price
  // (or the subscription item's current price), never assume the $9 product.
  const linePriceIds = invoiceLinePriceIds(invoice);
  const subscriptionPriceId = subscriptionItemPriceId(subscription);
  const candidatePriceIds = [
    ...linePriceIds,
    ...(subscriptionPriceId ? [subscriptionPriceId] : []),
  ];

  let product = null;
  for (const priceId of candidatePriceIds) {
    try {
      product = await findProductByStripePriceId(admin, priceId);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        `Webhook: invoice.paid ${invoice.id} price ${priceId}: ${message}`
      );
      continue;
    }
    if (product) break;
  }

  if (!product) {
    console.error(
      `Webhook: invoice.paid ${invoice.id} unmatched Price ${candidatePriceIds.join(", ") || "(none)"} — skipping purchase row, not falling back to Fire App.`
    );
    return;
  }

  const { data: subRow } = await admin
    .from("fire_subscriptions")
    .select("customer_id")
    .eq("stripe_subscription_id", subscriptionId)
    .maybeSingle();

  const customerId =
    subRow?.customer_id ??
    (typeof subscription.metadata?.supabase_customer_id === "string"
      ? subscription.metadata.supabase_customer_id
      : null);

  if (!customerId) {
    console.error(
      `Webhook: invoice.paid ${invoice.id} — could not resolve customer_id.`
    );
    return;
  }

  const invoiceLabel =
    billingReason === "subscription_cycle"
      ? `${product.name} (renewal)`
      : billingReason === "subscription_update"
        ? `${product.name} (plan change)`
        : product.name;
  await setPaymentIntentDescription(paymentIntentId, [invoiceLabel]);

  const isTest = await isAnalyticsTestContext({
    customerId,
    stripeMetadata: subscription.metadata ?? null,
  });

  const { data: insertedRows, error } = await admin
    .from("purchases")
    .upsert(
      [
        {
          customer_id: customerId,
          product_id: product.id,
          stripe_checkout_session_id: null,
          stripe_payment_intent_id: paymentIntentId,
          amount: invoice.amount_paid,
          currency: invoice.currency,
          status: "succeeded" as const,
          billing_reason: invoice.billing_reason ?? null,
          is_test: isTest,
        },
      ],
      { onConflict: "stripe_payment_intent_id,product_id", ignoreDuplicates: true }
    )
    .select("product_id, amount, currency");

  if (error) {
    console.error(
      `Webhook: failed to record Fire App renewal for invoice ${invoice.id}:`,
      error.message
    );
    return;
  }

  await captureBuyerDisplayNameIfEmpty({
    admin,
    customerId,
    paymentIntentId,
  });

  if (insertedRows && insertedRows.length > 0) {
    let paymentMethodType: string | null = null;
    try {
      if (paymentIntentId) {
        const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
        if (typeof pi.payment_method === "string") {
          const pm = await stripe.paymentMethods.retrieve(pi.payment_method);
          paymentMethodType = pm.type;
        } else if (pi.payment_method && typeof pi.payment_method === "object") {
          paymentMethodType = (pi.payment_method as Stripe.PaymentMethod).type ?? null;
        } else if (pi.payment_method_types && pi.payment_method_types.length > 0) {
          paymentMethodType = pi.payment_method_types[0];
        }
      }
    } catch (pmErr) {
      console.warn(`Webhook: could not resolve payment method type for invoice ${invoice.id}:`, pmErr);
    }

    await recordEvent(admin, {
      eventName: "purchase_completed",
      visitorId: "unknown",
      customerId,
      stripeMetadata: subscription.metadata ?? null,
      metadata: {
        invoice_id: invoice.id,
        subscription_id: subscriptionId,
        payment_intent_id: paymentIntentId,
        offer_flow: subscription.metadata?.offer_flow ?? "flow_1",
        products: insertedRows,
        ...(paymentMethodType ? { payment_method_type: paymentMethodType } : {}),
      },
    });

    // Recurring money → Meta standard Subscribe (never Purchase).
    // Fire-and-forget; webhook response is not delayed for CAPI success.
    const eventTime =
      typeof invoice.status_transitions?.paid_at === "number"
        ? invoice.status_transitions.paid_at
        : typeof invoice.created === "number"
          ? invoice.created
          : Math.floor(Date.now() / 1000);

    // Await so the serverless invocation doesn't freeze mid-fetch;
    // sendMetaSubscribe never throws.
    try {
      await sendMetaSubscribe({
        invoiceId: invoice.id,
        customerId,
        amountPaidMinor: invoice.amount_paid,
        currency: invoice.currency,
        eventTime,
      });
    } catch (err) {
      console.error("Webhook: sendMetaSubscribe error:", err);
    }
  }
}

async function handleInvoicePaymentFailed(
  stripeEventId: string,
  invoice: Stripe.Invoice
) {
  const subscriptionId = invoiceSubscriptionId(invoice);
  if (!subscriptionId) return;

  const admin = createAdminClient();

  let subscription: Stripe.Subscription;
  try {
    subscription = await stripe.subscriptions.retrieve(subscriptionId);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error(
      `Webhook: invoice.payment_failed ${invoice.id} — could not load subscription:`,
      message
    );
    return;
  }

  await upsertFireSubscriptionFromStripe(admin, {
    ...subscription,
    status: subscription.status === "canceled" ? "canceled" : "past_due",
  });

  const customerId =
    typeof subscription.metadata?.supabase_customer_id === "string"
      ? subscription.metadata.supabase_customer_id
      : null;

  await recordEvent(admin, {
    eventName: "subscription_payment_failed",
    visitorId: "unknown",
    customerId,
    stripeMetadata: subscription.metadata ?? null,
    metadata: {
      invoice_id: invoice.id,
      subscription_id: subscriptionId,
      attempt_count: invoice.attempt_count,
      amount_due: invoice.amount_due,
      currency: invoice.currency,
    },
  });

  await recordSubscriptionEvent(admin, {
    occurredAt:
      typeof invoice.created === "number"
        ? new Date(invoice.created * 1000)
        : new Date(),
    stripeEventId,
    subscriptionId,
    customerId,
    eventType: "payment_failed",
    mrrDelta: 0,
    amount: invoice.amount_due ?? null,
    priceId: subscriptionItemPriceId(subscription),
    details: {
      invoice_id: invoice.id,
      attempt_count: invoice.attempt_count,
      currency: invoice.currency,
    },
  });
}
