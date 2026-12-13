import { FRONTEND_PRODUCT_KEY } from "@/lib/products/keys";
import { productIdsForKey } from "@/lib/products/catalog-access";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Succeeded purchase of the main product. Owning the order bump, an
 * upsell or the app without it must not count.
 */
export async function customerOwnsFrontendProduct(
  admin: SupabaseClient,
  customerId: string
): Promise<boolean> {
  const ids = await productIdsForKey(admin, FRONTEND_PRODUCT_KEY);
  if (ids.length === 0) return false;

  const { data, error } = await admin
    .from("purchases")
    .select("id")
    .eq("customer_id", customerId)
    .eq("status", "succeeded")
    .in("product_id", ids)
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`customerOwnsFrontendProduct: ${error.message}`);
  }
  return Boolean(data);
}
