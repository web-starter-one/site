import type Stripe from "stripe";
import { kitConfig } from "@/kit.config";
import { stripe } from "@/lib/stripe/server";

const MAX_NAME = 256;
const MAX_DESCRIPTION = 1000;

/** Stripe Customer.name / PaymentIntent.description for the Dashboard. */
export function stripePersonName(
  ...candidates: (string | null | undefined)[]
): string | null {
  for (const raw of candidates) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (trimmed) return trimmed.slice(0, MAX_NAME);
  }
  return null;
}

export function stripeChargeDescription(productNames: string[]): string {
  const parts = productNames.map((name) => name.trim()).filter(Boolean);
  const text = parts.length > 0 ? parts.join(" + ") : kitConfig.siteName;
  return text.slice(0, MAX_DESCRIPTION);
}

function lineItemLabel(item: Stripe.LineItem): string | null {
  if (item.description?.trim()) return item.description.trim();
  const product = item.price?.product;
  if (product && typeof product !== "string" && !product.deleted) {
    const name = product.name?.trim();
    if (name) return name;
  }
  return null;
}

/**
 * Stamp the Checkout Session's PaymentIntent with the current line-item
 * product names so the customer Payments list is readable. Never throws —
 * a description miss must not break checkout.
 */
export async function setCheckoutPaymentDescription(
  checkoutSessionId: string
): Promise<void> {
  try {
    const [session, items] = await Promise.all([
      stripe.checkout.sessions.retrieve(checkoutSessionId, {
        expand: ["payment_intent"],
      }),
      stripe.checkout.sessions.listLineItems(checkoutSessionId, {
        limit: 100,
        expand: ["data.price.product"],
      }),
    ]);
    const names = items.data
      .map(lineItemLabel)
      .filter((name): name is string => Boolean(name));
    const paymentIntent = session.payment_intent;
    const paymentIntentId =
      typeof paymentIntent === "string" ? paymentIntent : paymentIntent?.id;
    if (!paymentIntentId) return;
    await stripe.paymentIntents.update(paymentIntentId, {
      description: stripeChargeDescription(names),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(
      `setCheckoutPaymentDescription ${checkoutSessionId}:`,
      message
    );
  }
}

/** Best-effort PaymentIntent description. Never throws. */
export async function setPaymentIntentDescription(
  paymentIntentId: string,
  productNames: string[]
): Promise<void> {
  try {
    await stripe.paymentIntents.update(paymentIntentId, {
      description: stripeChargeDescription(productNames),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(
      `setPaymentIntentDescription ${paymentIntentId}:`,
      message
    );
  }
}
