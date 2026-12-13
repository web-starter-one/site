import {
  FRONTEND_PRODUCT_KEY,
  BUMP_PRODUCT_KEY,
  UPSELL_1_KEY,
  UPSELL_2_KEY,
  type ProductKey,
} from "@/lib/products/keys";

/** The one-time products a member can buy from the members home, funnel order. */
export const MEMBERS_DASHBOARD_ONE_TIME_PRODUCTS: ProductKey[] = [
  FRONTEND_PRODUCT_KEY,
  BUMP_PRODUCT_KEY,
  UPSELL_1_KEY,
  UPSELL_2_KEY,
];

export type MembersDashboardProductKey =
  (typeof MEMBERS_DASHBOARD_ONE_TIME_PRODUCTS)[number];

/** Whole dollars, no cents — e.g. "$27". */
export function formatWholeDollars(
  amountMinorUnits: number,
  currency: string
): string {
  const dollars = Math.round(amountMinorUnits / 100);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(dollars);
}

/**
 * Product thumbnail for dashboard rows and purchase sheets: the product's
 * own picture (`products.image_url`). A product without one gets none, and
 * ProductImage draws its neutral placeholder (KIT-015).
 */
export function productImageSrc(
  slug: string,
  imageUrl: string | null | undefined
): string | null {
  void slug;
  if (imageUrl && imageUrl.trim()) return imageUrl.trim();
  return null;
}
