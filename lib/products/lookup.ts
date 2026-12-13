import type { SupabaseClient } from "@supabase/supabase-js";
import {
  FIRE_PRODUCT_KEYS,
  type PriceVariant,
  type ProductKey,
} from "@/lib/products/keys";

export type ProductRow = {
  id: string;
  key: ProductKey;
  name: string;
  stripe_product_id: string;
  stripe_default_price_id: string;
  price_amount: number;
  currency: string;
  product_type: string;
  is_active: boolean;
  image_url?: string | null;
  description?: string | null;
};

export type ProductPriceRow = {
  id: string;
  product_id: string;
  variant: PriceVariant;
  stripe_price_id: string;
  amount: number;
  currency: string;
};

const PRODUCT_SELECT =
  "id, key, name, stripe_product_id, stripe_default_price_id, price_amount, currency, product_type, is_active, image_url, description";

export async function loadProductByKey(
  admin: SupabaseClient,
  key: ProductKey
): Promise<ProductRow | null> {
  const { data, error } = await admin
    .from("products")
    .select(PRODUCT_SELECT)
    .eq("key", key)
    .maybeSingle();

  if (error) {
    throw new Error(`loadProductByKey(${key}): ${error.message}`);
  }
  if (!data?.key) return null;
  return data as ProductRow;
}

export async function loadProductsByKeys(
  admin: SupabaseClient,
  keys: readonly ProductKey[]
): Promise<ProductRow[]> {
  const { data, error } = await admin
    .from("products")
    .select(PRODUCT_SELECT)
    .in("key", [...keys]);

  if (error) {
    throw new Error(`loadProductsByKeys: ${error.message}`);
  }
  return (data ?? []) as ProductRow[];
}

export async function loadPrice(
  admin: SupabaseClient,
  key: ProductKey,
  variant: PriceVariant
): Promise<{ product: ProductRow; price: ProductPriceRow } | null> {
  const product = await loadProductByKey(admin, key);
  if (!product) return null;

  const { data, error } = await admin
    .from("product_prices")
    .select("id, product_id, variant, stripe_price_id, amount, currency")
    .eq("product_id", product.id)
    .eq("variant", variant)
    .maybeSingle();

  if (error) {
    throw new Error(`loadPrice(${key}, ${variant}): ${error.message}`);
  }
  if (!data) return null;
  return { product, price: data as ProductPriceRow };
}

export async function loadFireProductIds(
  admin: SupabaseClient
): Promise<string[]> {
  const rows = await loadProductsByKeys(admin, FIRE_PRODUCT_KEYS);
  return rows.map((row) => row.id);
}

/**
 * Resolve a Stripe Price id to the local product that owns it.
 * product_prices first, then products.stripe_default_price_id.
 * No match → null (caller logs and skips — never Fire App).
 */
export async function findProductByStripePriceId(
  admin: SupabaseClient,
  stripePriceId: string
): Promise<ProductRow | null> {
  const { data: priced, error: priceError } = await admin
    .from("product_prices")
    .select("product_id")
    .eq("stripe_price_id", stripePriceId)
    .maybeSingle();

  if (priceError) {
    throw new Error(`findProductByStripePriceId prices: ${priceError.message}`);
  }

  if (priced?.product_id) {
    const { data, error } = await admin
      .from("products")
      .select(PRODUCT_SELECT)
      .eq("id", priced.product_id)
      .maybeSingle();
    if (error) {
      throw new Error(`findProductByStripePriceId product: ${error.message}`);
    }
    if (data?.key) return data as ProductRow;
  }

  const { data: product, error } = await admin
    .from("products")
    .select(PRODUCT_SELECT)
    .eq("stripe_default_price_id", stripePriceId)
    .maybeSingle();

  if (error) {
    throw new Error(`findProductByStripePriceId default: ${error.message}`);
  }
  if (!product?.key) return null;
  return product as ProductRow;
}

export async function monthlyAmountForStripePriceId(
  admin: SupabaseClient,
  stripePriceId: string
): Promise<number | null> {
  const { data: priced, error: priceError } = await admin
    .from("product_prices")
    .select("amount")
    .eq("stripe_price_id", stripePriceId)
    .maybeSingle();
  if (priceError) {
    throw new Error(`monthlyAmountForStripePriceId prices: ${priceError.message}`);
  }
  if (typeof priced?.amount === "number") return priced.amount;

  const { data: product, error } = await admin
    .from("products")
    .select("price_amount")
    .eq("stripe_default_price_id", stripePriceId)
    .maybeSingle();
  if (error) {
    throw new Error(`monthlyAmountForStripePriceId product: ${error.message}`);
  }
  return typeof product?.price_amount === "number" ? product.price_amount : null;
}
