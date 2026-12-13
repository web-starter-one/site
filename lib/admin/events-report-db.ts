import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchPaged } from "@/lib/supabase/paged-query";
import { includeTestRows } from "./include-test-server";
import { isMetaId } from "./meta-id";
import { SALES_PAGE_PATHS, type UtmFilter } from "./metrics";
import {
  UPSELL_1_ORDER_TOKEN,
  UPSELL_2_ORDER_TOKEN,
} from "@/lib/upsell/config";
import type { EventsChecksData } from "./events-shared";

export const MIGRATION_0036_HINT =
  "admin_events_report_aggregate is missing. Apply supabase/migrations/0036_events_report_aggregation.sql in the Supabase SQL Editor, then retry.";

const PRODUCT_KEY_TOKENS: Record<string, string> = {
  "upsell-1": UPSELL_1_ORDER_TOKEN,
  "upsell-2": UPSELL_2_ORDER_TOKEN,
};

export type EventsReportAggregate = {
  counts: Record<string, number>;
  salesEmbeds: (string | null)[];
  sessions: Record<string, string>;
  customers: Record<string, string>;
};

export type EventsReportRpcArgs = {
  since: Date | null;
  until: Date | null;
  utm: UtmFilter;
  campaignIds: string[] | null;
};

function isMissingRpc(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const message = error.message ?? "";
  return (
    error.code === "PGRST202" ||
    message.includes("Could not find the function") ||
    message.includes("admin_events_report_aggregate") ||
    message.includes("schema cache")
  );
}

function rpcFilterArgs(args: EventsReportRpcArgs) {
  let campaignIds = args.campaignIds;
  if (args.utm.campaign && isMetaId(args.utm.campaign)) {
    if (campaignIds === null) {
      campaignIds = [args.utm.campaign];
    } else {
      campaignIds = campaignIds.includes(args.utm.campaign) ? [args.utm.campaign] : [];
    }
  }

  return {
    p_since: args.since ? args.since.toISOString() : null,
    p_until: args.until ? args.until.toISOString() : null,
    p_utm_source: args.utm.source,
    p_utm_medium: args.utm.medium,
    p_utm_campaign: isMetaId(args.utm.campaign) ? null : args.utm.campaign,
    p_utm_content: args.utm.content,
    p_utm_term: args.utm.term,
    p_campaign_ids: campaignIds,
    p_sales_page: args.utm.salesPage,
    p_include_test: includeTestRows(),
    p_sales_page_paths: [...SALES_PAGE_PATHS],
    p_product_key_tokens: PRODUCT_KEY_TOKENS,
  };
}

function asStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === "string" && item.length > 0) out[key] = item;
  }
  return out;
}

function asCountRecord(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const n = typeof item === "number" ? item : Number(item);
    if (Number.isFinite(n)) out[key] = n;
  }
  return out;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

export async function fetchEventsReportAggregate(
  admin: SupabaseClient,
  args: EventsReportRpcArgs
): Promise<EventsReportAggregate> {
  const { data, error } = await admin.rpc("admin_events_report_aggregate", rpcFilterArgs(args));
  if (error) {
    if (isMissingRpc(error)) throw new Error(MIGRATION_0036_HINT);
    throw new Error(`Admin events aggregate failed: ${error.message}`);
  }

  const row = (data ?? {}) as Record<string, unknown>;
  const named = asStringArray(row.sales_embeds);
  named.sort((a, b) => a.localeCompare(b));
  const salesEmbeds: (string | null)[] = [...named];
  if (row.sales_embeds_include_null === true) salesEmbeds.push(null);

  return {
    counts: asCountRecord(row.counts),
    salesEmbeds,
    sessions: asStringRecord(row.sessions),
    customers: asStringRecord(row.customers),
  };
}

export async function fetchEventsReportFacets(
  admin: SupabaseClient
): Promise<{
  sources: string[];
  campaigns: string[];
  adsets: string[];
  ads: string[];
  salesPages: string[];
}> {
  const { data, error } = await admin.rpc("admin_events_report_facets", {
    p_include_test: includeTestRows(),
  });
  if (error) {
    if (isMissingRpc(error)) throw new Error(MIGRATION_0036_HINT);
    throw new Error(`Admin events facets failed: ${error.message}`);
  }
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    sources: asStringArray(row.sources),
    campaigns: asStringArray(row.campaigns),
    adsets: asStringArray(row.adsets),
    ads: asStringArray(row.ads),
    salesPages: asStringArray(row.sales_pages),
  };
}

export async function fetchEventsReportBuyerActions(
  admin: SupabaseClient,
  args: EventsReportRpcArgs,
  visitorIds: string[]
): Promise<Record<string, string[]>> {
  if (visitorIds.length === 0) return {};

  const out: Record<string, string[]> = {};
  const chunkSize = 500;
  for (let i = 0; i < visitorIds.length; i += chunkSize) {
    const chunk = visitorIds.slice(i, i + chunkSize);
    const { data, error } = await admin.rpc("admin_events_report_buyer_actions", {
      ...rpcFilterArgs(args),
      p_visitor_ids: chunk,
    });
    if (error) {
      if (isMissingRpc(error)) throw new Error(MIGRATION_0036_HINT);
      throw new Error(`Admin events buyer actions failed: ${error.message}`);
    }
    const row = (data ?? {}) as Record<string, unknown>;
    for (const [actionId, visitors] of Object.entries(row)) {
      const ids = asStringArray(visitors);
      if (ids.length === 0) continue;
      const existing = out[actionId] ?? [];
      existing.push(...ids);
      out[actionId] = existing;
    }
  }
  return out;
}

export async function fetchEventsCustomerMap(
  admin: SupabaseClient,
  customerIds: string[]
): Promise<Record<string, string>> {
  if (customerIds.length === 0) return {};
  const uuids = customerIds.filter((id) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  );
  if (uuids.length === 0) return {};

  const { data, error } = await admin.rpc("admin_events_map_customers", {
    p_customer_ids: uuids,
    p_include_test: includeTestRows(),
  });
  if (error) {
    if (isMissingRpc(error)) throw new Error(MIGRATION_0036_HINT);
    throw new Error(`Admin events customer map failed: ${error.message}`);
  }
  return asStringRecord(data);
}

const META_UNCONFIRMED_AFTER_MS = 20 * 60 * 1000;

export const EMPTY_EVENTS_CHECKS: EventsChecksData = {
  metaConfirmed: 0,
  metaTotal: 0,
  metaUnconfirmedCheckoutAt: [],
  pixelFired: 0,
  pixelVisited: 0,
  pixelMeasuredSince: null,
  pageErrorCount: 0,
  pageErrorIgnored: 0,
  pageErrors: [],
};

async function fetchPixelOfVisited(
  admin: SupabaseClient,
  args: EventsReportRpcArgs
): Promise<{ pixelFired: number; pixelVisited: number; pixelMeasuredSince: string | null }> {
  const { data, error } = await admin.rpc("admin_events_pixel_of_visited", {
    p_since: args.since ? args.since.toISOString() : null,
    p_until: args.until ? args.until.toISOString() : null,
    p_utm_source: args.utm.source,
    p_utm_medium: args.utm.medium,
    p_utm_campaign: args.utm.campaign,
    p_utm_content: args.utm.content,
    p_utm_term: args.utm.term,
    p_campaign_ids: args.campaignIds,
    p_sales_page: args.utm.salesPage,
    p_include_test: includeTestRows(),
    p_sales_page_paths: [...SALES_PAGE_PATHS],
  });
  if (error) {
    if (isMissingRpc(error) || (error.message ?? "").includes("admin_events_pixel_of_visited")) {
      throw new Error(
        "admin_events_pixel_of_visited is missing. Apply supabase/migrations/0037_events_page_checks.sql and 0038_events_pixel_since_tracking.sql in the Supabase SQL Editor, then retry."
      );
    }
    throw new Error(`Admin events pixel check failed: ${error.message}`);
  }
  const row = (data ?? {}) as Record<string, unknown>;
  const visited = Number(row.visited) || 0;
  const pixelFired = Number(row.pixel_fired) || 0;
  const sinceRaw = row.measured_since;
  const pixelMeasuredSince =
    typeof sinceRaw === "string" && sinceRaw.length > 0 ? sinceRaw : null;
  return { pixelVisited: visited, pixelFired, pixelMeasuredSince };
}

async function fetchMetaPurchaseCheck(
  admin: SupabaseClient,
  since: Date | null,
  until: Date | null
): Promise<Pick<EventsChecksData, "metaConfirmed" | "metaTotal" | "metaUnconfirmedCheckoutAt">> {
  let query = admin
    .from("purchases")
    .select("customer_id, stripe_checkout_session_id, created_at")
    .eq("status", "succeeded")
    .eq("is_test", false);
  if (since) query = query.gte("created_at", since.toISOString());
  if (until) query = query.lt("created_at", until.toISOString());

  const { data, error } = await fetchPaged<{
    customer_id: string | null;
    stripe_checkout_session_id: string | null;
    created_at: string;
  }>(query, { pageSize: 1000, maxRows: 100000 });
  if (error) {
    console.error("Admin events: failed to load purchase checks:", error.message);
    return { metaConfirmed: 0, metaTotal: 0, metaUnconfirmedCheckoutAt: [] };
  }

  const byBuyer = new Map<string, { sessions: Set<string>; checkouts: { sessionId: string | null; at: string }[] }>();
  for (const row of data ?? []) {
    const buyerId = row.customer_id;
    if (!buyerId) continue;
    const entry = byBuyer.get(buyerId) ?? { sessions: new Set(), checkouts: [] };
    if (row.stripe_checkout_session_id) entry.sessions.add(row.stripe_checkout_session_id);
    entry.checkouts.push({
      sessionId: row.stripe_checkout_session_id,
      at: row.created_at,
    });
    byBuyer.set(buyerId, entry);
  }

  const sessionIds = [...new Set(
    [...byBuyer.values()].flatMap((b) => [...b.sessions])
  )];
  const sentAt = new Map<string, string | null>();
  for (let i = 0; i < sessionIds.length; i += 200) {
    const chunk = sessionIds.slice(i, i + 200);
    const attrQuery = admin
      .from("checkout_attribution")
      .select("stripe_checkout_session_id, capi_purchase_sent_at")
      .in("stripe_checkout_session_id", chunk);
    const { data: attrs, error: attrError } = await fetchPaged<{
      stripe_checkout_session_id: string;
      capi_purchase_sent_at: string | null;
    }>(attrQuery, { pageSize: 1000 });
    if (attrError) {
      console.error("Admin events: failed to load CAPI purchase stamps:", attrError.message);
      continue;
    }
    for (const attr of attrs ?? []) {
      sentAt.set(attr.stripe_checkout_session_id, attr.capi_purchase_sent_at);
    }
  }

  const cutoff = Date.now() - META_UNCONFIRMED_AFTER_MS;
  let confirmed = 0;
  const staleTimes: string[] = [];
  for (const buyer of byBuyer.values()) {
    const sessions = [...buyer.sessions];
    const allConfirmed =
      sessions.length > 0 &&
      sessions.every((sid) => Boolean(sentAt.get(sid)));
    if (allConfirmed) {
      confirmed += 1;
      continue;
    }
    for (const checkout of buyer.checkouts) {
      const sent = checkout.sessionId ? sentAt.get(checkout.sessionId) : null;
      if (sent) continue;
      const t = Date.parse(checkout.at);
      if (Number.isFinite(t) && t < cutoff) staleTimes.push(checkout.at);
    }
  }
  staleTimes.sort();

  return {
    metaConfirmed: confirmed,
    metaTotal: byBuyer.size,
    metaUnconfirmedCheckoutAt: staleTimes,
  };
}

const CRAWLER_ERROR_PATTERNS = [
  "Object Not Found Matching Id",
  "Java exception was raised during method invocation",
] as const;

function isCrawlerErrorMessage(message: string): boolean {
  return CRAWLER_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
}

async function fetchPageErrorCheck(
  admin: SupabaseClient
): Promise<Pick<EventsChecksData, "pageErrorCount" | "pageErrorIgnored" | "pageErrors">> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  let listQuery = admin
    .from("events")
    .select("metadata, page_path, created_at")
    .eq("event_name", "page_error")
    .gte("created_at", since)
    .order("created_at", { ascending: false });
  if (!includeTestRows()) listQuery = listQuery.eq("is_test", false);

  const { data, error } = await fetchPaged<{
    metadata: Record<string, unknown> | null;
    page_path: string | null;
    created_at: string;
  }>(listQuery, { pageSize: 1000, maxRows: 10000 });
  if (error) {
    console.error("Admin events: failed to load page_error checks:", error.message);
    return { pageErrorCount: 0, pageErrorIgnored: 0, pageErrors: [] };
  }

  const rows = (data ?? []).map((row) => {
    const meta = row.metadata;
    const message =
      typeof meta?.message === "string" && meta.message.trim()
        ? meta.message.trim()
        : "Unknown error";
    const page =
      (typeof meta?.path === "string" && meta.path) ||
      (typeof row.page_path === "string" && row.page_path) ||
      "";
    return {
      message,
      page,
      at: typeof row.created_at === "string" ? row.created_at : "",
      crawler: isCrawlerErrorMessage(message),
    };
  });

  const ignored = rows.filter((row) => row.crawler);
  const real = rows.filter((row) => !row.crawler);
  return {
    pageErrorCount: real.length,
    pageErrorIgnored: ignored.length,
    pageErrors: real.slice(0, 5).map(({ message, page, at }) => ({ message, page, at })),
  };
}

export async function fetchEventsChecks(
  admin: SupabaseClient,
  args: EventsReportRpcArgs
): Promise<EventsChecksData> {
  const [pixel, meta, errors] = await Promise.all([
    fetchPixelOfVisited(admin, args),
    fetchMetaPurchaseCheck(admin, args.since, args.until),
    fetchPageErrorCheck(admin),
  ]);
  return {
    ...meta,
    ...pixel,
    ...errors,
  };
}
