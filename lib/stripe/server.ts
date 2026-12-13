import Stripe from "stripe";

// Shared server-side Stripe SDK client. Server-only — built from
// STRIPE_SECRET_KEY, which must never reach the browser.
export const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
