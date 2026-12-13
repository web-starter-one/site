import { cookies } from "next/headers";
import {
  META_AD_ID_PARAM_NAMES,
  UTM_COOKIE,
  UTM_PARAM_NAMES,
  VISITOR_ID_COOKIE,
  type UtmParams,
} from "./cookies";

export type Attribution = {
  visitorId: string | null;
  utm: UtmParams;
};

// Keys stamped onto Stripe Checkout Session / PaymentIntent metadata
// for the webhook to rebuild purchase_completed attribution. Includes
// Meta ad object IDs so spend can join purchase events; fbclid stays
// out (cookie → checkout_attribution / CAPI only).
const STRIPE_ATTRIBUTION_PARAM_NAMES = [
  ...UTM_PARAM_NAMES,
  ...META_AD_ID_PARAM_NAMES,
] as const;

// Reads the visitor id + UTM/fbclid/Meta-ad-id attribution straight from
// the current request's cookies. Used by Route Handlers that need to
// stamp a Stripe object with tracking context for a webhook to read
// back later — webhooks are server-to-server and never carry the
// browser's cookies, so this is the only point where that context can
// be captured. (fbclid is still omitted from Stripe metadata —
// checkout_attribution / CAPI own that.)
export async function readAttributionFromCookies(): Promise<Attribution> {
  const cookieStore = await cookies();
  const visitorId = cookieStore.get(VISITOR_ID_COOKIE)?.value ?? null;

  let utm: UtmParams = {};
  const raw = cookieStore.get(UTM_COOKIE)?.value;
  if (raw) {
    try {
      utm = JSON.parse(raw);
    } catch {
      utm = {};
    }
  }

  return { visitorId, utm };
}

// Flattens attribution into plain string metadata Stripe will accept
// (metadata values must be strings; empty/missing fields are omitted
// rather than sent as blanks).
export function attributionToStripeMetadata(
  attribution: Attribution
): Record<string, string> {
  const metadata: Record<string, string> = {};
  if (attribution.visitorId) metadata.visitor_id = attribution.visitorId;
  for (const key of STRIPE_ATTRIBUTION_PARAM_NAMES) {
    const value = attribution.utm[key];
    if (value) metadata[key] = value;
  }
  return metadata;
}

// The inverse: pulls visitor id + UTM + Meta ad-id fields back out of a
// Stripe object's metadata (a Checkout Session or PaymentIntent we
// previously stamped via attributionToStripeMetadata) so the webhook
// can attach them to a purchase_completed event.
export function attributionFromStripeMetadata(
  metadata: Record<string, string> | null | undefined
): Attribution {
  const utm: UtmParams = {};
  for (const key of STRIPE_ATTRIBUTION_PARAM_NAMES) {
    const value = metadata?.[key];
    if (value) utm[key] = value;
  }
  return {
    visitorId: metadata?.visitor_id ?? null,
    utm,
  };
}
