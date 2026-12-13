import { kitConfig } from "@/kit.config";
import {
  FIRE_APP_PRODUCT_KEY,
  FIRE_APP_PRO_PRODUCT_KEY,
} from "@/lib/products/keys";

const PLAN_KEYS: readonly string[] = [
  FIRE_APP_PRODUCT_KEY,
  FIRE_APP_PRO_PRODUCT_KEY,
];

/** KIT-011: with the monthly plan off, the admin leaves its rows and cards out. */
export function withoutMonthlyPlan<T extends { productKey: string }>(
  items: T[],
): T[] {
  if (kitConfig.monthlyPlan) return items;
  return items.filter((item) => !PLAN_KEYS.includes(item.productKey));
}
