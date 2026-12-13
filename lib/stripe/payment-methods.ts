import type Stripe from "stripe";

// KIT-034 (J67, J68): the order form offers few ways to pay. Which ways a
// site can offer is set in its own Stripe account; the kit only leaves out
// the ones named here, wherever it starts a checkout. Card, Link, Apple Pay
// and Google Pay stay, and so does whatever Stripe offers through Link by
// itself (the "Bank" choice). Amazon Pay shows once it is switched on in
// the site's Stripe account.
export const EXCLUDED_PAYMENT_METHOD_TYPES: Stripe.Checkout.SessionCreateParams.ExcludedPaymentMethodType[] =
  ["cashapp"];
