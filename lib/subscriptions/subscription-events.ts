import type { SupabaseClient } from "@supabase/supabase-js";
import { withoutTestRows } from "@/lib/admin/include-test-server";
import { isAnalyticsTestContext } from "@/lib/tracking/test-context";
import { fetchPaged } from "@/lib/supabase/paged-query";

/**
 * Append-only Fire App subscription ledger (public.subscription_events).
 * Writers must never throw into the Stripe webhook — every failure is
 * logged and swallowed so existing webhook behavior is unchanged.
 */

export type SubscriptionEventType =
  | "trial_started"
  | "trial_converted"
  | "payment_succeeded"
  | "payment_failed"
  | "upgrade"
  | "downgrade"
  | "cancellation";

export type SubscriptionEventInsert = {
  occurredAt: Date;
  stripeEventId: string;
  subscriptionId: string;
  customerId: string | null;
  eventType: SubscriptionEventType;
  /** Signed monthly MRR movement in minor units (cents). */
  mrrDelta?: number;
  /** Related charge amount in minor units (cents), when applicable. */
  amount?: number | null;
  priceId?: string | null;
  details?: Record<string, unknown> | null;
  isTest?: boolean;
};

export type SubscriptionEventRow = {
  occurred_at: string;
  event_type: SubscriptionEventType;
  mrr_delta: number | string;
  amount: number | string | null;
  subscription_id: string;
  customer_id: string | null;
  details: Record<string, unknown> | null;
};

/**
 * Idempotent insert on stripe_event_id. Never throws — ledger failures
 * must not change webhook response codes or interrupt existing writes.
 */
export async function recordSubscriptionEvent(
  admin: SupabaseClient,
  row: SubscriptionEventInsert
): Promise<void> {
  try {
    const isTest =
      row.isTest ??
      (await isAnalyticsTestContext({ customerId: row.customerId }));
    const { error } = await admin.from("subscription_events").upsert(
      {
        occurred_at: row.occurredAt.toISOString(),
        stripe_event_id: row.stripeEventId,
        subscription_id: row.subscriptionId,
        customer_id: row.customerId,
        event_type: row.eventType,
        mrr_delta: row.mrrDelta ?? 0,
        amount: row.amount ?? null,
        price_id: row.priceId ?? null,
        details: row.details ?? null,
        is_test: isTest,
      },
      { onConflict: "stripe_event_id", ignoreDuplicates: true }
    );
    if (error) {
      console.error(
        `subscription_events: insert failed for ${row.stripeEventId} (${row.eventType}):`,
        error.message
      );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error(
      `subscription_events: unexpected failure for ${row.stripeEventId} (${row.eventType}):`,
      message
    );
  }
}

/** Earliest ledger timestamp, or null when the table is empty / unreadable. */
export async function subscriptionLedgerEarliestAt(
  admin: SupabaseClient
): Promise<Date | null> {
  try {
    const { data, error } = await withoutTestRows(
      admin.from("subscription_events").select("occurred_at")
    )
      .order("occurred_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error) {
      console.error("subscription_events: earliest lookup failed:", error.message);
      return null;
    }
    if (!data?.occurred_at) return null;
    return new Date(data.occurred_at);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("subscription_events: earliest lookup threw:", message);
    return null;
  }
}

/**
 * True when the ledger's history starts at or before the period start —
 * safe to use for period figures without under-counting pre-ledger life.
 * All-time (since=null) never qualifies for a young ledger.
 */
export async function subscriptionLedgerCoversPeriod(
  admin: SupabaseClient,
  since: Date | null
): Promise<boolean> {
  if (!since) return false;
  const earliest = await subscriptionLedgerEarliestAt(admin);
  if (!earliest) return false;
  return earliest.getTime() <= since.getTime();
}

export async function listSubscriptionEventsInPeriod(
  admin: SupabaseClient,
  since: Date | null,
  eventTypes?: SubscriptionEventType[],
  until?: Date | null
): Promise<SubscriptionEventRow[]> {
  try {
    let query = withoutTestRows(
      admin
        .from("subscription_events")
        .select(
          "occurred_at, event_type, mrr_delta, amount, subscription_id, customer_id, details"
        )
    ).order("occurred_at", { ascending: true });
    if (since) query = query.gte("occurred_at", since.toISOString());
    if (until) query = query.lt("occurred_at", until.toISOString());
    if (eventTypes && eventTypes.length > 0) {
      query = query.in("event_type", eventTypes);
    }
    const { data, error } = await fetchPaged<SubscriptionEventRow>(query, {
      pageSize: 1000,
      maxRows: 50000,
    });
    if (error) {
      console.error("subscription_events: period list failed:", error.message);
      return [];
    }
    return data ?? [];
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("subscription_events: period list threw:", message);
    return [];
  }
}

export function eventMrrDelta(row: SubscriptionEventRow): number {
  const n = Number(row.mrr_delta);
  return Number.isFinite(n) ? n : 0;
}
