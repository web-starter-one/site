import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCurrentUserAdmin } from "@/lib/admin/guard";
import { PRODUCT_CONTENT, type ProductContent } from "@/lib/members/product-content";
import { productIdsForKey } from "@/lib/products/catalog-access";
import { isProductKey } from "@/lib/products/keys";

export type ProductOwnershipOk = {
  ok: true;
  userId: string;
  content: ProductContent;
  productId: string;
  productName: string;
};

export type ProductOwnershipDenied = {
  ok: false;
  status: number;
  error: string;
};

export type ProductOwnershipOptions = {
  admin?: SupabaseClient;
  userId?: string;
  isAdmin?: boolean;
};

/**
 * Single ownership and access check for one-time products: signed-in +
 * succeeded purchase for the product named in PRODUCT_CONTENT[slug], or
 * an admin account (is_admin === true) which has full access to every
 * product exactly like Fire App Pro. Used by /members/[slug], product
 * download APIs, and the members dashboard.
 */
export async function requireProductOwnership(
  slug: string,
  options?: ProductOwnershipOptions
): Promise<ProductOwnershipOk | ProductOwnershipDenied> {
  const content = PRODUCT_CONTENT[slug];
  if (!content) {
    return { ok: false, status: 404, error: "Product not found." };
  }

  let userId = options?.userId;
  if (!userId) {
    const supabase = await createClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      return { ok: false, status: 401, error: "Sign in to access." };
    }
    userId = userData.user.id;
  }

  const admin = options?.admin ?? createAdminClient();
  let accessIds: string[];
  try {
    accessIds = await productIdsForKey(
      admin,
      isProductKey(slug) ? slug : content.productKey
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(message);
    return { ok: false, status: 500, error: "Could not verify product access." };
  }

  // KIT-028: the admin account opens every product, also on a site that
  // has not made its products yet, so the owner can look at the pages.
  const isAdmin = options?.isAdmin ?? (await isCurrentUserAdmin());

  if (accessIds.length === 0 && !isAdmin) {
    return { ok: false, status: 404, error: "Product not found." };
  }

  if (isAdmin) {
    return {
      ok: true,
      userId,
      content,
      productId: accessIds[0] ?? "",
      productName: content.productName,
    };
  }

  const { data: purchase } = await admin
    .from("purchases")
    .select("id")
    .eq("customer_id", userId)
    .eq("status", "succeeded")
    .in("product_id", accessIds)
    .limit(1)
    .maybeSingle();

  if (!purchase) {
    return { ok: false, status: 403, error: "You don't own this product." };
  }

  return {
    ok: true,
    userId,
    content,
    productId: accessIds[0],
    productName: content.productName,
  };
}
