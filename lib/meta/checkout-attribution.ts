import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readAttributionFromCookies } from "@/lib/tracking/attribution";
import { snapshotEnabledSplitTestArms } from "@/lib/split-tests/resolve";
import { isAnalyticsTestContext } from "@/lib/tracking/test-context";
import { SALES_PAGE_VERSION_COOKIE } from "@/lib/tracking/cookies";
import { DEFAULT_SALES_PAGE_VERSION_STAMP } from "@/lib/sales-pages/versions";

const META_FBP_COOKIE = "_fbp";
const META_FBC_COOKIE = "_fbc";

export type CheckoutAttributionSnapshot = {
  fbp: string | null;
  fbc: string | null;
  fbclid: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  campaign_id: string | null;
  adset_id: string | null;
  ad_id: string | null;
  /** { test_key: arm_key } for every enabled split test at session create. */
  split_test_arms: Record<string, string> | null;
  sales_page_version: string | null;
};

/**
 * Meta's _fbc format is fb.{subdomainIndex}.{creationTime}.{fbclid}.
 * Fallback only — prefer the first-party kit_utm fbclid when present.
 * Returned verbatim (no trim/encode); null if _fbc is unusable.
 */
export function fbclidFromFbc(fbc: string | null | undefined): string | null {
  if (!fbc) return null;
  const parts = fbc.split(".");
  if (parts.length < 4) return null;
  const fbclid = parts.slice(3).join(".");
  return fbclid.length > 0 ? fbclid : null;
}

/** Read Meta cookies + first-party UTMs/fbclid/ad IDs. Missing → null. */
export async function readCheckoutAttributionSnapshot(): Promise<CheckoutAttributionSnapshot> {
  const cookieStore = await cookies();
  const fbp = cookieStore.get(META_FBP_COOKIE)?.value?.trim() || null;
  const fbc = cookieStore.get(META_FBC_COOKIE)?.value?.trim() || null;
  const { utm } = await readAttributionFromCookies();

  // Prefer first-party persisted fbclid (verbatim); else parse _fbc.
  const firstPartyFbclid =
    typeof utm.fbclid === "string" ? utm.fbclid : null;

  const splitArms = await snapshotEnabledSplitTestArms();
  const sales_page_version =
    cookieStore.get(SALES_PAGE_VERSION_COOKIE)?.value?.trim() ||
    DEFAULT_SALES_PAGE_VERSION_STAMP;

  return {
    fbp,
    fbc,
    fbclid: firstPartyFbclid !== null ? firstPartyFbclid : fbclidFromFbc(fbc),
    utm_source: utm.utm_source ?? null,
    utm_medium: utm.utm_medium ?? null,
    utm_campaign: utm.utm_campaign ?? null,
    utm_term: utm.utm_term ?? null,
    utm_content: utm.utm_content ?? null,
    campaign_id: typeof utm.campaign_id === "string" ? utm.campaign_id : null,
    adset_id: typeof utm.adset_id === "string" ? utm.adset_id : null,
    ad_id: typeof utm.ad_id === "string" ? utm.ad_id : null,
    split_test_arms:
      Object.keys(splitArms).length > 0 ? splitArms : null,
    sales_page_version,
  };
}

/**
 * Persist attribution for a just-created Checkout Session.
 * Never throws — checkout must not fail when attribution is missing
 * or the insert errors (e.g. migration not applied yet).
 */
export async function persistCheckoutAttribution(
  admin: SupabaseClient,
  input: {
    customerId: string;
    stripeCheckoutSessionId: string;
    clientIpAddress?: string | null;
    clientUserAgent?: string | null;
    offerFlow?: string | null;
    salesPageVersion?: string | null;
  }
): Promise<void> {
  try {
    const snapshot = await readCheckoutAttributionSnapshot();
    const isTest = await isAnalyticsTestContext({
      customerId: input.customerId,
    });
    const spv = input.salesPageVersion ?? snapshot.sales_page_version ?? DEFAULT_SALES_PAGE_VERSION_STAMP;
    const { sales_page_version: _snapSpv, ...otherSnapshot } = snapshot;
    const baseWithFlowAndSpv = {
      customer_id: input.customerId,
      stripe_checkout_session_id: input.stripeCheckoutSessionId,
      is_test: isTest,
      offer_flow: input.offerFlow ?? null,
      ...otherSnapshot,
      sales_page_version: spv,
    };
    const { error } = await admin.from("checkout_attribution").upsert(
      {
        ...baseWithFlowAndSpv,
        client_ip: input.clientIpAddress?.trim() || null,
        client_user_agent: input.clientUserAgent?.trim() || null,
      },
      { onConflict: "stripe_checkout_session_id", ignoreDuplicates: true }
    );

    if (error) {
      // First retry: try with offer_flow and sales_page_version but without client IP/UA
      const { error: retryError } = await admin
        .from("checkout_attribution")
        .upsert(baseWithFlowAndSpv, {
          onConflict: "stripe_checkout_session_id",
          ignoreDuplicates: true,
        });
      if (retryError) {
        // Fallback: try without sales_page_version in case migration 0043 has not yet been applied
        const baseWithoutSpv = {
          customer_id: input.customerId,
          stripe_checkout_session_id: input.stripeCheckoutSessionId,
          is_test: isTest,
          offer_flow: input.offerFlow ?? null,
          ...snapshot,
        };
        const { error: fallbackError } = await admin
          .from("checkout_attribution")
          .upsert(baseWithoutSpv, {
            onConflict: "stripe_checkout_session_id",
            ignoreDuplicates: true,
          });
        if (fallbackError) {
          console.error(
            "checkout_attribution: failed to persist (checkout continues):",
            fallbackError.message
          );
        } else {
          console.error(
            "checkout_attribution: persisted without sales_page_version (apply migration 0043):",
            retryError.message
          );
        }
      } else {
        console.error(
          "checkout_attribution: persisted without client IP/UA (apply migration 0032):",
          error.message
        );
      }
    }
  } catch (err) {
    console.error(
      "checkout_attribution: unexpected error (checkout continues):",
      err
    );
  }
}
