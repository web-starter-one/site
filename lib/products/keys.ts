/** Stable product identity. Code looks up by key, never by display name. */
export const PRODUCT_KEYS = [
  "main-product",
  "order-bump",
  "upsell-1",
  "upsell-2",
  "app",
  "app-pro",
] as const;

export type ProductKey = (typeof PRODUCT_KEYS)[number];

export type PriceVariant = "standard" | "upsell";

export const FRONTEND_PRODUCT_KEY = "main-product" as const;
export const BUMP_PRODUCT_KEY = "order-bump" as const;
export const UPSELL_1_KEY = "upsell-1" as const;
export const UPSELL_2_KEY = "upsell-2" as const;
export const FIRE_APP_PRODUCT_KEY = "app" as const;
export const FIRE_APP_PRO_PRODUCT_KEY = "app-pro" as const;

export const FIRE_PRODUCT_KEYS = [
  FIRE_APP_PRODUCT_KEY,
  FIRE_APP_PRO_PRODUCT_KEY,
] as const;

export function isProductKey(value: string): value is ProductKey {
  return (PRODUCT_KEYS as readonly string[]).includes(value);
}

/**
 * Former names of a product, each pointing to its key, so the admin's
 * reports still count events that were recorded under a former name. A
 * site adds a line here when it renames a product. Empty in the kit.
 */
export const PRODUCT_NAME_ALIASES: Record<string, ProductKey> = {};

export function productKeyFromName(name: string): ProductKey | null {
  if (isProductKey(name)) return name;
  return PRODUCT_NAME_ALIASES[name] ?? null;
}

/** The members address of a product. The pro plan shares the app's page. */
export function membersSlugForProductKey(key: ProductKey): string {
  if (key === FIRE_APP_PRO_PRODUCT_KEY) return "app";
  return key;
}
