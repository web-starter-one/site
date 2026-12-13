import type { SupabaseClient } from "@supabase/supabase-js";
import { isAnalyticsTestContext } from "@/lib/tracking/test-context";

/**
 * Ledger row for a Fire App / Fire App Pro invoice (renewal or plan
 * change). $0 trial upgrades have no PaymentIntent — those are deduped
 * by customer + product + billing_reason so the upgrade API and
 * invoice.paid webhook do not write the same line twice.
 */
export async function recordFirePlanPurchase(
  admin: SupabaseClient,
  args: {
    customerId: string;
    productId: string;
    amount: number;
    currency: string;
    billingReason: string;
    stripePaymentIntentId: string | null;
  }
): Promise<void> {
  const isTest = await isAnalyticsTestContext({ customerId: args.customerId });

  if (args.stripePaymentIntentId) {
    const { error } = await admin.from("purchases").upsert(
      [
        {
          customer_id: args.customerId,
          product_id: args.productId,
          stripe_checkout_session_id: null,
          stripe_payment_intent_id: args.stripePaymentIntentId,
          amount: args.amount,
          currency: args.currency,
          status: "succeeded" as const,
          billing_reason: args.billingReason,
          is_test: isTest,
        },
      ],
      { onConflict: "stripe_payment_intent_id,product_id", ignoreDuplicates: true }
    );
    if (error) {
      console.error(
        `recordFirePlanPurchase PI ${args.stripePaymentIntentId}:`,
        error.message
      );
    }
    return;
  }

  const { data: existing, error: existingError } = await admin
    .from("purchases")
    .select("id")
    .eq("customer_id", args.customerId)
    .eq("product_id", args.productId)
    .eq("billing_reason", args.billingReason)
    .is("stripe_payment_intent_id", null)
    .limit(1)
    .maybeSingle();

  if (existingError) {
    console.error(`recordFirePlanPurchase lookup: ${existingError.message}`);
    return;
  }
  if (existing) return;

  const { error } = await admin.from("purchases").insert({
    customer_id: args.customerId,
    product_id: args.productId,
    stripe_checkout_session_id: null,
    stripe_payment_intent_id: null,
    amount: args.amount,
    currency: args.currency,
    status: "succeeded" as const,
    billing_reason: args.billingReason,
    is_test: isTest,
  });

  if (error) {
    console.error(`recordFirePlanPurchase insert: ${error.message}`);
  }
}
