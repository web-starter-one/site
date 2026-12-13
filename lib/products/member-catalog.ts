import products from "@/kit.products.json";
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
//
// KIT-038: the four products' names come from kit.products.json, the one
// place a site owner changes a product's name, description, picture and
// price. The one-line descriptions here are for members and stay here.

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
    title: products["main-product"].name,
    description: "The complete step-by-step guide, with lifetime access.",
  },
  "order-bump": {
    title: products["order-bump"].name,
    description: "The fast track to your first result.",
  },
  "upsell-1": {
    title: products["upsell-1"].name,
    description: "The complete step-by-step system.",
  },
  "upsell-2": {
    title: products["upsell-2"].name,
    description: "The done-for-you pack.",
  },
};

export const LAUNCH_PRODUCT_KEYS = Object.keys(MEMBER_CATALOG) as ProductKey[];

export function getMemberCatalogEntry(key: ProductKey): MemberCatalogEntry {
  return MEMBER_CATALOG[key];
}
