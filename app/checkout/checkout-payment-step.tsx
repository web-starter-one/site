import { kitConfig } from "@/kit.config";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  BUMP_PRODUCT_KEY,
  FIRE_APP_PRODUCT_KEY,
  FRONTEND_PRODUCT_KEY,
} from "@/lib/checkout/config";
import { loadProductByKey } from "@/lib/products/lookup";
import {
  readAdminSplitTestPreviewArm,
  resolveSplitTestArm,
} from "@/lib/split-tests/resolve";
import {
  BUMP_ORDER_DEFAULT_ARM,
  BUMP_ORDER_TEST_KEY,
  type BumpOrderArm,
} from "@/lib/split-tests/types";
import {
  ACTIVE_OFFER_FLOW_KEY,
  getOfferFlow,
  type OfferFlow,
} from "@/lib/offers/flows";
import CheckoutForm from "./checkout-form";
import type { CheckoutProductSummary } from "./checkout-types";

// Server-side data fetch for the order form. Fetches the main product
// and bumps according to the active or chosen offer flow.
// If the flow has no bumps: loads no bump products, resolves no bump-order
// split test, and renders no bump offers.
export default async function CheckoutPaymentStep({
  searchParams = {},
  flow = getOfferFlow(ACTIVE_OFFER_FLOW_KEY),
  previewCode,
  collectEmail = false,
}: {
  searchParams?: Record<string, string | string[] | undefined>;
  flow?: OfferFlow;
  previewCode?: string;
  /** True for a visitor who is not signed in: the form asks for the email. */
  collectEmail?: boolean;
}) {
  const admin = createAdminClient();
  const hasBumps = flow.bumps.length > 0;

  const product = await loadProductByKey(admin, FRONTEND_PRODUCT_KEY);

  if (!product) {
    // Same required-product invariant /api/checkout/session enforces —
    // if this is missing, checkout can't work at all, so fail loudly
    // rather than render a broken page.
    throw new Error(
      `Required product "${FRONTEND_PRODUCT_KEY}" is missing from public.products`
    );
  }

  const productSummary: CheckoutProductSummary = {
    key: FRONTEND_PRODUCT_KEY,
    name: product.name,
    description: product.description ?? null,
    imageUrl: product.image_url ?? null,
    priceAmount: product.price_amount,
    currency: product.currency,
  };

  let bumpSummary: CheckoutProductSummary | null = null;
  let fireAppSummary: CheckoutProductSummary | null = null;
  let bumpOrder: BumpOrderArm = BUMP_ORDER_DEFAULT_ARM;

  if (hasBumps) {
    const [bumpProduct, fireAppProduct] = await Promise.all([
      loadProductByKey(admin, BUMP_PRODUCT_KEY),
      loadProductByKey(admin, FIRE_APP_PRODUCT_KEY),
    ]);

    if (bumpProduct?.is_active) {
      bumpSummary = {
        key: BUMP_PRODUCT_KEY,
        name: bumpProduct.name,
        description: bumpProduct.description ?? null,
        imageUrl: bumpProduct.image_url ?? null,
        priceAmount: bumpProduct.price_amount,
        currency: bumpProduct.currency,
      };
    }

    if (kitConfig.monthlyPlan && fireAppProduct?.is_active) {
      fireAppSummary = {
        key: FIRE_APP_PRODUCT_KEY,
        name: fireAppProduct.name,
        description: fireAppProduct.description ?? null,
        imageUrl: fireAppProduct.image_url ?? null,
        priceAmount: fireAppProduct.price_amount,
        currency: fireAppProduct.currency,
      };
    }

    const [{ armKey }, previewArm] = await Promise.all([
      resolveSplitTestArm(BUMP_ORDER_TEST_KEY, { admin }),
      readAdminSplitTestPreviewArm(BUMP_ORDER_TEST_KEY, searchParams, {
        admin,
      }),
    ]);
    // Admin ?st_bump-order=<arm> overrides render only — never recorded.
    const effectiveArm = previewArm ?? armKey;
    bumpOrder =
      effectiveArm === "shortcut-first"
        ? "shortcut-first"
        : BUMP_ORDER_DEFAULT_ARM;
  }

  return (
    <CheckoutForm
      product={productSummary}
      bump={bumpSummary}
      fireApp={fireAppSummary}
      bumpOrder={bumpOrder}
      hasBumps={hasBumps}
      previewCode={previewCode}
      collectEmail={collectEmail}
    />
  );
}
