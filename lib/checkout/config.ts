import { FRONTEND_PRODUCT_KEY } from "@/lib/products/keys";
import { firstOrderPathForOrigin } from "@/lib/upsell/config";

// Charge/identity constants are products.key. Display names live on the
// products row and in MEMBER_CATALOG — never used to look up a charge.
export {
  FRONTEND_PRODUCT_KEY,
  BUMP_PRODUCT_KEY,
  FIRE_APP_PRODUCT_KEY,
  FIRE_APP_PRO_PRODUCT_KEY,
} from "@/lib/products/keys";

export const FIRE_APP_TRIAL_DAYS = 7;
export const FIRE_PRO_MONTHLY_AMOUNT = 1900;

export const POST_PAYMENT_REDIRECT = firstOrderPathForOrigin(FRONTEND_PRODUCT_KEY);

// KIT-023 (J49): the buyer comes back here after paying. The account is
// found or made from the purchase, the buyer is let in, and the page goes
// on to POST_PAYMENT_REDIRECT (app/checkout/return/route.ts).
export const CHECKOUT_RETURN_PATH = "/checkout/return";
