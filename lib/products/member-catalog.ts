import type { ProductKey } from "@/lib/products/keys";

// Member-facing product titles and descriptions for the /members dashboard.
//
// Deliberately separate from the products table's own `description` column
// (set when the product is made, scripts/kit-stripe-setup.mjs) — that copy is sales-page marketing
// language, not the one-line summary a member who ALREADY owns the thing
// should see on their dashboard. The dashboard reads titles/descriptions
// from this file only; it never falls back to Stripe's field.
//
// Keyed by products.key — display name may change; these object keys must not.

export type MemberCatalogEntry = {
  title: string;
  description: string;
};

export const MEMBER_CATALOG: Record<ProductKey, MemberCatalogEntry> = {
  "app": {
    title: "Demo Monthly Plan",
    description: "Full access to the app, billed monthly.",
  },
  "app-pro": {
    title: "Demo Monthly Plan Pro",
    description: "Everything in the monthly plan, plus the pro features.",
  },
  "main-product": {
    title: "Demo Main Product",
    description: "The complete step-by-step guide, with lifetime access.",
  },
  "order-bump": {
    title: "Demo Order Bump",
    description: "The fast track to your first result.",
  },
  "upsell-1": {
    title: "Demo Upsell 1",
    description: "The complete step-by-step system.",
  },
  "upsell-2": {
    title: "Demo Upsell 2",
    description: "The done-for-you pack.",
  },
};

export const LAUNCH_PRODUCT_KEYS = Object.keys(MEMBER_CATALOG) as ProductKey[];

export function getMemberCatalogEntry(key: ProductKey): MemberCatalogEntry {
  return MEMBER_CATALOG[key];
}
