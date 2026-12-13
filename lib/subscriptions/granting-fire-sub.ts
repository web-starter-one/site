import type { SupabaseClient } from "@supabase/supabase-js";
import {
  fireSubscriptionGrantsAccess,
  type FireSubscriptionRow,
} from "@/lib/subscriptions/fire-subscription";

const GRANT_SELECT =
  "status, current_period_end, cancel_at_period_end, stripe_subscription_id, product_id, stripe_price_id";

/**
 * Any granting Fire subscription for this customer — Fire App or Fire
 * App Pro. Do not filter by a single product uuid: a Pro-only filter
 * would start a second $9 sub.
 */
export async function findGrantingFireSubscription(
  admin: SupabaseClient,
  customerId: string
): Promise<FireSubscriptionRow | null> {
  const { data: rows, error } = await admin
    .from("fire_subscriptions")
    .select(GRANT_SELECT)
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false });

  if (error) {
    console.error(
      `findGrantingFireSubscription(${customerId}): ${error.message}`
    );
    return null;
  }

  for (const row of rows ?? []) {
    if (fireSubscriptionGrantsAccess(row)) {
      return row;
    }
  }
  return null;
}

/** Any fire_subscriptions row at all — used to skip the trial on resubscribe. */
export async function customerHasFireSubscriptionRow(
  admin: SupabaseClient,
  customerId: string
): Promise<boolean> {
  const { data, error } = await admin
    .from("fire_subscriptions")
    .select("id")
    .eq("customer_id", customerId)
    .limit(1);

  if (error) {
    console.error(
      `customerHasFireSubscriptionRow(${customerId}): ${error.message}`
    );
    return false;
  }
  return (data?.length ?? 0) > 0;
}
