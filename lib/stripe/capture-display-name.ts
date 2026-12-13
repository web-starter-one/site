import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { stripe } from "@/lib/stripe/server";
import { stripePersonName } from "@/lib/stripe/merchant-label";

function nameFromPaymentMethod(
  paymentMethod: Stripe.PaymentIntent["payment_method"]
): string | null {
  if (!paymentMethod || typeof paymentMethod === "string") return null;
  return stripePersonName(paymentMethod.billing_details?.name);
}

function nameFromCharge(
  charge: Stripe.PaymentIntent["latest_charge"]
): string | null {
  if (!charge || typeof charge === "string") return null;
  return stripePersonName(charge.billing_details?.name);
}

function nameFromPaymentIntent(paymentIntent: Stripe.PaymentIntent): string | null {
  return stripePersonName(
    nameFromPaymentMethod(paymentIntent.payment_method),
    nameFromCharge(paymentIntent.latest_charge)
  );
}

async function nameFromPaymentIntentId(
  paymentIntentId: string | null | undefined
): Promise<string | null> {
  if (!paymentIntentId) return null;
  const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId, {
    expand: ["payment_method", "latest_charge"],
  });
  return nameFromPaymentIntent(paymentIntent);
}

/**
 * If the buyer has no display_name yet, copy Stripe's billing name onto
 * public.customers. Never overwrites an existing name. Never throws —
 * purchase recording must not depend on this succeeding.
 */
export async function captureBuyerDisplayNameIfEmpty({
  admin,
  customerId,
  checkoutSession,
  paymentIntent,
  paymentIntentId,
}: {
  admin: SupabaseClient;
  customerId: string;
  checkoutSession?: Stripe.Checkout.Session | null;
  paymentIntent?: Stripe.PaymentIntent | null;
  paymentIntentId?: string | null;
}): Promise<void> {
  try {
    let name = stripePersonName(checkoutSession?.customer_details?.name);
    if (!name && paymentIntent) {
      name = nameFromPaymentIntent(paymentIntent);
    }
    if (!name) {
      name = await nameFromPaymentIntentId(
        paymentIntentId ??
          (typeof paymentIntent?.id === "string" ? paymentIntent.id : null) ??
          (typeof checkoutSession?.payment_intent === "string"
            ? checkoutSession.payment_intent
            : checkoutSession?.payment_intent?.id ?? null)
      );
    }
    if (!name) return;

    const { data: row, error: readError } = await admin
      .from("customers")
      .select("display_name")
      .eq("id", customerId)
      .maybeSingle();

    if (readError) {
      console.error(
        `captureBuyerDisplayNameIfEmpty: read ${customerId}:`,
        readError.message
      );
      return;
    }

    if (typeof row?.display_name === "string" && row.display_name.trim()) {
      return;
    }

    const { error: writeError } = await admin
      .from("customers")
      .update({ display_name: name })
      .eq("id", customerId);

    if (writeError) {
      console.error(
        `captureBuyerDisplayNameIfEmpty: write ${customerId}:`,
        writeError.message
      );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`captureBuyerDisplayNameIfEmpty ${customerId}:`, message);
  }
}
