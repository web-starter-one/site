import { kitConfig } from "@/kit.config";
import { customerOwnsFrontendProduct } from "@/lib/checkout/owns-frontend-product";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCurrentUserAdmin } from "@/lib/admin/guard";
import { loadFireProductIds } from "@/lib/products/lookup";
import { redirectToLogin } from "@/lib/auth/redirect";
import { findGrantingFireSubscription } from "@/lib/subscriptions/granting-fire-sub";

export type FireAppMember = {
  userId: string;
};

// The one server-side check every current and future /members/app
// page calls first — the gallery and the per-design page both need it, so
// it's factored out once instead of copy-pasted, same reasoning as
// lib/admin/guard.ts's requireAdmin().
//
// Access:
//   1. Signed-in customer with is_admin === true (same fail-closed read
//      as lib/admin/guard.ts). No subscription or purchase required.
//   2. A fire_subscriptions row that grants access (trialing/active/
//      past_due, or canceled until current_period_end).
//   3. That row's product_id is Fire App or Fire App Pro.
// Fail-open (purchase without a subscription row) is removed.

export async function requireFireAppAccess(): Promise<FireAppMember> {
  const result = await getFireAppApiAccess();
  if (!result.ok) {
    if (result.status === 401) {
      await redirectToLogin();
    }
    redirect("/members");
  }
  return { userId: result.userId };
}

/** Same as requireFireAppAccess but sends non-subscribers to the subscribe sheet. */
export async function requireFireAppAccessOrSubscribe(): Promise<FireAppMember> {
  const result = await getFireAppApiAccess();
  if (!result.ok) {
    if (result.status === 401) {
      await redirectToLogin();
    }
    redirect(kitConfig.monthlyPlan ? "/members?subscribe=1" : "/members");
  }
  return { userId: result.userId };
}

export type FireAppApiAccess =
  | { ok: true; userId: string }
  | { ok: false; status: 401 | 403; error: string };

export async function getFireAppApiAccess(): Promise<FireAppApiAccess> {
  const supabase = await createClient();
  const admin = createAdminClient();

  const { data: userData } = await supabase.auth.getUser();

  if (!userData.user) {
    return { ok: false, status: 401, error: "Not authenticated" };
  }
  const user = userData.user;

  if (await isCurrentUserAdmin()) {
    return { ok: true, userId: user.id };
  }

  if (!kitConfig.monthlyPlan) {
    // KIT-005 (J11): with the monthly plan off, the app comes with the
    // front-end product.
    try {
      if (await customerOwnsFrontendProduct(admin, user.id)) {
        return { ok: true, userId: user.id };
      }
    } catch {
      // A failed read gives no access.
    }
    return { ok: false, status: 403, error: "Not available" };
  }

  const granting = await findGrantingFireSubscription(admin, user.id);
  if (!granting) {
    return { ok: false, status: 403, error: "Not available" };
  }

  const fireIds = await loadFireProductIds(admin);
  if (fireIds.length === 0) {
    return { ok: false, status: 403, error: "Not available" };
  }

  if (!granting.product_id || !fireIds.includes(granting.product_id)) {
    return { ok: false, status: 403, error: "Not available" };
  }

  return { ok: true, userId: user.id };
}
