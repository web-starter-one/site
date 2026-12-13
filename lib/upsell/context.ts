import type Stripe from "stripe";
import { stripe } from "@/lib/stripe/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkoutSessionCustomerId } from "@/lib/checkout/buyer";

export type UpsellContext = {
  checkoutSessionId: string;
  stripeCustomerId: string;
  paymentMethodId: string;
  metadata: Record<string, string> | null | undefined;
};

// Confirms this is really someone who just finished a real, paid
// checkout — not a visitor who landed on an upsell URL cold, or guessed
// at someone else's session id. Returns null if any of that can't be
// verified, so callers redirect instead of ever attempting a charge.
//
// Checks, all server-side against Stripe's own record of the session:
// 1. The session actually exists and was actually paid.
// 2. It belongs to the currently signed-in Supabase user (matched via
//    the metadata set when the session was created, or, for a checkout
//    started without a sign-in, via the tie made after the payment).
// 3. It has a Stripe customer and a payment method we can reuse for a
//    one-click off-session charge.
export async function verifyUpsellContext(
  checkoutSessionId: string | null | undefined,
  supabaseUserId: string
): Promise<UpsellContext | null> {
  if (!checkoutSessionId) return null;

  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.retrieve(checkoutSessionId, {
      expand: ["payment_intent"],
    });
  } catch {
    return null;
  }

  if (session.payment_status !== "paid") return null;
  // KIT-023: a checkout started without a sign-in carries no account in its
  // metadata. It is tied to its account after the payment.
  const ownerId = await checkoutSessionCustomerId(createAdminClient(), session);
  if (!ownerId || ownerId !== supabaseUserId) return null;
  if (typeof session.customer !== "string") return null;

  const paymentIntent = session.payment_intent;
  const paymentMethodId =
    paymentIntent && typeof paymentIntent !== "string"
      ? typeof paymentIntent.payment_method === "string"
        ? paymentIntent.payment_method
        : paymentIntent.payment_method?.id ?? null
      : null;

  if (!paymentMethodId) return null;

  return {
    checkoutSessionId,
    stripeCustomerId: session.customer,
    paymentMethodId,
    metadata: session.metadata,
  };
}
