import type Stripe from "stripe";
import { stripe } from "@/lib/stripe/server";

/** Default card on the Stripe customer, or the first saved card. */
export async function getCustomerPaymentMethodId(
  stripeCustomerId: string
): Promise<string | null> {
  let customer: Stripe.Customer | Stripe.DeletedCustomer;
  try {
    customer = await stripe.customers.retrieve(stripeCustomerId);
  } catch {
    return null;
  }
  if (customer.deleted) return null;

  const def = customer.invoice_settings?.default_payment_method;
  if (typeof def === "string" && def.length > 0) return def;
  if (def && typeof def === "object" && "id" in def && typeof def.id === "string") {
    return def.id;
  }

  const listed = await stripe.paymentMethods.list({
    customer: stripeCustomerId,
    type: "card",
    limit: 1,
  });
  return listed.data[0]?.id ?? null;
}
