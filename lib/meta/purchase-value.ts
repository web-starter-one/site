import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { FRONTEND_PRODUCT_KEY } from "@/lib/checkout/config";
import { loadProductByKey } from "@/lib/products/lookup";
import { verifyUpsellContext } from "@/lib/upsell/context";

export type MetaPurchasePayload = {
  value: number;
  currency: string;
  checkoutSessionId: string;
  eventID: string;
  /** True when purchases rows were missing/empty and the front-end catalog price was used. */
  usedFrontendFallback: boolean;
};

/**
 * Resolve the completed-order total for a Meta Purchase event.
 * Requires a paid, user-matched checkout session (same gate as upsells).
 * Sums succeeded public.purchases for that session (front-end + bumps +
 * upsells). Falls back to the front-end product's catalog price when no
 * rows are available yet (webhook lag).
 */
export async function resolveMetaPurchase(
  checkoutSessionId: string | null | undefined
): Promise<MetaPurchasePayload | null> {
  if (!checkoutSessionId) return null;

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return null;

  const context = await verifyUpsellContext(
    checkoutSessionId,
    userData.user.id
  );
  if (!context) return null;

  const admin = createAdminClient();
  const { data: rows } = await admin
    .from("purchases")
    .select("amount, currency")
    .eq("stripe_checkout_session_id", context.checkoutSessionId)
    .eq("status", "succeeded");

  const succeeded = rows ?? [];
  let valueMinor = succeeded.reduce(
    (sum, row) => sum + (typeof row.amount === "number" ? row.amount : 0),
    0
  );
  let currency = (succeeded[0]?.currency ?? "usd").toUpperCase();
  let usedFrontendFallback = false;

  if (succeeded.length === 0 || valueMinor <= 0) {
    const product = await loadProductByKey(admin, FRONTEND_PRODUCT_KEY);

    if (!product?.is_active || typeof product.price_amount !== "number") {
      return null;
    }

    valueMinor = product.price_amount;
    currency = (product.currency ?? "usd").toUpperCase();
    usedFrontendFallback = true;
  }

  return {
    value: valueMinor / 100,
    currency,
    checkoutSessionId: context.checkoutSessionId,
    eventID: `purchase_${context.checkoutSessionId}`,
    usedFrontendFallback,
  };
}
