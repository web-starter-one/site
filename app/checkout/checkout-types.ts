// Shared shape for a product as shown on /checkout step 2 — both the
// main product (order summary) and the bump offer use this. Always
// sourced from public.products server-side (checkout-payment-step.tsx),
// never from Stripe Elements directly, so the image/name/description
// shown here can never be null or missing "why" — it's the same
// products table the rest of the app already reads.
export type CheckoutProductSummary = {
  key: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  priceAmount: number;
  currency: string;
};

export function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(amount / 100);
}
