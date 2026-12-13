import type { SupabaseClient } from "@supabase/supabase-js";
import type { EventName } from "./events";
import type { UtmParams } from "./cookies";
import { resolveAnalyticsTestContext } from "./test-context";
import { DEFAULT_SALES_PAGE_VERSION_STAMP } from "@/lib/sales-pages/versions";

type RecordEventInput = {
  eventName: EventName;
  visitorId: string;
  pagePath?: string | null;
  customerId?: string | null;
  utm?: UtmParams;
  referrer?: string | null;
  metadata?: Record<string, unknown>;
  stripeMetadata?: Record<string, unknown> | null;
  salesPageVersion?: string | null;
};

// The single insert path into public.events, shared by /api/track
// (browser-initiated events) and the Stripe webhook (server-initiated
// purchase_completed events), so every row has the same shape no matter
// where it came from. Takes an admin client because public.events is
// locked to the service role — nothing else can write to it.
//
// Deliberately swallows its own errors (logs and returns) rather than
// throwing: a tracking write must never be allowed to break the page
// request or the webhook handler that called it.
export async function recordEvent(
  admin: SupabaseClient,
  input: RecordEventInput
) {
  const { isTest } = await resolveAnalyticsTestContext({
    customerId: input.customerId,
    stripeMetadata: input.stripeMetadata ?? null,
  });

  const baseRow = {
    event_name: input.eventName,
    page_path: input.pagePath ?? null,
    visitor_id: input.visitorId,
    customer_id: input.customerId ?? null,
    utm_source: input.utm?.utm_source ?? null,
    utm_medium: input.utm?.utm_medium ?? null,
    utm_campaign: input.utm?.utm_campaign ?? null,
    utm_term: input.utm?.utm_term ?? null,
    utm_content: input.utm?.utm_content ?? null,
    campaign_id: input.utm?.campaign_id ?? null,
    adset_id: input.utm?.adset_id ?? null,
    ad_id: input.utm?.ad_id ?? null,
    referrer: input.referrer ?? null,
    metadata: input.metadata ?? {},
    is_test: isTest,
  };

  const salesPageVersion = input.salesPageVersion ?? DEFAULT_SALES_PAGE_VERSION_STAMP;

  const { error } = await admin.from("events").insert({
    ...baseRow,
    sales_page_version: salesPageVersion,
  });

  if (error) {
    // Fallback if migration 0043 (sales_page_version column) has not yet been applied
    const fallback = await admin.from("events").insert(baseRow);
    if (fallback.error) {
      console.error(
        `Failed to record event "${input.eventName}":`,
        fallback.error.message
      );
    }
  }
}
