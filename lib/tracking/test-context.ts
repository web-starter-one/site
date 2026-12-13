import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/** First-party cookie so logged-out hits on the same browser stay excluded. */
export const TEST_TRAFFIC_COOKIE = "kit_test_traffic";

export const TEST_METADATA_KEY = "kit_test";

const TEST_TRAFFIC_MAX_AGE = 60 * 60 * 24 * 365 * 2;

export function stripeMetadataIsTest(
  metadata: Record<string, unknown> | null | undefined
): boolean {
  if (!metadata) return false;
  return metadata[TEST_METADATA_KEY] === "true";
}

export function testStripeMetadata(
  isTest: boolean
): Record<string, string> {
  return isTest ? { [TEST_METADATA_KEY]: "true" } : {};
}

function testCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TEST_TRAFFIC_MAX_AGE,
  };
}

export function stampTestTrafficCookie(response: NextResponse): void {
  response.cookies.set(TEST_TRAFFIC_COOKIE, "1", testCookieOptions());
}

export async function customerHasTestAnalyticsFlags(
  customerId: string
): Promise<boolean> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("customers")
      .select("is_admin, is_test")
      .eq("id", customerId)
      .maybeSingle();
    return (
      !error && (data?.is_admin === true || data?.is_test === true)
    );
  } catch {
    return false;
  }
}

export async function customerIsTestMember(
  customerId: string
): Promise<boolean> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("customers")
      .select("is_test")
      .eq("id", customerId)
      .maybeSingle();
    return !error && data?.is_test === true;
  } catch {
    return false;
  }
}

export type AnalyticsTestResolution = {
  isTest: boolean;
  /** Plant/refresh the first-party cookie because this session is admin or is_test. */
  shouldSetCookie: boolean;
};

/**
 * Whether this request should be stored as test analytics.
 * True when the signed-in customer is is_admin or is_test, the first-party
 * test cookie is set, or Stripe metadata kit_test=true (webhooks).
 */
export async function resolveAnalyticsTestContext(opts?: {
  customerId?: string | null;
  stripeMetadata?: Record<string, unknown> | null;
}): Promise<AnalyticsTestResolution> {
  if (stripeMetadataIsTest(opts?.stripeMetadata ?? null)) {
    return { isTest: true, shouldSetCookie: false };
  }

  let cookieOn = false;
  try {
    const jar = await cookies();
    cookieOn = jar.get(TEST_TRAFFIC_COOKIE)?.value === "1";
  } catch {
    cookieOn = false;
  }

  let sessionFlags = false;
  const customerId = opts?.customerId ?? null;
  if (customerId) {
    sessionFlags = await customerHasTestAnalyticsFlags(customerId);
  } else {
    try {
      const supabase = await createClient();
      const { data: userData } = await supabase.auth.getUser();
      if (userData.user) {
        sessionFlags = await customerHasTestAnalyticsFlags(userData.user.id);
      }
    } catch {
      sessionFlags = false;
    }
  }

  return {
    isTest: sessionFlags || cookieOn,
    shouldSetCookie: sessionFlags,
  };
}

export async function isAnalyticsTestContext(opts?: {
  customerId?: string | null;
  stripeMetadata?: Record<string, unknown> | null;
}): Promise<boolean> {
  const { isTest } = await resolveAnalyticsTestContext(opts);
  return isTest;
}
