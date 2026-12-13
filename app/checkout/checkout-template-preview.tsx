import SiteFooter from "@/components/site-footer";
import { BUMP_PRODUCT_KEY, FRONTEND_PRODUCT_KEY } from "@/lib/checkout/config";
import { MEMBER_CATALOG } from "@/lib/products/member-catalog";
import { loadProductByKey } from "@/lib/products/lookup";
import type { ProductKey } from "@/lib/products/keys";
import { createAdminClient } from "@/lib/supabase/admin";
import CheckoutPreviewForm from "./checkout-preview-form";
import type { CheckoutProductSummary } from "./checkout-types";

/**
 * KIT-022 (J45, J49): the checkout as a template the admin can look at while
 * selling is off, at /checkout?preview=1.
 *
 * One page: the order form. The buyer gives an email and pays, and the
 * account is made from the purchase. There is no step before it.
 *
 * It shows the site's own product when it has one, and the example product
 * otherwise. Nothing is signed in, charged or recorded here: the fields are
 * drawn, not Stripe's, and no checkout session is created.
 */

const EXAMPLE_MAIN: CheckoutProductSummary = {
  key: FRONTEND_PRODUCT_KEY,
  name: MEMBER_CATALOG[FRONTEND_PRODUCT_KEY].title,
  description: "The complete step-by-step guide, with lifetime access.",
  imageUrl: "/template/product-main.svg",
  priceAmount: 3700,
  currency: "usd",
};

const EXAMPLE_BUMP: CheckoutProductSummary = {
  key: BUMP_PRODUCT_KEY,
  name: MEMBER_CATALOG[BUMP_PRODUCT_KEY].title,
  description:
    "Add the fast track and get your first result in half the time. One payment, yours to keep.",
  imageUrl: "/template/product-bump.svg",
  priceAmount: 7700,
  currency: "usd",
};

async function productOrExample(
  key: ProductKey,
  example: CheckoutProductSummary
): Promise<CheckoutProductSummary> {
  try {
    const product = await loadProductByKey(createAdminClient(), key);
    if (!product?.is_active) return example;
    return {
      key,
      name: product.name,
      description: product.description ?? example.description,
      imageUrl: product.image_url ?? example.imageUrl,
      priceAmount: product.price_amount,
      currency: product.currency,
    };
  } catch {
    // A site without its products yet shows the example.
    return example;
  }
}

export default async function CheckoutTemplatePreview() {
  const [product, bump] = await Promise.all([
    productOrExample(FRONTEND_PRODUCT_KEY, EXAMPLE_MAIN),
    productOrExample(BUMP_PRODUCT_KEY, EXAMPLE_BUMP),
  ]);

  return (
    <div
      className="flex min-h-dvh flex-1 flex-col bg-white"
      data-checkout-canvas={true}
    >
      <CheckoutPreviewForm product={product} bump={bump} />
      <SiteFooter className="bg-white" bordered={false} quiet />
    </div>
  );
}
