import type { SupabaseClient } from "@supabase/supabase-js";
import { FIRE_APP_PRO_PRODUCT_KEY, type ProductKey } from "@/lib/products/keys";
import { loadProductByKey, type ProductRow } from "@/lib/products/lookup";
import {
  findGrantingFireSubscription,
} from "@/lib/subscriptions/granting-fire-sub";

export type FirePlan = {
  grantsAccess: boolean;
  isPro: boolean;
  productKey: ProductKey | null;
  planName: string | null;
  product: ProductRow | null;
  stripePriceId: string | null;
};

/**
 * True only when public.customers.is_admin is exactly true. Same
 * fail-closed comparison as lib/admin/guard.ts (error / missing row /
 * missing column → false). Reads the customer being resolved, not the
 * caller session, so Pro is never granted to a non-admin id.
 */
async function customerIsAdmin(
  admin: SupabaseClient,
  customerId: string
): Promise<boolean> {
  try {
    const { data: customer, error } = await admin
      .from("customers")
      .select("is_admin")
      .eq("id", customerId)
      .maybeSingle();
    return !error && customer?.is_admin === true;
  } catch {
    return false;
  }
}

/**
 * Current Fire plan from the granting subscription's product row.
 * Unrecognised / missing product → not Pro (and log). Never pretend
 * they are Fire App for MRR, and do not silently call them Fire App Pro.
 *
 * Admin accounts are Fire App Pro with no Stripe subscription.
 */
export async function resolveFirePlan(
  admin: SupabaseClient,
  customerId: string
): Promise<FirePlan> {
  if (await customerIsAdmin(admin, customerId)) {
    let product: ProductRow | null = null;
    try {
      product = await loadProductByKey(admin, FIRE_APP_PRO_PRODUCT_KEY);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`resolveFirePlan admin Pro product: ${message}`);
    }
    return {
      grantsAccess: true,
      isPro: true,
      productKey: FIRE_APP_PRO_PRODUCT_KEY,
      planName: product?.name ?? null,
      product,
      stripePriceId: product?.stripe_default_price_id ?? null,
    };
  }

  const sub = await findGrantingFireSubscription(admin, customerId);
  if (!sub) {
    return {
      grantsAccess: false,
      isPro: false,
      productKey: null,
      planName: null,
      product: null,
      stripePriceId: null,
    };
  }

  const { data: subRow, error } = await admin
    .from("fire_subscriptions")
    .select("product_id, stripe_price_id")
    .eq("stripe_subscription_id", sub.stripe_subscription_id)
    .maybeSingle();

  if (error) {
    console.error(`resolveFirePlan: ${error.message}`);
    return {
      grantsAccess: true,
      isPro: false,
      productKey: null,
      planName: null,
      product: null,
      stripePriceId: sub.stripe_price_id ?? null,
    };
  }

  let product: ProductRow | null = null;
  if (subRow?.product_id) {
    const { data, error: productError } = await admin
      .from("products")
      .select(
        "id, key, name, stripe_product_id, stripe_default_price_id, price_amount, currency, product_type, is_active, image_url, description"
      )
      .eq("id", subRow.product_id)
      .maybeSingle();
    if (productError) {
      console.error(`resolveFirePlan product: ${productError.message}`);
    } else if (data?.key) {
      product = data as ProductRow;
    }
  }

  if (!product) {
    console.error(
      `resolveFirePlan: granting sub ${sub.stripe_subscription_id} has no matching product — not Pro.`
    );
  }

  const productKey = (product?.key as ProductKey | undefined) ?? null;
  const isPro = productKey === FIRE_APP_PRO_PRODUCT_KEY;

  return {
    grantsAccess: true,
    isPro,
    productKey,
    planName: product?.name ?? null,
    product,
    stripePriceId: subRow?.stripe_price_id ?? sub.stripe_price_id ?? null,
  };
}

export async function loadFireAppProPriceId(
  admin: SupabaseClient
): Promise<string | null> {
  const product = await loadProductByKey(admin, FIRE_APP_PRO_PRODUCT_KEY);
  return product?.stripe_default_price_id ?? null;
}
