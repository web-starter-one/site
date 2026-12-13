import type { SupabaseClient } from "@supabase/supabase-js";
import { loadProductByKey } from "@/lib/products/lookup";
import type { ProductKey } from "@/lib/products/keys";

/** The one public.products id that counts as owning `key`. */
export async function productIdForKey(
  admin: SupabaseClient,
  key: ProductKey
): Promise<string | null> {
  const product = await loadProductByKey(admin, key);
  return product?.id ?? null;
}

export async function productIdsForKey(
  admin: SupabaseClient,
  key: ProductKey
): Promise<string[]> {
  const id = await productIdForKey(admin, key);
  return id ? [id] : [];
}
