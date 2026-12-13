import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { findProductByStripePriceId } from "@/lib/products/lookup";
import { isAnalyticsTestContext } from "@/lib/tracking/test-context";

// Stripe SDK v22 keeps current_period_start / current_period_end on each
// subscription item, not on the Subscription root. Fire App is always a
// single-item subscription. These two timestamps are the Stripe billing
// cycle (trial window while trialing, then each paid month).
export function subscriptionPeriodStart(
  subscription: Stripe.Subscription
): Date | null {
  const start = subscription.items.data[0]?.current_period_start;
  if (typeof start !== "number") return null;
  return new Date(start * 1000);
}

export function subscriptionPeriodEnd(subscription: Stripe.Subscription): Date | null {
  const end = subscription.items.data[0]?.current_period_end;
  if (typeof end !== "number") return null;
  return new Date(end * 1000);
}

// Billing Portal (API 2026-03-25+) schedules cancel-at-period-end via
// `cancel_at` and often leaves the older `cancel_at_period_end` boolean
// false. Treat either signal as "scheduled to cancel."
export function subscriptionCancelAt(subscription: Stripe.Subscription): Date | null {
  if (typeof subscription.cancel_at !== "number") return null;
  return new Date(subscription.cancel_at * 1000);
}

export function subscriptionScheduledToCancel(
  subscription: Stripe.Subscription
): boolean {
  return (
    Boolean(subscription.cancel_at_period_end) ||
    typeof subscription.cancel_at === "number"
  );
}

export function subscriptionCustomerId(subscription: Stripe.Subscription): string | null {
  return typeof subscription.customer === "string"
    ? subscription.customer
    : subscription.customer?.id ?? null;
}

/** Stripe Price id on the subscription's first (and only) item. */
export function subscriptionItemPriceId(
  subscription: Stripe.Subscription
): string | null {
  const price = subscription.items.data[0]?.price;
  if (!price) return null;
  return typeof price === "string" ? price : price.id;
}

const KNOWN_STATUSES = new Set([
  "trialing",
  "active",
  "past_due",
  "canceled",
  "unpaid",
  "incomplete",
  "incomplete_expired",
  "paused",
]);

export function normalizeSubscriptionStatus(status: string): string {
  return KNOWN_STATUSES.has(status) ? status : "canceled";
}

// Upsert from a Stripe Subscription object. Resolves customer_id via
// metadata.supabase_customer_id first, then customers.stripe_customer_id.
export async function upsertFireSubscriptionFromStripe(
  admin: SupabaseClient,
  subscription: Stripe.Subscription
): Promise<void> {
  const stripeSubscriptionId = subscription.id;
  const status = normalizeSubscriptionStatus(subscription.status);
  const billingPeriodStart = subscriptionPeriodStart(subscription);
  const billingPeriodEnd = subscriptionPeriodEnd(subscription);
  // Prefer cancel_at when present — that's the real end-of-access date for
  // portal-scheduled cancellations (may match item period end, or differ).
  // Do not use this for scorecard counting; that uses the billing cycle.
  const accessPeriodEnd =
    subscriptionCancelAt(subscription) ?? billingPeriodEnd;
  const cancelAtPeriodEnd = subscriptionScheduledToCancel(subscription);

  let customerId =
    typeof subscription.metadata?.supabase_customer_id === "string"
      ? subscription.metadata.supabase_customer_id
      : null;

  if (!customerId) {
    const stripeCustomerId = subscriptionCustomerId(subscription);
    if (!stripeCustomerId) {
      console.error(
        `fire_subscriptions: subscription ${stripeSubscriptionId} has no customer — cannot upsert.`
      );
      return;
    }
    const { data: customer } = await admin
      .from("customers")
      .select("id")
      .eq("stripe_customer_id", stripeCustomerId)
      .maybeSingle();
    customerId = customer?.id ?? null;
  }

  if (!customerId) {
    console.error(
      `fire_subscriptions: could not resolve customer for subscription ${stripeSubscriptionId}.`
    );
    return;
  }

  const stripePriceId = subscriptionItemPriceId(subscription);

  // Product follows the current Price. Do not prefer
  // metadata.fire_app_product_id — that is set at trial start to Fire App
  // and stays stale after a Pro price swap.
  let productId: string | null = null;
  if (stripePriceId) {
    try {
      const mapped = await findProductByStripePriceId(admin, stripePriceId);
      productId = mapped?.id ?? null;
      if (!mapped) {
        console.error(
          `fire_subscriptions: unmatched Price ${stripePriceId} for ${stripeSubscriptionId} — not falling back to Fire App.`
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`fire_subscriptions: price map failed: ${message}`);
    }
  }

  if (
    !productId &&
    typeof subscription.metadata?.fire_app_product_id === "string"
  ) {
    productId = subscription.metadata.fire_app_product_id;
  }

  if (!productId) {
    console.error(
      `fire_subscriptions: no product for subscription ${stripeSubscriptionId} — cannot upsert.`
    );
    return;
  }

  const isTest = await isAnalyticsTestContext({
    customerId,
    stripeMetadata: subscription.metadata ?? null,
  });

  const { error } = await admin.from("fire_subscriptions").upsert(
    {
      customer_id: customerId,
      product_id: productId,
      stripe_subscription_id: stripeSubscriptionId,
      status,
      current_period_start: billingPeriodStart?.toISOString() ?? null,
      billing_period_end: billingPeriodEnd?.toISOString() ?? null,
      current_period_end: accessPeriodEnd?.toISOString() ?? null,
      cancel_at_period_end: cancelAtPeriodEnd,
      stripe_price_id: stripePriceId,
      is_test: isTest,
    },
    { onConflict: "stripe_subscription_id" }
  );

  if (error) {
    console.error(
      `fire_subscriptions: upsert failed for ${stripeSubscriptionId}:`,
      error.message
    );
  }
}

export type FireSubscriptionRow = {
  status: string;
  current_period_start?: string | null;
  billing_period_end?: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  stripe_subscription_id: string;
  stripe_price_id?: string | null;
  product_id?: string | null;
};

export type FireBillingPeriod = {
  start: Date;
  end: Date;
};

function periodFromRow(row: FireSubscriptionRow): FireBillingPeriod | null {
  if (!row.current_period_start || !row.billing_period_end) return null;
  const start = new Date(row.current_period_start);
  const end = new Date(row.billing_period_end);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  if (end.getTime() <= start.getTime()) return null;
  return { start, end };
}

export async function loadFireBillingPeriod(
  admin: SupabaseClient,
  row: FireSubscriptionRow
): Promise<FireBillingPeriod | null> {
  const fromRow = periodFromRow(row);
  if (fromRow) return fromRow;

  const { data: stored, error: storedError } = await admin
    .from("fire_subscriptions")
    .select("current_period_start, billing_period_end")
    .eq("stripe_subscription_id", row.stripe_subscription_id)
    .maybeSingle();

  if (!storedError && stored) {
    const fromStored = periodFromRow({
      ...row,
      current_period_start: stored.current_period_start as string | null,
      billing_period_end: stored.billing_period_end as string | null,
    });
    if (fromStored) return fromStored;
  }

  try {
    const { stripe } = await import("@/lib/stripe/server");
    const subscription = await stripe.subscriptions.retrieve(
      row.stripe_subscription_id
    );
    await upsertFireSubscriptionFromStripe(admin, subscription);
    const start = subscriptionPeriodStart(subscription);
    const end = subscriptionPeriodEnd(subscription);
    if (!start || !end || end.getTime() <= start.getTime()) return null;
    return { start, end };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(
      `loadFireBillingPeriod(${row.stripe_subscription_id}): ${message}`
    );
    return null;
  }
}

// Access while trialing / active / past_due, or canceled but still before
// current_period_end. Missing row → no access (fail-open is removed).
export function fireSubscriptionGrantsAccess(
  row: FireSubscriptionRow,
  now: Date = new Date()
): boolean {
  if (row.status === "trialing" || row.status === "active" || row.status === "past_due") {
    return true;
  }
  if (row.status === "canceled" && row.current_period_end) {
    return new Date(row.current_period_end).getTime() > now.getTime();
  }
  return false;
}

export type FireSubscriptionDetailRows = {
  planName: string;
  priceLabel: string;
  statusLabel: string;
  /** e.g. { label: "Renews", value: "Aug 15, 2026" }; omitted when no date row. */
  dateRow: { label: string; value: string } | null;
};

/** Account-page label/value rows for the subscription card. */
export function fireSubscriptionDetailRows(
  row: FireSubscriptionRow,
  planName: string,
  monthlyPriceLabel: string,
  now: Date = new Date()
): FireSubscriptionDetailRows {
  const dateLabel = row.current_period_end
    ? new Date(row.current_period_end).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : null;

  // Scheduled cancel beats trial/active so a canceling trial never says
  // "First charge".
  if (row.cancel_at_period_end && (row.status === "active" || row.status === "trialing")) {
    return {
      planName,
      priceLabel: monthlyPriceLabel,
      statusLabel: "Cancelling",
      dateRow: dateLabel
        ? { label: "Cancels", value: dateLabel }
        : { label: "Cancels", value: "at period end" },
    };
  }
  if (row.status === "trialing") {
    return {
      planName,
      priceLabel: monthlyPriceLabel,
      statusLabel: "Free trial",
      dateRow: dateLabel ? { label: "First charge", value: dateLabel } : null,
    };
  }
  if (row.status === "past_due") {
    return {
      planName,
      priceLabel: monthlyPriceLabel,
      statusLabel: "Past due",
      dateRow: null,
    };
  }
  if (row.status === "active") {
    return {
      planName,
      priceLabel: monthlyPriceLabel,
      statusLabel: "Active",
      dateRow: dateLabel ? { label: "Renews", value: dateLabel } : null,
    };
  }
  if (row.status === "canceled") {
    const stillInPeriod =
      dateLabel != null &&
      row.current_period_end != null &&
      new Date(row.current_period_end).getTime() > now.getTime();
    return {
      planName,
      priceLabel: monthlyPriceLabel,
      statusLabel: "Canceled",
      dateRow: stillInPeriod ? { label: "Cancels", value: dateLabel! } : null,
    };
  }
  return {
    planName,
    priceLabel: monthlyPriceLabel,
    statusLabel: row.status,
    dateRow: null,
  };
}
