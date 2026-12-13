import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncStripeCustomerName } from "@/lib/stripe/ensure-customer";
import {
  resolveAnalyticsTestContext,
  stampTestTrafficCookie,
} from "@/lib/tracking/test-context";

export async function finishSessionRedirect(
  origin: string,
  destinationPath: string,
  user: User | null
): Promise<NextResponse> {
  const redirect = NextResponse.redirect(`${origin}${destinationPath}`);
  if (user) {
    void syncStripeCustomerName(createAdminClient(), {
      id: user.id,
      email: user.email,
      user_metadata: user.user_metadata,
    });
    const testCtx = await resolveAnalyticsTestContext({
      customerId: user.id,
    });
    if (testCtx.shouldSetCookie) {
      stampTestTrafficCookie(redirect);
    }
  }
  return redirect;
}
