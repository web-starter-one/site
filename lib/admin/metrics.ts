import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe/server";
import {
  BUMP_PRODUCT_KEY,
  FIRE_APP_PRODUCT_KEY,
  FIRE_APP_PRO_PRODUCT_KEY,
  FRONTEND_PRODUCT_KEY,
} from "@/lib/checkout/config";
import {
  UPSELL_1_KEY,
  UPSELL_2_KEY,
  PRODUCT_NAME_ALIASES,
  type ProductKey,
} from "@/lib/products/keys";
import { UPSELL_SEQUENCE } from "@/lib/upsell/config";
import { OFFER_FLOWS, type OfferFlowKey } from "@/lib/offers/flows";
import { MEMBER_CATALOG } from "@/lib/products/member-catalog";
import type { ProductPriceRow } from "@/lib/products/lookup";
import {
  eventMrrDelta,
  listSubscriptionEventsInPeriod,
  subscriptionLedgerCoversPeriod,
} from "@/lib/subscriptions/subscription-events";
import { includeTestRows, reportingFrom } from "./include-test-server";
import { fetchPaged } from "@/lib/supabase/paged-query";
import { stripeMetadataIsTest } from "@/lib/tracking/test-context";
import {
  AD_SPEND_UNLOCK_LABEL,
  getWeeklyAdSpend,
  listAdAccountFacets,
  mapCampaignIdsToAccounts,
  resolveCampaignIdsForAccount,
} from "./ad-cost";
import { isMetaId } from "./meta-id";
import { fetchMetaFacets, type MetaFacetOption } from "./meta-facets";
import {
  DEFAULT_SALES_PAGE_VERSION_STAMP,
  listAllSalesPageVersionOptions,
} from "@/lib/sales-pages/versions";
import {
  periodBounds,
  previousPeriodWindow,
  reportingWeekBuckets,
  type PeriodKey,
  type PeriodSelection,
} from "./period";
import { getAttributedRevenueRows, type AttributedRevenueRow } from "./revenue-query";

export { AD_SPEND_UNLOCK_LABEL };

// Everything the /admin dashboard reads to build its metrics. Kept out of
// the page component so the page stays about layout, not queries.
//
// Reads only ever happen through the service-role admin client, and only
// ever after requireAdmin() has already passed (see app/admin/page.tsx) —
// this module has no auth check of its own, by design; it assumes the
// caller already gated access.
//
// Server-only in practice, because it imports lib/stripe/server.ts. The
// period type/constants used by the Client Component filters live in the
// separate lib/admin/period.ts instead, precisely so that component never
// has a reason to import this file. Re-exported here too for callers (like
// app/admin/page.tsx) that want everything from one place.
export {
  PERIOD_OPTIONS,
  normalizePeriod,
  parsePeriodSelection,
  periodStart,
  periodUntil,
  periodBounds,
  periodLabel,
  previousPeriodWindow,
  type PeriodKey,
  type PeriodSelection,
  type PeriodWindow,
} from "./period";

export type UtmFilter = {
  source: string | null; // utm_source — Traffic source; NONE_SOURCE_LABEL = null
  medium: string | null;
  campaign: string | null; // utm_campaign — Campaign
  content: string | null; // utm_content — Ad set
  term: string | null; // utm_term — Ad
  adAccount: string | null; // Meta ad_account_id
  salesPage: string | null; // first page_view landing path
};

/** Facet/filter value for a null utm_source. */
export const NONE_SOURCE_LABEL = "Direct / untagged";

export const EMPTY_UTM_FILTER: UtmFilter = {
  source: null,
  medium: null,
  campaign: null,
  content: null,
  term: null,
  adAccount: null,
  salesPage: null,
};

export function isUtmFilterActive(utm: UtmFilter): boolean {
  return Boolean(
    utm.source ||
      utm.medium ||
      utm.campaign ||
      utm.term ||
      utm.content ||
      utm.adAccount ||
      utm.salesPage
  );
}

export function columnMatchesUtmSource(
  columnValue: string | null | undefined,
  filter: string | null
): boolean {
  if (!filter) return true;
  if (filter === NONE_SOURCE_LABEL) return columnValue == null || columnValue === "";
  return columnValue === filter;
}

/** Apply UTM equality filters to an events (or attribution) query builder. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyUtmEq(query: any, utm: UtmFilter) {
  if (utm.source === NONE_SOURCE_LABEL) {
    query = query.is("utm_source", null);
  } else if (utm.source) {
    query = query.eq("utm_source", utm.source);
  }
  if (utm.medium) query = query.eq("utm_medium", utm.medium);
  if (utm.campaign) {
    if (isMetaId(utm.campaign)) {
      query = query.eq("campaign_id", utm.campaign);
    } else {
      query = query.eq("utm_campaign", utm.campaign);
    }
  }
  if (utm.term) {
    if (isMetaId(utm.term)) {
      query = query.eq("ad_id", utm.term);
    } else {
      query = query.eq("utm_term", utm.term);
    }
  }
  if (utm.content) {
    if (isMetaId(utm.content)) {
      query = query.eq("adset_id", utm.content);
    } else {
      query = query.eq("utm_content", utm.content);
    }
  }
  if (utm.salesPage) {
    if (utm.salesPage === "main-product:v1") {
      query = query.or(`sales_page_version.eq.${utm.salesPage},sales_page_version.is.null`);
    } else {
      query = query.eq("sales_page_version", utm.salesPage);
    }
  }
  return query;
}

// The sales page visitors land on before ever reaching checkout — the
// first stage of the funnel below.
export const SALES_PAGE_PATH = "/";

/** Paths that count as a sales-page view (current home + pre-move legacy URL). */
export const SALES_PAGE_PATHS: readonly string[] = ["/", "/milk-foaming-secret"];

// bump_viewed / bump_added / bump_removed were only added to the codebase
// on this date — anything before it simply wasn't recorded, not zero.
export const BUMP_TRACKING_SINCE_LABEL = "8 Jul 2026";

// ----------------------------------------------------------------------------
// Products
// ----------------------------------------------------------------------------

export type ProductRow = {
  id: string;
  key: string | null;
  name: string;
  product_type: "one_time" | "subscription";
  price_amount: number;
  currency: string;
  stripe_default_price_id: string;
  image_url?: string | null;
};

export async function listProducts(admin: SupabaseClient): Promise<ProductRow[]> {
  const { data, error } = await admin
    .from("products")
    .select("id, key, name, product_type, price_amount, currency, stripe_default_price_id, image_url")
    .eq("is_active", true);

  if (error) {
    console.error("Admin dashboard: failed to load products:", error.message);
    return [];
  }
  return (data ?? []) as ProductRow[];
}

function productByKey(
  products: ProductRow[],
  key: ProductKey
): ProductRow | undefined {
  return products.find((p) => p.key === key);
}

function aliasesForProductKey(key: ProductKey): string[] {
  return Object.entries(PRODUCT_NAME_ALIASES)
    .filter(([, mapped]) => mapped === key)
    .map(([name]) => name);
}

function productMetadataOrFilter(key: ProductKey): string {
  const parts = [`metadata->>product_key.eq.${key}`];
  for (const name of aliasesForProductKey(key)) {
    parts.push(`metadata->>product_name.eq."${name.replace(/"/g, '\\"')}"`);
  }
  return parts.join(",");
}

// ----------------------------------------------------------------------------
// Dashboard facets — V16 filter dropdown options
// ----------------------------------------------------------------------------

export type { MetaFacetOption };

export type SalesPageFacetOption = {
  value: string;
  label: string;
};

export type DashboardFacets = {
  adAccounts: { accountId: string; displayName: string }[]; // empty until spend exists
  sources: string[]; // distinct utm_source + Direct / untagged
  campaigns: MetaFacetOption[];
  adsets: MetaFacetOption[];
  ads: MetaFacetOption[];
  salesPages: SalesPageFacetOption[]; // sales page versions from config + database
};

/** @deprecated Use DashboardFacets — kept as an alias for transitional imports. */
export type UtmFacets = DashboardFacets;

function uniqueSorted(values: (string | null | undefined)[]): string[] {
  return [...new Set(values.filter((v): v is string => Boolean(v)))].sort();
}

/** Distinct sales page versions from config plus any unconfigured stamps in data. No row caps. */
export async function listSalesPageVersionFacets(
  admin: SupabaseClient
): Promise<SalesPageFacetOption[]> {
  const options = listAllSalesPageVersionOptions();
  const known = new Set(options.map((o) => o.value));

  try {
    const [eventsRes, attrRes] = await Promise.all([
      reportingFrom(admin, "events")
        .select("sales_page_version")
        .not("sales_page_version", "is", null),
      reportingFrom(admin, "checkout_attribution")
        .select("sales_page_version")
        .not("sales_page_version", "is", null),
    ]);

    const extraStamps = new Set<string>();
    for (const row of (eventsRes.data ?? []) as { sales_page_version?: string | null }[]) {
      if (row.sales_page_version && !known.has(row.sales_page_version)) {
        extraStamps.add(row.sales_page_version);
      }
    }
    for (const row of (attrRes.data ?? []) as { sales_page_version?: string | null }[]) {
      if (row.sales_page_version && !known.has(row.sales_page_version)) {
        extraStamps.add(row.sales_page_version);
      }
    }

    for (const stamp of [...extraStamps].sort()) {
      options.push({ value: stamp, label: stamp });
    }
  } catch (err) {
    console.error("Admin dashboard: failed to load sales-page version facets:", err);
  }

  return options;
}

const SOURCE_FACET_MAX_ROWS = 10_000_000;

async function uniqueUtmSourcesFrom(
  admin: SupabaseClient,
  table: "events" | "checkout_attribution"
): Promise<Set<string>> {
  const { data, error } = await fetchPaged(
    reportingFrom(admin, table).select("utm_source"),
    { pageSize: 1000, maxRows: SOURCE_FACET_MAX_ROWS }
  );
  if (error) {
    console.error(`Admin dashboard: failed to load utm_source from ${table}:`, error.message);
    return new Set();
  }
  const values = new Set<string>();
  for (const row of data ?? []) {
    const source = (row as { utm_source?: string | null }).utm_source;
    if (source) values.add(source);
  }
  return values;
}

/** Distinct utm_source on events and checkout_attribution, plus Direct / untagged. No row cap. */
export async function listTrafficSourceFacets(admin: SupabaseClient): Promise<string[]> {
  const [fromEvents, fromAttribution] = await Promise.all([
    uniqueUtmSourcesFrom(admin, "events"),
    uniqueUtmSourcesFrom(admin, "checkout_attribution"),
  ]);
  const named = uniqueSorted([...fromEvents, ...fromAttribution]);
  return [NONE_SOURCE_LABEL, ...named.filter((value) => value !== NONE_SOURCE_LABEL)];
}

export type DashboardFacetsOptions = {
  period?: PeriodKey | PeriodSelection;
  utm?: UtmFilter;
};

export async function listDashboardFacets(
  admin: SupabaseClient,
  opts?: DashboardFacetsOptions
): Promise<DashboardFacets> {
  const [adAccounts, sources, metaFacets, salesPages] = await Promise.all([
    listAdAccountFacets(admin),
    listTrafficSourceFacets(admin),
    fetchMetaFacets(admin, opts),
    listSalesPageVersionFacets(admin),
  ]);

  return {
    adAccounts,
    sources,
    campaigns: metaFacets.campaigns,
    adsets: metaFacets.adsets,
    ads: metaFacets.ads,
    salesPages,
  };
}

/** @deprecated Prefer listDashboardFacets. */
export async function listUtmFacets(
  admin: SupabaseClient,
  opts?: DashboardFacetsOptions
): Promise<DashboardFacets> {
  return listDashboardFacets(admin, opts);
}

export { resolveCampaignIdsForAccount };

// ----------------------------------------------------------------------------
// Shared event helpers — every funnel/bump number is one of these two
// shapes: "how many distinct visitors" or "how many times did this fire".
// ----------------------------------------------------------------------------

type EventQueryOptions = {
  since: Date | null;
  utm: UtmFilter;
  pagePath?: string;
  /** Match any of these paths (sales-page concept spanning current + legacy). */
  pagePaths?: readonly string[];
  metadataProductKey?: ProductKey;
  // Bounded upper edge, used only when scoping a query to a closed PREVIOUS
  // window (e.g. the 30 days before the current 30-day period) rather than
  // "since X, up to now" — every other caller omits this, which all want
  // the open-ended "up to now" behavior.
  until?: Date;
  // Resolved once per request in getLiveDashboardData and passed down to
  // avoid N+1 map/landing lookups. null = filter not active; [] = active
  // but matches nothing (return empty).
  campaignIdsForAccount?: string[] | null;
};

const IN_CHUNK = 200;

type ResolvedEventScope = {
  campaignIds: string[] | null;
};

async function resolveEventScope(
  admin: SupabaseClient,
  opts: EventQueryOptions
): Promise<ResolvedEventScope | "empty"> {
  const campaignIds =
    opts.campaignIdsForAccount !== undefined
      ? opts.campaignIdsForAccount
      : await resolveCampaignIdsForAccount(admin, opts.utm.adAccount);
  if (campaignIds !== null && campaignIds.length === 0) return "empty";

  return { campaignIds };
}

/** Apply utm_* + optional campaign_id scope. Chunks large `.in` lists. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyScopeToQuery(query: any, utm: UtmFilter, scope: ResolvedEventScope, chunkIndex: {
  campaign?: number;
}) {
  query = applyUtmEq(query, utm);
  if (scope.campaignIds !== null) {
    const start = (chunkIndex.campaign ?? 0) * IN_CHUNK;
    const chunk = scope.campaignIds.slice(start, start + IN_CHUNK);
    query = query.in("campaign_id", chunk);
  }
  return query;
}

function scopeChunkCounts(scope: ResolvedEventScope): { campaignChunks: number } {
  return {
    campaignChunks:
      scope.campaignIds === null ? 1 : Math.max(1, Math.ceil(scope.campaignIds.length / IN_CHUNK)),
  };
}

function applyPagePathFilter(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  query: any,
  opts: Pick<EventQueryOptions, "pagePath" | "pagePaths">,
) {
  if (opts.pagePaths && opts.pagePaths.length > 0) {
    return query.in("page_path", [...opts.pagePaths]);
  }
  if (opts.pagePath) {
    return query.eq("page_path", opts.pagePath);
  }
  return query;
}

async function fetchEventVisitorIds(
  admin: SupabaseClient,
  eventName: string,
  opts: EventQueryOptions
): Promise<string[]> {
  const scope = await resolveEventScope(admin, opts);
  if (scope === "empty") return [];

  const { campaignChunks } = scopeChunkCounts(scope);
  const visitorIds: string[] = [];

  for (let c = 0; c < campaignChunks; c++) {
    let query = reportingFrom(admin, "events").select("visitor_id").eq("event_name", eventName);
    query = applyPagePathFilter(query, opts);
    if (opts.metadataProductKey) {
      query = query.or(productMetadataOrFilter(opts.metadataProductKey));
    }
    if (opts.since) query = query.gte("created_at", opts.since.toISOString());
    if (opts.until) query = query.lt("created_at", opts.until.toISOString());
    query = applyScopeToQuery(query, opts.utm, scope, { campaign: c });

    const { data, error } = await fetchPaged(query, { pageSize: 1000, maxRows: 20000 });
    if (error) {
      console.error(`Admin dashboard: failed to load "${eventName}" events:`, error.message);
      continue;
    }
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      visitorIds.push(row.visitor_id as string);
    }
  }
  return visitorIds;
}

async function countEvents(
  admin: SupabaseClient,
  eventName: string,
  opts: EventQueryOptions
): Promise<number> {
  const scope = await resolveEventScope(admin, opts);
  if (scope === "empty") return 0;

  const { campaignChunks } = scopeChunkCounts(scope);
  let total = 0;

  for (let c = 0; c < campaignChunks; c++) {
    let query = reportingFrom(admin, "events")
      .select("id", { count: "exact", head: true })
      .eq("event_name", eventName);
    query = applyPagePathFilter(query, opts);
    if (opts.metadataProductKey) {
      query = query.or(productMetadataOrFilter(opts.metadataProductKey));
    }
    if (opts.since) query = query.gte("created_at", opts.since.toISOString());
    if (opts.until) query = query.lt("created_at", opts.until.toISOString());
    query = applyScopeToQuery(query, opts.utm, scope, { campaign: c });

    const { count, error } = await query;
    if (error) {
      console.error(`Admin dashboard: failed to count "${eventName}" events:`, error.message);
      continue;
    }
    total += count ?? 0;
  }
  return total;
}

// ----------------------------------------------------------------------------
// Funnel — CLOSED funnel: a visitor only counts at a stage if they also
// appear in every earlier stage. Without this, a visitor who jumped
// straight into checkout (e.g. a direct/test link, skipping the sales
// page) would inflate a later stage past an earlier one, producing
// nonsensical >100% "conversions". Intersecting each stage's visitor set
// with the previous stage's makes every stage a subset of the one before
// it, so counts can only shrink (or hold flat) moving down the funnel.
// ----------------------------------------------------------------------------

const FUNNEL_STAGE_KEYS = ["sales_page", "checkout_gate", "payment_step", "purchased"] as const;
const FUNNEL_STAGE_LABELS = [
  "Viewed Sales Page",
  "Clicked Buy",
  "Registered",
  "Purchased",
] as const;

export type FunnelStage = {
  key: string;
  label: string;
  visitors: number;
  // % of the first stage (sales page). Null only when the first stage
  // itself is 0 — there's nothing to take a percentage of.
  percentOfFirst: number | null;
  // DASH-UPGRADE-2B item 3: what a visitor reaching THIS stage is worth —
  // total order-time revenue ÷ this stage's visitor count. Left `null` by
  // every builder below (getFunnel, dummy-data.ts's DUMMY_FUNNEL) since
  // neither knows the period's revenue total yet at the point it builds
  // stages (in Live, funnel + sales are fetched in the same Promise.all,
  // so revenue isn't summarized until after); `attachFunnelWorth` below
  // fills this in as a separate pass once both are known, called by BOTH
  // dashboard-data.ts branches so live/dummy can't compute this two
  // different ways.
  worthMinorUnits: number | null;
  // V16 cost layer: total ad spend ÷ this stage's visitor count. Null when
  // spend is unavailable (unlock state) or the stage has 0 visitors.
  costPerPersonMinorUnits: number | null;
};

export type FunnelResult = {
  stages: FunnelStage[];
  // conversions[i] is the % from stages[i] to stages[i + 1]; null when
  // stages[i] is 0 (nothing to take a percentage of). Under closed
  // counting this is always <= 100%.
  conversions: (number | null)[];
};

// DASH-UPGRADE-2B item 3 ("money on the funnel"): a pure function, same
// reasoning as buildMoneyMap above — it only combines two numbers both
// dashboard-data.ts branches already have by the time they call it, so
// there's nothing here to get wrong at the database layer, and dummy mode
// gets the exact same math for free instead of a hand-typed approximation.
export function attachFunnelWorth(funnel: FunnelResult, revenueMinorUnits: number): FunnelResult {
  return {
    ...funnel,
    stages: funnel.stages.map((stage) => ({
      ...stage,
      worthMinorUnits: stage.visitors > 0 ? revenueMinorUnits / stage.visitors : null,
    })),
  };
}

/** Spread total ad spend across each funnel stage's visitor count. */
export function attachFunnelCost(
  funnel: FunnelResult,
  adSpendMinorUnits: number | null
): FunnelResult {
  return {
    ...funnel,
    stages: funnel.stages.map((stage) => ({
      ...stage,
      costPerPersonMinorUnits:
        adSpendMinorUnits !== null && stage.visitors > 0
          ? adSpendMinorUnits / stage.visitors
          : null,
    })),
  };
}

function intersectSets<T>(a: Set<T>, b: Set<T>): Set<T> {
  const result = new Set<T>();
  for (const value of a) {
    if (b.has(value)) result.add(value);
  }
  return result;
}

export async function getFunnel(
  admin: SupabaseClient,
  since: Date | null,
  utm: UtmFilter,
  scope?: Pick<EventQueryOptions, "campaignIdsForAccount">,
  until?: Date | null
): Promise<FunnelResult> {
  const base = {
    since,
    until: until ?? undefined,
    utm,
    campaignIdsForAccount: scope?.campaignIdsForAccount,
  };
  const [salesPageIds, gateIds, paymentIds, purchasedIds] = await Promise.all([
    fetchEventVisitorIds(admin, "page_view", { ...base, pagePaths: SALES_PAGE_PATHS }),
    fetchEventVisitorIds(admin, "checkout_gate_viewed", base),
    fetchEventVisitorIds(admin, "checkout_viewed", base),
    fetchEventVisitorIds(admin, "purchase_completed", base),
  ]);

  const salesSet = new Set(salesPageIds);
  const gateSet = intersectSets(new Set(gateIds), salesSet);
  const paymentSet = intersectSets(new Set(paymentIds), gateSet);
  const purchasedSet = intersectSets(new Set(purchasedIds), paymentSet);

  // Reconcile purchased count with customer count from purchases
  const newCustomersInWindow = await countNewCustomers(admin, since, until ?? undefined, utm, scope);
  const reconciledPurchased = newCustomersInWindow > 0 ? newCustomersInWindow : purchasedSet.size;

  const counts = [salesSet.size, gateSet.size, paymentSet.size, reconciledPurchased];
  const firstCount = counts[0];

  const stages: FunnelStage[] = counts.map((visitors, i) => ({
    key: FUNNEL_STAGE_KEYS[i],
    label: FUNNEL_STAGE_LABELS[i],
    visitors,
    percentOfFirst: firstCount > 0 ? (visitors / firstCount) * 100 : null,
    worthMinorUnits: null,
    costPerPersonMinorUnits: null,
  }));

  const conversions: (number | null)[] = [];
  for (let i = 0; i < counts.length - 1; i++) {
    conversions.push(counts[i] > 0 ? (counts[i + 1] / counts[i]) * 100 : null);
  }

  return { stages, conversions };
}

// ----------------------------------------------------------------------------
// Funnel by traffic source — the same closed-funnel counting as getFunnel,
// broken out per utm_source. This table IS the source breakdown, so it
// deliberately ignores the "Traffic source" dropdown (filtering it by
// source would defeat the point of a per-source table) but still respects
// the "Campaign" dropdown and the period.
// ----------------------------------------------------------------------------

export const NOT_FROM_ADS_LABEL = "Not from ads";

export type SourceFunnelRow = {
  source: string;
  stages: number[]; // 4 closed-funnel counts, same order as FUNNEL_STAGE_LABELS
  overallConversion: number | null; // purchased / sales page
  // DASH-UPGRADE-2B item 3: this source's own one-time revenue and
  // earnings-per-visitor (revenue ÷ this source's sales-page visitors —
  // stages[0]). Left `null` by getFunnelBySource itself (below) and filled
  // in by `attachFunnelBySourceRevenue`, same two-pass split as
  // `attachFunnelWorth` above and for the same reason: this table's own
  // query has no revenue figure to hand, only visitor counts.
  revenueMinorUnits: number | null;
  earningsPerVisitorMinorUnits: number | null;
};

export type FunnelBySourceResult = {
  rows: SourceFunnelRow[];
};

// V16 money breakdown tables (By ad account / By traffic source).
export type MoneyBreakdownRow = {
  key: string;
  label: string;
  muted?: boolean;
  isAdRow: boolean;
  visitors: number;
  newCustomers: number;
  overallConversion: number | null;
  adSpendMinorUnits: number | null; // null → show dash
  revenueMinorUnits: number;
  // revenue - spend for ad rows; revenue for non-ad; null if unlock
  profitMinorUnits: number | null;
  earningsPerVisitorMinorUnits: number | null;
  costPerVisitorMinorUnits: number | null; // null → no cost subline
  cacMinorUnits: number | null;
};

export type MoneyBreakdownResult = { rows: MoneyBreakdownRow[] };

// DASH-UPGRADE-2B item 3: attaches each source's revenue/EPV to an
// already-built FunnelBySourceResult. A pure function so dummy mode's
// static per-source revenue figures go through the exact same shape as
// Live's (see getRevenueBySource below) rather than being hand-assembled
// into SourceFunnelRow directly.
export function attachFunnelBySourceRevenue(
  result: FunnelBySourceResult,
  revenueBySource: Map<string, number>
): FunnelBySourceResult {
  return {
    rows: result.rows.map((row) => {
      const revenueMinorUnits = revenueBySource.get(row.source) ?? 0;
      return {
        ...row,
        revenueMinorUnits,
        earningsPerVisitorMinorUnits: row.stages[0] > 0 ? revenueMinorUnits / row.stages[0] : null,
      };
    }),
  };
}

// DASH-UPGRADE-2B item 3: one-time revenue bucketed by utm_source (falling
// back to NONE_SOURCE_LABEL, same convention as groupVisitorsBySource
// above), for the funnel-by-source table's new Revenue/EPV columns. Reads
// purchase_completed events' own metadata.products array rather than the
// UTM-inactive branch of aggregateProductSales — this table always needs
// a PER-source breakdown regardless of whether the "Traffic source"
// dropdown filter is active, which is exactly the situation
// aggregateProductSales's UTM-active branch already handles (and the
// inactive branch, reading straight from purchases, has no UTM column to
// group by at all).
/** Breakdown filters: ignore source (table IS the source split) and optionally adAccount. */
function breakdownUtm(utm: UtmFilter, ignoreAdAccount: boolean): UtmFilter {
  return {
    ...utm,
    source: null,
    adAccount: ignoreAdAccount ? null : utm.adAccount,
  };
}

async function getRevenueBySource(
  admin: SupabaseClient,
  products: ProductRow[],
  since: Date | null,
  utm: UtmFilter,
  scope?: Pick<EventQueryOptions, "campaignIdsForAccount">,
  until?: Date | null
): Promise<Map<string, number>> {
  const filter = breakdownUtm(utm, false);
  const rows = await getAttributedRevenueRows(admin, {
    since,
    until: until ?? undefined,
    utm: filter,
    scope,
    productType: "one_time",
  });

  const bySource = new Map<string, number>();
  for (const row of rows) {
    const source = row.utmSource ?? NONE_SOURCE_LABEL;
    bySource.set(source, (bySource.get(source) ?? 0) + row.amount);
  }
  return bySource;
}

export async function getFunnelBySourceWithRevenue(
  admin: SupabaseClient,
  products: ProductRow[],
  since: Date | null,
  utm: UtmFilter,
  scope?: Pick<EventQueryOptions, "campaignIdsForAccount">,
  until?: Date | null
): Promise<FunnelBySourceResult> {
  const [funnelBySource, revenueBySource] = await Promise.all([
    getFunnelBySource(admin, since, utm, scope, until),
    getRevenueBySource(admin, products, since, utm, scope, until),
  ]);
  return attachFunnelBySourceRevenue(funnelBySource, revenueBySource);
}

type VisitorSourcePair = { visitorId: string; source: string; campaignId: string | null };

async function fetchEventVisitorSourcePairs(
  admin: SupabaseClient,
  eventName: string,
  opts: EventQueryOptions
): Promise<VisitorSourcePair[]> {
  const filter = breakdownUtm(opts.utm, false);
  const eventScope = await resolveEventScope(admin, { ...opts, utm: filter });
  if (eventScope === "empty") return [];

  const pairs: VisitorSourcePair[] = [];
  const { campaignChunks } = scopeChunkCounts(eventScope);

  for (let c = 0; c < campaignChunks; c++) {
    let query = reportingFrom(admin, "events")
      .select("visitor_id, utm_source, campaign_id")
      .eq("event_name", eventName);
    query = applyPagePathFilter(query, opts);
    if (opts.since) query = query.gte("created_at", opts.since.toISOString());
    query = applyScopeToQuery(query, filter, eventScope, { campaign: c });

    const { data, error } = await fetchPaged(query, { pageSize: 1000, maxRows: 20000 });
    if (error) {
      console.error(
        `Admin dashboard: failed to load "${eventName}" events for the source breakdown:`,
        error.message
      );
      continue;
    }
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      pairs.push({
        visitorId: row.visitor_id as string,
        source: (row.utm_source as string | null) ?? NONE_SOURCE_LABEL,
        campaignId: (row.campaign_id as string | null) ?? null,
      });
    }
  }
  return pairs;
}

function groupVisitorsBySource(pairs: VisitorSourcePair[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const { visitorId, source } of pairs) {
    const set = map.get(source) ?? new Set<string>();
    set.add(visitorId);
    map.set(source, set);
  }
  return map;
}

export async function getFunnelBySource(
  admin: SupabaseClient,
  since: Date | null,
  utm: UtmFilter,
  scope?: Pick<EventQueryOptions, "campaignIdsForAccount">,
  until?: Date | null
): Promise<FunnelBySourceResult> {
  const baseOpts: EventQueryOptions = {
    since,
    until: until ?? undefined,
    utm,
    campaignIdsForAccount: scope?.campaignIdsForAccount,
  };
  const [salesPairs, gatePairs, paymentPairs, purchasedPairs] = await Promise.all([
    fetchEventVisitorSourcePairs(admin, "page_view", { ...baseOpts, pagePaths: SALES_PAGE_PATHS }),
    fetchEventVisitorSourcePairs(admin, "checkout_gate_viewed", baseOpts),
    fetchEventVisitorSourcePairs(admin, "checkout_viewed", baseOpts),
    fetchEventVisitorSourcePairs(admin, "purchase_completed", baseOpts),
  ]);

  const salesBySource = groupVisitorsBySource(salesPairs);
  const gateBySource = groupVisitorsBySource(gatePairs);
  const paymentBySource = groupVisitorsBySource(paymentPairs);
  const purchasedBySource = groupVisitorsBySource(purchasedPairs);

  const allSources = new Set<string>([
    ...salesBySource.keys(),
    ...gateBySource.keys(),
    ...paymentBySource.keys(),
    ...purchasedBySource.keys(),
  ]);

  const rows: SourceFunnelRow[] = [...allSources].map((source) => {
    const salesSet = salesBySource.get(source) ?? new Set<string>();
    const gateSet = intersectSets(gateBySource.get(source) ?? new Set<string>(), salesSet);
    const paymentSet = intersectSets(paymentBySource.get(source) ?? new Set<string>(), gateSet);
    const purchasedSet = intersectSets(purchasedBySource.get(source) ?? new Set<string>(), paymentSet);

    const stages = [salesSet.size, gateSet.size, paymentSet.size, purchasedSet.size];
    return {
      source,
      stages,
      overallConversion: stages[0] > 0 ? (stages[3] / stages[0]) * 100 : null,
      revenueMinorUnits: null,
      earningsPerVisitorMinorUnits: null,
    };
  });

  rows.sort((a, b) => b.stages[0] - a.stages[0]);
  return { rows };
}

// ----------------------------------------------------------------------------
// Product sales aggregation — shared by the revenue KPI and the "Sales per
// product" table, so both agree on the same numbers and only query once.
//
// With no UTM filter, this reads straight from public.purchases (fast,
// simple). With a UTM filter, purchases rows carry no UTM columns at all —
// only the purchase_completed *event* that recorded the sale does — so
// this instead reads each matching event's own `metadata.products` array
// (stamped by app/api/webhooks/stripe/route.ts and
// app/api/checkout/plan-trial/route.ts) and aggregates from that.
// ----------------------------------------------------------------------------

export type ProductSaleAgg = {
  productId: string;
  units: number;
  revenue: number;
  currency: string;
};

export async function aggregateProductSales(
  admin: SupabaseClient,
  since: Date | null,
  utm: UtmFilter,
  // Optional upper bound, used only by getOneTimeRevenueComparison below to
  // scope a query to a bounded PREVIOUS window (e.g. the 30 days before the
  // current 30-day period) rather than "since X, up to now". Omitted by
  // every other caller, which all want "up to now".
  until?: Date,
  scope?: Pick<EventQueryOptions, "campaignIdsForAccount">
): Promise<ProductSaleAgg[]> {
  const rows = await getAttributedRevenueRows(admin, {
    since,
    until,
    utm,
    scope,
    productType: "one_time",
  });

  const agg = new Map<string, ProductSaleAgg>();
  for (const row of rows) {
    const existing = agg.get(row.productId);
    if (existing) {
      existing.units += 1;
      existing.revenue += row.amount;
    } else {
      agg.set(row.productId, {
        productId: row.productId,
        units: 1,
        revenue: row.amount,
        currency: row.currency,
      });
    }
  }

  return [...agg.values()];
}

export type OneTimeRevenue = {
  minorUnits: number;
  currency: string;
};

// Only sums product_type = 'one_time' sales — the monthly plan is the
// one subscription product, and its revenue is reported separately, live
// from Stripe (see getFireAppLiveStats), not from historical purchase rows.
export function summarizeOneTimeRevenue(
  sales: ProductSaleAgg[],
  products: ProductRow[]
): OneTimeRevenue {
  const byId = new Map(products.map((p) => [p.id, p]));
  let minorUnits = 0;
  let currency = "usd";
  for (const row of sales) {
    const product = byId.get(row.productId);
    if (product?.product_type === "one_time") {
      minorUnits += row.revenue;
      currency = row.currency || currency;
    }
  }
  return { minorUnits, currency };
}

// ----------------------------------------------------------------------------
// Period-over-period comparison for One-time revenue — the only KPI this
// applies to (Recurring MRR is a live Stripe snapshot with no "period" of
// its own; see getFireAppLiveStats). Returns null — meaning "show nothing,
// not a fake number" — whenever the comparison wouldn't be meaningful:
// period is "All time" (no previous window to compare against), or the
// previous window had zero one-time revenue (nothing to divide by / no
// baseline to compare against).
// ----------------------------------------------------------------------------

export type PeriodComparison = {
  changePercent: number;
  direction: "up" | "down" | "flat";
  previousLabel: string;
  /** When true, `changePercent` is percentage points (e.g. churn 0.4), not a relative %. */
  asPoints?: boolean;
  /** When true, down is good (green) and up is bad — churn, refunds. */
  invertGood?: boolean;
};

// The one comparison-line calculation every KPI card shares. Returns
// null — meaning "show the number with no delta line, not a fake
// comparison" — whenever `previous` is zero or negative (nothing to
// divide by / no baseline to compare against).
export function computeComparison(
  current: number,
  previous: number,
  days: number
): PeriodComparison | null {
  if (previous <= 0) return null;

  const changePercent = ((current - previous) / previous) * 100;
  const direction: "up" | "down" | "flat" =
    changePercent > 0 ? "up" : changePercent < 0 ? "down" : "flat";

  return {
    changePercent,
    direction,
    previousLabel: days === 1 ? "previous day" : `previous ${days} days`,
  };
}

export async function getOneTimeRevenueComparison(
  admin: SupabaseClient,
  products: ProductRow[],
  period: PeriodKey | PeriodSelection,
  utm: UtmFilter,
  currentMinorUnits: number
): Promise<PeriodComparison | null> {
  const window = previousPeriodWindow(period);
  if (!window) return null;

  const previousSales = await aggregateProductSales(admin, window.start, utm, window.end);
  const previous = summarizeOneTimeRevenue(previousSales, products);

  return computeComparison(currentMinorUnits, previous.minorUnits, window.days);
}

// "New customers" = customers whose FIRST succeeded purchase falls in the
// window. Registrations stay on the funnel as "Registered". UTM filters
// apply via purchases.stripe_checkout_session_id → checkout_attribution
// (same join recent orders already use). Ad-account filter maps to
// attribution.campaign_id; sales-page filter resolves via the visitor's
// first page_view → purchase_completed session ids.
type FirstPurchase = {
  created_at: string;
  stripe_checkout_session_id: string | null;
};

async function loadFirstPurchasesInWindow(
  admin: SupabaseClient,
  since: Date | null,
  until: Date | undefined
): Promise<FirstPurchase[]> {
  const query = reportingFrom(admin, "purchases")
    .select("customer_id, created_at, stripe_checkout_session_id")
    .eq("status", "succeeded")
    .order("created_at", { ascending: true });

  const { data, error } = await fetchPaged(query, { pageSize: 1000, maxRows: 50000 });

  if (error) {
    console.error("Admin dashboard: failed to load purchases for new customers:", error.message);
    return [];
  }

  const firstByCustomer = new Map<string, FirstPurchase>();
  for (const row of data ?? []) {
    const customerId = row.customer_id as string | null;
    if (!customerId || firstByCustomer.has(customerId)) continue;
    firstByCustomer.set(customerId, {
      created_at: row.created_at as string,
      stripe_checkout_session_id: (row.stripe_checkout_session_id as string | null) ?? null,
    });
  }

  const sinceMs = since ? since.getTime() : null;
  const untilMs = until ? until.getTime() : null;
  return [...firstByCustomer.values()].filter((row) => {
    const t = new Date(row.created_at).getTime();
    if (sinceMs !== null && t < sinceMs) return false;
    if (untilMs !== null && t >= untilMs) return false;
    return true;
  });
}

async function matchingAttributionSessions(
  admin: SupabaseClient,
  sessionIds: string[],
  utm: UtmFilter,
  opts: {
    requireCampaignId?: boolean;
    campaignIdsForAccount?: string[] | null;
  } = {}
): Promise<Set<string>> {
  const matching = new Set<string>();
  if (sessionIds.length === 0) return matching;

  const campaignIds =
    opts.campaignIdsForAccount !== undefined
      ? opts.campaignIdsForAccount
      : await resolveCampaignIdsForAccount(admin, utm.adAccount);
  if (campaignIds !== null && campaignIds.length === 0) return matching;

  const campaignChunks: (string[] | null)[] =
    campaignIds === null
      ? [null]
      : Array.from({ length: Math.ceil(campaignIds.length / IN_CHUNK) }, (_, c) =>
          campaignIds.slice(c * IN_CHUNK, c * IN_CHUNK + IN_CHUNK)
        );

  for (let i = 0; i < sessionIds.length; i += IN_CHUNK) {
    const chunk = sessionIds.slice(i, i + IN_CHUNK);
    for (const campaignChunk of campaignChunks) {
      let attrQuery = reportingFrom(admin, "checkout_attribution")
        .select("stripe_checkout_session_id, campaign_id")
        .in("stripe_checkout_session_id", chunk);
      attrQuery = applyUtmEq(attrQuery, utm);
      if (opts.requireCampaignId) attrQuery = attrQuery.not("campaign_id", "is", null);
      if (campaignChunk) attrQuery = attrQuery.in("campaign_id", campaignChunk);

      const { data: attrs, error: attrError } = await attrQuery;
      if (attrError) {
        console.error(
          "Admin dashboard: failed to filter new customers by attribution:",
          attrError.message
        );
        return new Set();
      }
      for (const row of attrs ?? []) {
        matching.add(row.stripe_checkout_session_id as string);
      }
    }
  }
  return matching;
}

export async function countNewCustomers(
  admin: SupabaseClient,
  since: Date | null,
  until: Date | undefined,
  utm: UtmFilter,
  scope?: Pick<EventQueryOptions, "campaignIdsForAccount">
): Promise<number> {
  const firstPurchases = await loadFirstPurchasesInWindow(admin, since, until);
  if (firstPurchases.length === 0) return 0;

  if (!isUtmFilterActive(utm)) {
    return firstPurchases.length;
  }

  const sessionIds = [
    ...new Set(
      firstPurchases
        .map((row) => row.stripe_checkout_session_id)
        .filter((id): id is string => Boolean(id))
    ),
  ];
  if (sessionIds.length === 0) return 0;

  const matchingSessions = await matchingAttributionSessions(admin, sessionIds, utm, {
    campaignIdsForAccount: scope?.campaignIdsForAccount,
  });

  return firstPurchases.filter(
    (row) =>
      row.stripe_checkout_session_id !== null &&
      matchingSessions.has(row.stripe_checkout_session_id)
  ).length;
}

/** First-time buyers whose checkout_attribution.campaign_id is not null. */
export async function countNewCustomersFromAds(
  admin: SupabaseClient,
  since: Date | null,
  until: Date | undefined,
  utm: UtmFilter,
  scope?: Pick<EventQueryOptions, "campaignIdsForAccount">
): Promise<number> {
  const firstPurchases = await loadFirstPurchasesInWindow(admin, since, until);
  if (firstPurchases.length === 0) return 0;

  const sessionIds = [
    ...new Set(
      firstPurchases
        .map((row) => row.stripe_checkout_session_id)
        .filter((id): id is string => Boolean(id))
    ),
  ];
  if (sessionIds.length === 0) return 0;

  const matchingSessions = await matchingAttributionSessions(admin, sessionIds, utm, {
    requireCampaignId: true,
    campaignIdsForAccount: scope?.campaignIdsForAccount,
  });

  return firstPurchases.filter(
    (row) =>
      row.stripe_checkout_session_id !== null &&
      matchingSessions.has(row.stripe_checkout_session_id)
  ).length;
}

/** First-time buyers in the window, keyed by checkout_attribution.utm_source. */
/** Distinct sales-page visitors with a non-null campaign_id (paid traffic). */
export async function countPaidSalesPageVisitors(
  admin: SupabaseClient,
  since: Date | null,
  until: Date | undefined,
  utm: UtmFilter,
  scope?: Pick<EventQueryOptions, "campaignIdsForAccount">
): Promise<number> {
  const eventScope = await resolveEventScope(admin, {
    since,
    until,
    utm,
    pagePaths: SALES_PAGE_PATHS,
    campaignIdsForAccount: scope?.campaignIdsForAccount,
  });
  if (eventScope === "empty") return 0;

  const visitors = new Set<string>();
  const { campaignChunks } = scopeChunkCounts(eventScope);
  for (let c = 0; c < campaignChunks; c++) {
    let query = reportingFrom(admin, "events")
      .select("visitor_id")
      .eq("event_name", "page_view")
      .in("page_path", [...SALES_PAGE_PATHS])
      .not("campaign_id", "is", null);
    if (since) query = query.gte("created_at", since.toISOString());
    if (until) query = query.lt("created_at", until.toISOString());
    query = applyScopeToQuery(query, utm, eventScope, { campaign: c });
    const { data, error } = await fetchPaged(query, { pageSize: 1000, maxRows: 20000 });
    if (error) {
      console.error("Admin dashboard: failed to count paid visitors:", error.message);
      continue;
    }
    for (const row of (data ?? []) as Record<string, unknown>[]) visitors.add(row.visitor_id as string);
  }
  return visitors.size;
}

/** Ad-visitor counts per utm_source (sales-page page_view with campaign_id). */
export async function countPaidVisitorsBySource(
  admin: SupabaseClient,
  since: Date | null,
  utm: UtmFilter,
  scope?: Pick<EventQueryOptions, "campaignIdsForAccount">,
  until?: Date | null
): Promise<Map<string, number>> {
  const pairs = await fetchEventVisitorSourcePairs(admin, "page_view", {
    since,
    until: until ?? undefined,
    utm,
    pagePaths: SALES_PAGE_PATHS,
    campaignIdsForAccount: scope?.campaignIdsForAccount,
  });
  const bySource = new Map<string, Set<string>>();
  for (const { visitorId, source, campaignId } of pairs) {
    if (!campaignId) continue;
    const set = bySource.get(source) ?? new Set<string>();
    set.add(visitorId);
    bySource.set(source, set);
  }
  return new Map([...bySource.entries()].map(([source, set]) => [source, set.size]));
}

export async function countNewCustomersBySource(
  admin: SupabaseClient,
  since: Date | null,
  until: Date | undefined,
  utm: UtmFilter,
  scope?: Pick<EventQueryOptions, "campaignIdsForAccount">
): Promise<Map<string, number>> {
  const firstPurchases = await loadFirstPurchasesInWindow(admin, since, until);
  const bySource = new Map<string, number>();
  if (firstPurchases.length === 0) return bySource;

  const sessionIds = [
    ...new Set(
      firstPurchases
        .map((row) => row.stripe_checkout_session_id)
        .filter((id): id is string => Boolean(id))
    ),
  ];
  if (sessionIds.length === 0) return bySource;

  const campaignIds =
    scope?.campaignIdsForAccount !== undefined
      ? scope.campaignIdsForAccount
      : await resolveCampaignIdsForAccount(admin, utm.adAccount);
  if (campaignIds !== null && campaignIds.length === 0) return bySource;

  const utmForAttr: UtmFilter = { ...utm, source: null };
  const sourceBySession = new Map<string, string>();

  for (let i = 0; i < sessionIds.length; i += IN_CHUNK) {
    const chunk = sessionIds.slice(i, i + IN_CHUNK);
    let attrQuery = reportingFrom(admin, "checkout_attribution")
      .select("stripe_checkout_session_id, utm_source, campaign_id, sales_page_version")
      .in("stripe_checkout_session_id", chunk);
    attrQuery = applyUtmEq(attrQuery, utmForAttr);
    const { data: attrs, error } = await attrQuery;
    if (error) {
      console.error("Admin dashboard: failed to load new customers by source:", error.message);
      return bySource;
    }
    for (const row of attrs ?? []) {
      const sessionId = row.stripe_checkout_session_id as string;
      const campaignId = row.campaign_id as string | null;
      if (campaignIds !== null && (!campaignId || !campaignIds.includes(campaignId))) continue;
      sourceBySession.set(sessionId, (row.utm_source as string | null) ?? NONE_SOURCE_LABEL);
    }
  }

  for (const row of firstPurchases) {
    if (!row.stripe_checkout_session_id) continue;
    const source = sourceBySession.get(row.stripe_checkout_session_id);
    if (!source) continue;
    bySource.set(source, (bySource.get(source) ?? 0) + 1);
  }
  return bySource;
}

// ----------------------------------------------------------------------------
// Bump performance
// ----------------------------------------------------------------------------

export type OfferTakeStats = {
  frontEndBuyers: number;
  takersByKey: Record<string, number>;
};

export function takeRatePercent(takers: number, frontEndBuyers: number): number | null {
  return frontEndBuyers > 0 ? (takers / frontEndBuyers) * 100 : null;
}

const TAKE_RATE_NOTE =
  "Distinct customers who took this, divided by distinct front-end buyers in the period, under the same filters";

function isFireTrialPurchaseRow(row: {
  productKey: string;
  billingReason: string | null;
  amount: number;
}): boolean {
  if (row.productKey !== FIRE_APP_PRODUCT_KEY) return false;
  return row.billingReason === "trial_start" || row.amount === 0;
}

async function fireSubscriptionCustomerIdsInPeriod(
  admin: SupabaseClient,
  since: Date | null,
  until?: Date | null
): Promise<Set<string>> {
  let query = reportingFrom(admin, "fire_subscriptions").select("customer_id, created_at");
  if (since) query = query.gte("created_at", since.toISOString());
  if (until) query = query.lt("created_at", until.toISOString());
  const { data, error } = await fetchPaged(query, { pageSize: 1000, maxRows: 50000 });
  if (error) {
    console.error("Admin dashboard: failed to load Fire App trials from fire_subscriptions:", error.message);
    return new Set();
  }
  const ids = new Set<string>();
  for (const row of data ?? []) {
    const customerId = (row as { customer_id?: string | null }).customer_id;
    if (customerId) ids.add(customerId);
  }
  return ids;
}

/** Distinct front-end buyers and bump/upsell/Fire takers among them. Same attribution as one-time revenue. */
export async function getOfferTakeStats(
  admin: SupabaseClient,
  since: Date | null,
  utm: UtmFilter,
  until?: Date | null,
  scope?: Pick<EventQueryOptions, "campaignIdsForAccount">
): Promise<OfferTakeStats> {
  const [rows, fireSubIds] = await Promise.all([
    getAttributedRevenueRows(admin, {
      since,
      until: until ?? undefined,
      utm,
      scope,
      productType: "all",
    }),
    fireSubscriptionCustomerIdsInPeriod(admin, since, until),
  ]);

  const frontEndIds = new Set<string>();
  const takerSets = new Map<string, Set<string>>();
  function addTaker(key: string, customerId: string) {
    const set = takerSets.get(key) ?? new Set<string>();
    set.add(customerId);
    takerSets.set(key, set);
  }

  for (const row of rows) {
    if (!row.customerId) continue;
    if (row.productKey === FRONTEND_PRODUCT_KEY) {
      frontEndIds.add(row.customerId);
    }
  }

  for (const row of rows) {
    if (!row.customerId || !frontEndIds.has(row.customerId)) continue;
    if (row.productKey === BUMP_PRODUCT_KEY && row.productType === "one_time") {
      addTaker(BUMP_PRODUCT_KEY, row.customerId);
    }
    if (isFireTrialPurchaseRow(row)) {
      addTaker(FIRE_APP_PRODUCT_KEY, row.customerId);
    }
    for (const stepDef of UPSELL_SEQUENCE) {
      if (row.productKey === stepDef.key && row.productType === "one_time") {
        addTaker(stepDef.key, row.customerId);
      }
    }
  }

  for (const customerId of fireSubIds) {
    if (frontEndIds.has(customerId)) addTaker(FIRE_APP_PRODUCT_KEY, customerId);
  }

  const takersByKey: Record<string, number> = {
    [FRONTEND_PRODUCT_KEY]: frontEndIds.size,
    [BUMP_PRODUCT_KEY]: takerSets.get(BUMP_PRODUCT_KEY)?.size ?? 0,
    [FIRE_APP_PRODUCT_KEY]: takerSets.get(FIRE_APP_PRODUCT_KEY)?.size ?? 0,
  };
  for (const stepDef of UPSELL_SEQUENCE) {
    takersByKey[stepDef.key] = takerSets.get(stepDef.key)?.size ?? 0;
  }

  return { frontEndBuyers: frontEndIds.size, takersByKey };
}

export type BumpStat = {
  name: string;
  shown: number;
  added: number;
  removed: number;
  takeRate: number | null;
  allTimePaidOrders: number;
};

export async function getBumpPerformance(
  admin: SupabaseClient,
  products: ProductRow[],
  offerStats: OfferTakeStats
): Promise<BumpStat[]> {
  const byKey = new Map(products.map((p) => [p.key, p]));
  const bumpKeys: ProductKey[] = [BUMP_PRODUCT_KEY, FIRE_APP_PRODUCT_KEY];
  const buyers = offerStats.frontEndBuyers;

  return Promise.all(
    bumpKeys.map(async (key) => {
      const added = offerStats.takersByKey[key] ?? 0;
      let allTimePaidOrders = 0;
      const product = byKey.get(key);
      if (product) {
        const { count, error } = await reportingFrom(admin, "purchases")
          .select("id", { count: "exact", head: true })
          .eq("product_id", product.id)
          .eq("status", "succeeded");
        if (error) {
          console.error(
            `Admin dashboard: failed to count all-time paid orders for "${key}":`,
            error.message
          );
        } else {
          allTimePaidOrders = count ?? 0;
        }
      }

      return {
        name: key,
        shown: buyers,
        added,
        removed: 0,
        takeRate: takeRatePercent(added, buyers),
        allTimePaidOrders,
      };
    })
  );
}

export type UpsellStat = {
  name: string;
  step: number;
  viewed: number;
  accepted: number;
  declined: number;
  takeRate: number | null;
};

export function getUpsellPerformance(offerStats: OfferTakeStats): UpsellStat[] {
  const buyers = offerStats.frontEndBuyers;
  return UPSELL_SEQUENCE.map((stepDef, index) => {
    const accepted = offerStats.takersByKey[stepDef.key] ?? 0;
    return {
      name: stepDef.key,
      step: index + 1,
      viewed: buyers,
      accepted,
      declined: 0,
      takeRate: takeRatePercent(accepted, buyers),
    };
  });
}

// ----------------------------------------------------------------------------
// "Where the money comes from" — the funnel-role money map (DASH-UPGRADE-1C
// item 3). A pure function, deliberately: it only ever combines numbers
// three other functions already fetched (aggregateProductSales,
// getBumpPerformance, getUpsellPerformance) plus the products list, so it
// has nothing to get wrong at the database layer and is trivial to feed
// the same fixed numbers from lib/admin/dummy-data.ts.
//
// Ordered by funnel position, not revenue: front end -> bump -> bump ->
// upsell 1 -> upsell 2, matching the real purchase sequence a buyer moves
// through, so the shape of the table tells the funnel-role story on its
// own.
// ----------------------------------------------------------------------------

export type MoneyMapRow = {
  role: string;
  productKey: string;
  productName: string;
  units: number;
  unitsLabel: string;
  takeRate: number | null;
  // What the take-rate is a fraction OF — different per role, so the
  // table's own caption can say what "eligible buyers" meant for that row
  // rather than a single blanket definition that wouldn't fit all of them.
  takeRateNote: string;
  revenueMinorUnits: number;
  currency: string;
  percentOfRevenue: number;
  note?: string;
  /** Fire App trial bump: trials × monthly price, shown as "$X/mo started". */
  recurringStartedMinorUnits?: number;
};

/**
 * Subscription money actually collected in the window for Fire App / Fire
 * Pro — succeeded purchases with amount > 0 (trial_start rows are $0 and
 * drop out). Period-scoped only: renewals are written without checkout
 * UTM, so traffic filters are not applied here.
 */
export async function getFireSubscriptionCollectedRevenue(
  admin: SupabaseClient,
  products: ProductRow[],
  since: Date | null,
  until?: Date
): Promise<{ minorUnits: number; currency: string }> {
  const subscriptionIds = products
    .filter(
      (p) =>
        p.key === FIRE_APP_PRODUCT_KEY ||
        p.key === FIRE_APP_PRO_PRODUCT_KEY ||
        p.product_type === "subscription"
    )
    .map((p) => p.id);

  if (subscriptionIds.length === 0) {
    return { minorUnits: 0, currency: "usd" };
  }

  let query = reportingFrom(admin, "purchases")
    .select("amount, currency")
    .eq("status", "succeeded")
    .in("product_id", subscriptionIds)
    .gt("amount", 0);
  if (since) query = query.gte("created_at", since.toISOString());
  if (until) query = query.lt("created_at", until.toISOString());

  const { data, error } = await fetchPaged(query, { pageSize: 1000, maxRows: 50000 });
  if (error) {
    console.error(
      "Admin dashboard: failed to load Fire App subscription collections:",
      error.message
    );
    return { minorUnits: 0, currency: "usd" };
  }

  let minorUnits = 0;
  let currency = "usd";
  for (const row of data ?? []) {
    minorUnits += (row.amount as number) ?? 0;
    if (row.currency) currency = row.currency as string;
  }
  return { minorUnits, currency };
}

export function buildMoneyMap(
  products: ProductRow[],
  sales: ProductSaleAgg[],
  bumps: BumpStat[],
  upsells: UpsellStat[],
  // Share denominator = one-time order revenue + Fire subscription
  // collections in the period (not one-time alone).
  totalProductMoneyMinorUnits: number,
  fireAppCollectedMinorUnits: number,
  frontEndBuyers: number
): MoneyMapRow[] {
  const byKey = new Map(products.map((p) => [p.key, p]));
  const salesByProductId = new Map(sales.map((s) => [s.productId, s]));

  function saleFor(key: string) {
    const productId = byKey.get(key)?.id;
    return productId ? salesByProductId.get(productId) : undefined;
  }

  function shareOf(revenueMinorUnits: number) {
    return totalProductMoneyMinorUnits > 0
      ? (revenueMinorUnits / totalProductMoneyMinorUnits) * 100
      : 0;
  }

  const rows: MoneyMapRow[] = [];

  // Front end — every completed order includes exactly this one line item
  // (see app/api/checkout/session/route.ts), so its own unit count IS the
  // order count, and its "take-rate" is trivially 100% of orders: there's
  // no such thing as an order that skipped the front end.
  const frontEndSale = saleFor(FRONTEND_PRODUCT_KEY);
  const orders = frontEndBuyers;
  rows.push({
    role: "Front end",
    productKey: FRONTEND_PRODUCT_KEY,
    productName: byKey.get(FRONTEND_PRODUCT_KEY)?.name ?? FRONTEND_PRODUCT_KEY,
    units: orders,
    unitsLabel: orders === 1 ? "order" : "orders",
    takeRate: takeRatePercent(orders, orders),
    takeRateNote: TAKE_RATE_NOTE,
    revenueMinorUnits: frontEndSale?.revenue ?? 0,
    currency: frontEndSale?.currency ?? "usd",
    percentOfRevenue: shareOf(frontEndSale?.revenue ?? 0),
  });

  // Bumps, in the order getBumpPerformance returns them: [order bump
  // Shortcut, Fire App trial].
  for (const bump of bumps) {
    const sale = saleFor(bump.name);
    const isFireAppTrial = bump.name === FIRE_APP_PRODUCT_KEY;
    const units = bump.added;
    const revenueMinorUnits = isFireAppTrial
      ? fireAppCollectedMinorUnits
      : sale?.revenue ?? 0;
    rows.push({
      role: "Bump",
      productKey: bump.name,
      productName: byKey.get(bump.name)?.name ?? bump.name,
      units,
      unitsLabel: isFireAppTrial ? (units === 1 ? "trial" : "trials") : units === 1 ? "unit" : "units",
      takeRate: bump.takeRate,
      takeRateNote: TAKE_RATE_NOTE,
      revenueMinorUnits,
      currency: sale?.currency ?? "usd",
      percentOfRevenue: shareOf(revenueMinorUnits),
      note: isFireAppTrial
        ? "Subscription payments actually collected in the period (Monthly Plan and Monthly Plan Pro renewals and upgrades). The $/mo started line is trials × Monthly Plan price — recurring value started, before conversion. Collections ignore the UTM filters above (renewals carry no traffic source)."
        : undefined,
      recurringStartedMinorUnits: isFireAppTrial
        ? units * (byKey.get(bump.name)?.price_amount ?? 0)
        : undefined,
    });
  }

  // Upsells, in UPSELL_SEQUENCE order (upsell 1, then upsell 2).
  upsells.forEach((upsell, index) => {
    const sale = saleFor(upsell.name);
    const units = upsell.accepted;
    rows.push({
      role: `Upsell ${index + 1}`,
      productKey: upsell.name,
      productName: byKey.get(upsell.name)?.name ?? upsell.name,
      units,
      unitsLabel: units === 1 ? "unit" : "units",
      takeRate: upsell.takeRate,
      takeRateNote: TAKE_RATE_NOTE,
      revenueMinorUnits: sale?.revenue ?? 0,
      currency: sale?.currency ?? "usd",
      percentOfRevenue: shareOf(sale?.revenue ?? 0),
    });
  });

  return rows;
}

export type OfferPerformanceCard = {
  productKey: string;
  productName: string;
  imageUrl: string | null;
  role: "Bump" | "Upsell 1" | "Upsell 2";
  subtitle: string | null;
  units: number;
  unitsHeading: "Units" | "Trials";
  takeRate: number | null;
  revenueMinorUnits: number;
  perBuyerMinorUnits: number | null;
  currency: string;
};

/** Four bump/upsell cards, Fire first, no front end. Same take-rate and Fire-revenue rules as the money map. */
export function buildOfferPerformanceCards(
  products: ProductRow[],
  sales: ProductSaleAgg[],
  bumps: BumpStat[],
  upsells: UpsellStat[],
  fireAppCollectedMinorUnits: number,
  frontEndBuyers: number
): OfferPerformanceCard[] {
  const byKey = new Map(products.map((p) => [p.key, p]));
  const salesByProductId = new Map(sales.map((s) => [s.productId, s]));
  const bumpByKey = new Map(bumps.map((b) => [b.name, b]));
  const upsellByKey = new Map(upsells.map((u) => [u.name, u]));

  const specs: {
    key: string;
    role: OfferPerformanceCard["role"];
    subtitle: string | null;
    unitsHeading: OfferPerformanceCard["unitsHeading"];
    isFire: boolean;
  }[] = [
    {
      key: FIRE_APP_PRODUCT_KEY,
      role: "Bump",
      subtitle: "Free trial",
      unitsHeading: "Trials",
      isFire: true,
    },
    {
      key: BUMP_PRODUCT_KEY,
      role: "Bump",
      subtitle: null,
      unitsHeading: "Units",
      isFire: false,
    },
    {
      key: UPSELL_1_KEY,
      role: "Upsell 1",
      subtitle: null,
      unitsHeading: "Units",
      isFire: false,
    },
    {
      key: UPSELL_2_KEY,
      role: "Upsell 2",
      subtitle: null,
      unitsHeading: "Units",
      isFire: false,
    },
  ];

  return specs.map((spec) => {
    const product = byKey.get(spec.key);
    const bump = bumpByKey.get(spec.key);
    const upsell = upsellByKey.get(spec.key);
    const sale = product ? salesByProductId.get(product.id) : undefined;
    const units = spec.role.startsWith("Upsell")
      ? (upsell?.accepted ?? 0)
      : (bump?.added ?? 0);
    const takeRate = spec.role.startsWith("Upsell")
      ? (upsell?.takeRate ?? null)
      : (bump?.takeRate ?? null);
    const revenueMinorUnits = spec.isFire
      ? fireAppCollectedMinorUnits
      : (sale?.revenue ?? 0);
    const currency = sale?.currency ?? product?.currency ?? "usd";
    return {
      productKey: spec.key,
      productName: product?.name ?? catalogTitle(spec.key),
      imageUrl: product?.image_url ?? null,
      role: spec.role,
      subtitle: spec.subtitle,
      units,
      unitsHeading: spec.unitsHeading,
      takeRate,
      revenueMinorUnits,
      perBuyerMinorUnits:
        frontEndBuyers > 0 ? revenueMinorUnits / frontEndBuyers : null,
      currency,
    };
  });
}

// ----------------------------------------------------------------------------
// Offer Flows performance
// ----------------------------------------------------------------------------

export type FlowOfferRoleName = "Main Offer" | "Bump" | "Upsell 1" | "Upsell 2";

export type FlowOfferRowPerformance = {
  role: FlowOfferRoleName;
  productKey: ProductKey;
  productName: string;
  percent: number;
  priceDisplay: string;
  buyers: number;
  revenueMinorUnits: number;
  revenuePerBuyerMinorUnits: number;
};

export type OfferFlowPerformance = {
  flowKey: OfferFlowKey;
  flowName: string;
  label: string;
  buyers: number;
  revenueMinorUnits: number;
  revenuePerBuyerMinorUnits: number;
  currency: string;
  rows: FlowOfferRowPerformance[];
};

/** KIT-016: a product the site has not created yet shows its catalog name, not its key. */
function catalogTitle(productKey: string): string {
  const catalog: Record<string, { title: string } | undefined> = MEMBER_CATALOG;
  return catalog[productKey]?.title ?? productKey;
}

export function formatOfferPrice(
  amountMinorUnits: number,
  currency = "usd",
  isFireTrial = false
): string {
  if (isFireTrial) return "$0 trial";
  if (amountMinorUnits % 100 === 0) {
    return `$${Math.round(amountMinorUnits / 100)}`;
  }
  return `$${(amountMinorUnits / 100).toFixed(2)}`;
}

export function formatOfferPercent(percent: number | null | undefined): string {
  const p = percent ?? 0;
  const rounded = Math.round(p * 10) / 10;
  if (rounded % 1 === 0) {
    return `${rounded.toFixed(0)}%`;
  }
  return `${rounded.toFixed(1)}%`;
}

export function buildOfferFlowsPerformance(
  products: ProductRow[],
  productPrices: ProductPriceRow[],
  revenueRows: AttributedRevenueRow[],
  fireSubCustomerIds: Set<string>
): OfferFlowPerformance[] {
  const byKey = new Map(products.map((p) => [p.key, p]));
  const pricesByProductAndVariant = new Map<string, ProductPriceRow>();
  for (const pp of productPrices) {
    pricesByProductAndVariant.set(`${pp.product_id}:${pp.variant}`, pp);
  }

  const flowKeys: OfferFlowKey[] = ["flow_1"];

  return flowKeys.map((flowKey, flowIdx) => {
    const flow = OFFER_FLOWS[flowKey];
    const flowName = `Flow ${flowIdx + 1}`;

    // Flow Buyers: distinct customers with a succeeded front-end purchase whose checkout is stamped with the flow
    const flowBuyerCustomerIds = new Set<string>();
    for (const row of revenueRows) {
      if (!row.customerId) continue;
      const rowFlow = row.offer_flow || "flow_1";
      if (
        rowFlow === flowKey &&
        row.productKey === FRONTEND_PRODUCT_KEY &&
        (row.amount > 0 || row.productType === "one_time")
      ) {
        flowBuyerCustomerIds.add(row.customerId);
      }
    }
    const flowBuyers = flowBuyerCustomerIds.size;

    let upsellCounter = 0;
    const rows: FlowOfferRowPerformance[] = flow.offers.map((offer) => {
      let role: FlowOfferRoleName;
      if (offer.role === "frontend") {
        role = "Main Offer";
      } else if (offer.role === "bump") {
        role = "Bump";
      } else {
        upsellCounter++;
        role = upsellCounter === 1 ? "Upsell 1" : "Upsell 2";
      }

      const product = byKey.get(offer.productKey);
      const productName = product?.name ?? offer.label;
      const isFire = offer.productKey === FIRE_APP_PRODUCT_KEY;

      // Price: from product_prices, never typed in
      let priceDisplay: string;
      if (isFire) {
        priceDisplay = "$0 trial";
      } else if (offer.role === "upsell") {
        const pp = product ? pricesByProductAndVariant.get(`${product.id}:upsell`) : undefined;
        const amount = pp?.amount ?? product?.price_amount ?? null;
        priceDisplay =
          amount === null
            ? "—"
            : formatOfferPrice(amount, pp?.currency ?? product?.currency ?? "usd", false);
      } else if (offer.role === "bump") {
        const amount = product?.price_amount ?? null;
        priceDisplay =
          amount === null ? "—" : formatOfferPrice(amount, product?.currency ?? "usd", false);
      } else {
        const amount = product?.price_amount ?? null;
        priceDisplay =
          amount === null ? "—" : formatOfferPrice(amount, product?.currency ?? "usd", false);
      }

      // Row Buyers: takers of that offer among those buyers (front-end row = Flow Buyers; Fire App = trials started)
      let rowBuyers = 0;
      if (flowBuyers === 0) {
        rowBuyers = 0;
      } else if (offer.role === "frontend") {
        rowBuyers = flowBuyers;
      } else if (isFire) {
        const fireTakers = new Set<string>();
        for (const row of revenueRows) {
          if (!row.customerId || !flowBuyerCustomerIds.has(row.customerId)) continue;
          const rowFlow = row.offer_flow || "flow_1";
          if (rowFlow !== flowKey) continue;
          if (
            row.productKey === FIRE_APP_PRODUCT_KEY &&
            (row.billingReason === "trial_start" || row.amount === 0)
          ) {
            fireTakers.add(row.customerId);
          }
        }
        for (const customerId of fireSubCustomerIds) {
          if (flowBuyerCustomerIds.has(customerId)) {
            fireTakers.add(customerId);
          }
        }
        rowBuyers = fireTakers.size;
      } else {
        const takers = new Set<string>();
        for (const row of revenueRows) {
          if (!row.customerId || !flowBuyerCustomerIds.has(row.customerId)) continue;
          const rowFlow = row.offer_flow || "flow_1";
          if (rowFlow !== flowKey) continue;
          if (
            row.productKey === offer.productKey &&
            (row.amount > 0 || row.productType === "one_time")
          ) {
            takers.add(row.customerId);
          }
        }
        rowBuyers = takers.size;
      }

      // Row percent: Row Buyers ÷ Flow Buyers
      const percent = flowBuyers > 0 ? (rowBuyers / flowBuyers) * 100 : 0;

      // Row Revenue: that product's revenue from the flow's checkouts in the period (Fire App: subscription collections attributed to those checkouts)
      let rowRevenueMinorUnits = 0;
      for (const row of revenueRows) {
        const rowFlow = row.offer_flow || "flow_1";
        if (rowFlow !== flowKey) continue;
        if (isFire) {
          if (
            (row.productKey === FIRE_APP_PRODUCT_KEY ||
              row.productKey === FIRE_APP_PRO_PRODUCT_KEY ||
              row.productType === "subscription") &&
            row.amount > 0
          ) {
            rowRevenueMinorUnits += row.amount;
          }
        } else {
          if (row.productKey === offer.productKey && row.amount > 0) {
            rowRevenueMinorUnits += row.amount;
          }
        }
      }

      // Row Revenue Per Buyer: Row Revenue ÷ Flow Buyers
      const revenuePerBuyerMinorUnits = flowBuyers > 0 ? rowRevenueMinorUnits / flowBuyers : 0;

      return {
        role,
        productKey: offer.productKey,
        productName,
        percent,
        priceDisplay,
        buyers: rowBuyers,
        revenueMinorUnits: rowRevenueMinorUnits,
        revenuePerBuyerMinorUnits,
      };
    });

    const flowRevenueMinorUnits = rows.reduce((sum, r) => sum + r.revenueMinorUnits, 0);
    const flowRevenuePerBuyerMinorUnits =
      flowBuyers > 0 ? flowRevenueMinorUnits / flowBuyers : 0;

    return {
      flowKey,
      flowName,
      label: flow.label,
      buyers: flowBuyers,
      revenueMinorUnits: flowRevenueMinorUnits,
      revenuePerBuyerMinorUnits: flowRevenuePerBuyerMinorUnits,
      currency: "usd",
      rows,
    };
  });
}

export async function getOfferFlowsPerformance(
  admin: SupabaseClient,
  products: ProductRow[],
  since: Date | null,
  until?: Date | null,
  utm?: UtmFilter,
  scope?: Pick<EventQueryOptions, "campaignIdsForAccount">
): Promise<OfferFlowPerformance[]> {
  const [revenueRows, fireSubCustomerIds, priceRes] = await Promise.all([
    getAttributedRevenueRows(admin, {
      since,
      until: until ?? undefined,
      utm,
      scope,
      productType: "all",
    }),
    fireSubscriptionCustomerIdsInPeriod(admin, since, until),
    admin
      .from("product_prices")
      .select("id, product_id, variant, stripe_price_id, amount, currency"),
  ]);

  if (priceRes.error) {
    console.error("Admin dashboard: failed to load product_prices:", priceRes.error.message);
  }

  const productPrices = (priceRes.data ?? []) as ProductPriceRow[];
  return buildOfferFlowsPerformance(products, productPrices, revenueRows, fireSubCustomerIds);
}

// ----------------------------------------------------------------------------
// Customer value — 30/60/90 = average revenue in each customer's OWN first
// N days after first purchase, among everyone old enough. Fourth card =
// average TOTAL revenue to date among the same 90+ day population (never
// below the 90-day figure). Period and UTM never apply.
// ----------------------------------------------------------------------------

export type CustomerValueWindow = {
  days: 30 | 60 | 90;
  unlocked: boolean;
  unlockLabel: string;
  averageMinorUnits: number | null;
  cohortSize: number;
};

export type CustomerValueMetrics = {
  currency: string;
  windows: CustomerValueWindow[];
  /** Average total revenue to date among customers past 90 days. */
  lifetimeAverageMinorUnits: number | null;
  lifetimeCustomerCount: number;
  lifetimeUnlocked: boolean;
  lifetimeUnlockLabel: string;
  ignoresUtmFilters: true;
};

const LIFETIME_90_UNLOCK = "unlocks when the first customers pass 90 days";

export async function getCustomerValueMetrics(
  admin: SupabaseClient
): Promise<CustomerValueMetrics> {
  const query = reportingFrom(admin, "purchases")
    .select("customer_id, amount, created_at")
    .eq("status", "succeeded")
    .order("created_at", { ascending: true });

  const { data, error } = await fetchPaged(query, { pageSize: 1000, maxRows: 100000 });

  if (error) {
    console.error("Admin dashboard: failed to load purchases for customer value:", error.message);
    return {
      currency: "usd",
      windows: ([30, 60, 90] as const).map((days) => ({
        days,
        unlocked: false,
        unlockLabel: `unlocks when the first customers reach ${days} days`,
        averageMinorUnits: null,
        cohortSize: 0,
      })),
      lifetimeAverageMinorUnits: null,
      lifetimeCustomerCount: 0,
      lifetimeUnlocked: false,
      lifetimeUnlockLabel: LIFETIME_90_UNLOCK,
      ignoresUtmFilters: true,
    };
  }

  type PurchaseRow = { customer_id: string; amount: number; created_at: string };
  const byCustomer = new Map<string, PurchaseRow[]>();
  for (const row of data ?? []) {
    const customerId = row.customer_id as string | null;
    if (!customerId) continue;
    const list = byCustomer.get(customerId) ?? [];
    list.push({
      customer_id: customerId,
      amount: (row.amount as number) ?? 0,
      created_at: row.created_at as string,
    });
    byCustomer.set(customerId, list);
  }

  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  let lifetime90Sum = 0;
  let lifetime90Count = 0;

  const windowSums = new Map<30 | 60 | 90, { sum: number; count: number }>([
    [30, { sum: 0, count: 0 }],
    [60, { sum: 0, count: 0 }],
    [90, { sum: 0, count: 0 }],
  ]);

  for (const purchases of byCustomer.values()) {
    if (purchases.length === 0) continue;
    const firstMs = new Date(purchases[0].created_at).getTime();
    const totalRevenue = purchases.reduce((s, p) => s + p.amount, 0);

    for (const days of [30, 60, 90] as const) {
      const windowEnd = firstMs + days * dayMs;
      if (now < windowEnd) continue;
      const inWindow = purchases.reduce((s, p) => {
        const t = new Date(p.created_at).getTime();
        return t >= firstMs && t < windowEnd ? s + p.amount : s;
      }, 0);
      const bucket = windowSums.get(days)!;
      bucket.sum += inWindow;
      bucket.count += 1;
    }

    // Same population as the 90-day card: first purchase ≥ 90 days ago.
    // Total revenue to date (not capped at day 90).
    if (now >= firstMs + 90 * dayMs) {
      lifetime90Sum += totalRevenue;
      lifetime90Count += 1;
    }
  }

  const lifetimeUnlocked = lifetime90Count > 0;

  return {
    currency: "usd",
    windows: ([30, 60, 90] as const).map((days) => {
      const bucket = windowSums.get(days)!;
      const unlocked = bucket.count > 0;
      return {
        days,
        unlocked,
        unlockLabel: `unlocks when the first customers reach ${days} days`,
        averageMinorUnits: unlocked ? bucket.sum / bucket.count : null,
        cohortSize: bucket.count,
      };
    }),
    lifetimeAverageMinorUnits: lifetimeUnlocked ? lifetime90Sum / lifetime90Count : null,
    lifetimeCustomerCount: lifetime90Count,
    lifetimeUnlocked,
    lifetimeUnlockLabel: LIFETIME_90_UNLOCK,
    ignoresUtmFilters: true,
  };
}

// ----------------------------------------------------------------------------
// Top KPI row — funnel-side derived metrics. Subscription cards (trial →
// paid, churn, MRR movements) live on SubscriptionEconomics below.
// AOV uses completed checkouts (front-end units ≈ funnel Purchased).
// ----------------------------------------------------------------------------

export type TopKpiData = {
  /** Completed checkouts — used for AOV; not shown as its own KPI card. */
  purchasedCount: number;
  aovMinorUnits: number | null;
  aovComparison: PeriodComparison | null;
  revenuePerVisitorMinorUnits: number | null;
  revenuePerVisitorComparison: PeriodComparison | null;
  salesPageVisitors: number;
  salesPageVisitorsComparison: PeriodComparison | null;
  newCustomersCount: number;
  newCustomersComparison: PeriodComparison | null;
  fireAppTrialsCount: number;
  fireAppTrialsComparison: PeriodComparison | null;
  fireAppTrialsStartedMinorUnits: number;
  /** Same figure as Bump performance for Fire App — null when no checkout viewers. */
  fireAppTrialsTakeRatePercent: number | null;
  // V16 cost / profit layer — assembled in dashboard-data (Live) or dummy-data.
  subscriptionCollectedMinorUnits: number | null;
  subscriptionCollectedComparison: PeriodComparison | null;
  adSpendMinorUnits: number | null;
  adSpendComparison: PeriodComparison | null;
  adSpendAvailable: boolean;
  profitMinorUnits: number | null;
  profitComparison: PeriodComparison | null;
  profitMarginPercent: number | null;
  cacMinorUnits: number | null;
  cacComparison: PeriodComparison | null;
  newCustomersFromAds: number | null;
  newCustomersNotFromAds: number | null;
  /** spend / paid visitors (sales-page views with campaign_id). */
  costPerPaidVisitorMinorUnits: number | null;
  /** spend / all sales-page visitors. */
  costPerVisitorBlendedMinorUnits: number | null;
  /** Customer-value 30d average — CAC card subline. */
  revenuePerCustomer30dMinorUnits: number | null;
};

export async function getTopKpis(
  admin: SupabaseClient,
  products: ProductRow[],
  period: PeriodKey | PeriodSelection,
  utm: UtmFilter,
  current: {
    sales: ProductSaleAgg[];
    oneTimeRevenueMinorUnits: number;
    salesPageVisitors: number;
    frontEndBuyerCount: number;
    fireAppTrialsCount: number;
  },
  scope?: Pick<EventQueryOptions, "campaignIdsForAccount">
): Promise<TopKpiData> {
  const purchasedCount = current.frontEndBuyerCount;
  const fireAppTrialsCount = current.fireAppTrialsCount;
  const firePrice = productByKey(products, FIRE_APP_PRODUCT_KEY)?.price_amount ?? 0;
  const aovMinorUnits =
    purchasedCount > 0 ? current.oneTimeRevenueMinorUnits / purchasedCount : null;
  const revenuePerVisitorMinorUnits =
    current.salesPageVisitors > 0 ? current.oneTimeRevenueMinorUnits / current.salesPageVisitors : null;

  const window = previousPeriodWindow(period);
  const { since, until } = periodBounds(period);
  const newCustomersCount = await countNewCustomers(admin, since, until ?? undefined, utm, scope);

  const costDefaults = {
    subscriptionCollectedMinorUnits: null as number | null,
    subscriptionCollectedComparison: null as PeriodComparison | null,
    adSpendMinorUnits: null as number | null,
    adSpendComparison: null as PeriodComparison | null,
    adSpendAvailable: false,
    profitMinorUnits: null as number | null,
    profitComparison: null as PeriodComparison | null,
    profitMarginPercent: null as number | null,
    cacMinorUnits: null as number | null,
    cacComparison: null as PeriodComparison | null,
    newCustomersFromAds: null as number | null,
    newCustomersNotFromAds: null as number | null,
    costPerPaidVisitorMinorUnits: null as number | null,
    costPerVisitorBlendedMinorUnits: null as number | null,
    revenuePerCustomer30dMinorUnits: null as number | null,
  };

  if (!window) {
    return {
      purchasedCount,
      aovMinorUnits,
      aovComparison: null,
      revenuePerVisitorMinorUnits,
      revenuePerVisitorComparison: null,
      salesPageVisitors: current.salesPageVisitors,
      salesPageVisitorsComparison: null,
      newCustomersCount,
      newCustomersComparison: null,
      fireAppTrialsCount,
      fireAppTrialsComparison: null,
      fireAppTrialsStartedMinorUnits: fireAppTrialsCount * firePrice,
      fireAppTrialsTakeRatePercent: null,
      ...costDefaults,
    };
  }

  const [previousSales, previousVisitorIds, previousNewCustomers, previousOffer] = await Promise.all([
    aggregateProductSales(admin, window.start, utm, window.end, scope),
    fetchEventVisitorIds(admin, "page_view", {
      since: window.start,
      until: window.end,
      utm,
      pagePaths: SALES_PAGE_PATHS,
      campaignIdsForAccount: scope?.campaignIdsForAccount,
    }),
    countNewCustomers(admin, window.start, window.end, utm, scope),
    getOfferTakeStats(admin, window.start, utm, window.end, scope),
  ]);

  const previousOneTimeRevenue = summarizeOneTimeRevenue(previousSales, products);
  const previousPurchased = previousOffer.frontEndBuyers;
  const previousFireAppTrials = previousOffer.takersByKey[FIRE_APP_PRODUCT_KEY] ?? 0;
  const previousVisitors = new Set(previousVisitorIds).size;
  const previousAov = previousPurchased > 0 ? previousOneTimeRevenue.minorUnits / previousPurchased : 0;
  const previousRevenuePerVisitor =
    previousVisitors > 0 ? previousOneTimeRevenue.minorUnits / previousVisitors : 0;

  return {
    purchasedCount,
    aovMinorUnits,
    aovComparison:
      aovMinorUnits !== null ? computeComparison(aovMinorUnits, previousAov, window.days) : null,
    revenuePerVisitorMinorUnits,
    revenuePerVisitorComparison:
      revenuePerVisitorMinorUnits !== null
        ? computeComparison(revenuePerVisitorMinorUnits, previousRevenuePerVisitor, window.days)
        : null,
    salesPageVisitors: current.salesPageVisitors,
    salesPageVisitorsComparison: computeComparison(
      current.salesPageVisitors,
      previousVisitors,
      window.days
    ),
    newCustomersCount,
    newCustomersComparison: computeComparison(
      newCustomersCount,
      previousNewCustomers,
      window.days
    ),
    fireAppTrialsCount,
    fireAppTrialsComparison: computeComparison(
      fireAppTrialsCount,
      previousFireAppTrials,
      window.days
    ),
    fireAppTrialsStartedMinorUnits: fireAppTrialsCount * firePrice,
    fireAppTrialsTakeRatePercent: null,
    ...costDefaults,
  };
}

// ----------------------------------------------------------------------------
// Trends (DASH-UPGRADE-2B item 4) — weekly time series for the four chart
// cards. Deliberately its own fixed lookback window (TREND_WEEKS), not the
// period/traffic filters above — same reasoning as MRR/Fire App
// subscriptions already not respecting those: a trend chart needs more
// history than a "last 7 days" selection could ever show, and dummy mode
// already established the precedent of a section ignoring those filters
// on purpose (see dummy-data.ts's own header comment).
// ----------------------------------------------------------------------------

export type WeeklyPoint = {
  weekLabel: string;
  value: number;
};

export const TREND_WEEKS = 12;

type WeekBucket = { start: Date; end: Date; weekLabel: string };

function weekBuckets(weeks: number): WeekBucket[] {
  return reportingWeekBuckets(weeks);
}

function bucketWeeklyCounts(rows: { created_at: string }[], buckets: WeekBucket[]): WeeklyPoint[] {
  return buckets.map(({ start, end, weekLabel }) => {
    const startMs = start.getTime();
    const endMs = end.getTime();
    const value = rows.reduce((count, row) => {
      const t = new Date(row.created_at).getTime();
      return t >= startMs && t < endMs ? count + 1 : count;
    }, 0);
    return { weekLabel, value };
  });
}

/** First-time buyers per week (same definition as countNewCustomers). */
export async function getWeeklyNewCustomers(
  admin: SupabaseClient,
  weeks: number = TREND_WEEKS
): Promise<WeeklyPoint[]> {
  const buckets = weekBuckets(weeks);
  const firstPurchases = await loadFirstPurchasesInWindow(admin, buckets[0].start, undefined);
  return bucketWeeklyCounts(
    firstPurchases.map((row) => ({ created_at: row.created_at })),
    buckets
  );
}

/** @deprecated Use getWeeklyNewCustomers. */
export async function getWeeklyNewMembers(
  admin: SupabaseClient,
  weeks: number = TREND_WEEKS
): Promise<WeeklyPoint[]> {
  return getWeeklyNewCustomers(admin, weeks);
}

async function getWeeklyOneTimeRevenue(
  admin: SupabaseClient,
  products: ProductRow[],
  weeks: number = TREND_WEEKS
): Promise<WeeklyPoint[]> {
  const buckets = weekBuckets(weeks);
  const oneTimeIds = new Set(
    products.filter((p) => p.product_type === "one_time").map((p) => p.id)
  );
  if (oneTimeIds.size === 0) return buckets.map((b) => ({ weekLabel: b.weekLabel, value: 0 }));

  const oneTimeQuery = reportingFrom(admin, "purchases")
    .select("product_id, amount, created_at")
    .eq("status", "succeeded")
    .gte("created_at", buckets[0].start.toISOString());
  const { data, error } = await fetchPaged(oneTimeQuery, { pageSize: 1000, maxRows: 50000 });
  if (error) {
    console.error("Admin dashboard: failed to load weekly one-time revenue:", error.message);
    return buckets.map((b) => ({ weekLabel: b.weekLabel, value: 0 }));
  }

  return buckets.map(({ start, end, weekLabel }) => {
    const startMs = start.getTime();
    const endMs = end.getTime();
    let value = 0;
    for (const row of data ?? []) {
      if (!oneTimeIds.has(row.product_id as string)) continue;
      const t = new Date(row.created_at as string).getTime();
      if (t >= startMs && t < endMs) value += (row.amount as number) ?? 0;
    }
    return { weekLabel, value };
  });
}

async function getWeeklyCollectedRevenue(
  admin: SupabaseClient,
  products: ProductRow[],
  weeks: number = TREND_WEEKS
): Promise<WeeklyPoint[]> {
  const buckets = weekBuckets(weeks);
  const subscriptionIds = products
    .filter(
      (p) =>
        p.key === FIRE_APP_PRODUCT_KEY ||
        p.key === FIRE_APP_PRO_PRODUCT_KEY ||
        p.product_type === "subscription"
    )
    .map((p) => p.id);
  if (subscriptionIds.length === 0) {
    return buckets.map((b) => ({ weekLabel: b.weekLabel, value: 0 }));
  }

  const collectedQuery = reportingFrom(admin, "purchases")
    .select("amount, created_at")
    .eq("status", "succeeded")
    .in("product_id", subscriptionIds)
    .gt("amount", 0)
    .gte("created_at", buckets[0].start.toISOString());
  const { data, error } = await fetchPaged(collectedQuery, { pageSize: 1000, maxRows: 50000 });
  if (error) {
    console.error("Admin dashboard: failed to load weekly subscription collections:", error.message);
    return buckets.map((b) => ({ weekLabel: b.weekLabel, value: 0 }));
  }

  return buckets.map(({ start, end, weekLabel }) => {
    const startMs = start.getTime();
    const endMs = end.getTime();
    let value = 0;
    for (const row of data ?? []) {
      const t = new Date(row.created_at as string).getTime();
      if (t >= startMs && t < endMs) value += (row.amount as number) ?? 0;
    }
    return { weekLabel, value };
  });
}

/**
 * Weekly profit = one-time + subscription collected − ad spend that week.
 * Empty when cost tracking is unavailable.
 */
export async function getWeeklyProfit(
  admin: SupabaseClient,
  products: ProductRow[],
  weeks: number = TREND_WEEKS,
  costTrackingAvailable: boolean
): Promise<WeeklyPoint[]> {
  if (!costTrackingAvailable) return [];

  const [oneTime, collected, spend] = await Promise.all([
    getWeeklyOneTimeRevenue(admin, products, weeks),
    getWeeklyCollectedRevenue(admin, products, weeks),
    getWeeklyAdSpend(admin, weeks),
  ]);

  return oneTime.map((point, i) => ({
    weekLabel: point.weekLabel,
    value: point.value + (collected[i]?.value ?? 0) - (spend[i]?.value ?? 0),
  }));
}

/**
 * Honest simple payback curve when AOV + CAC are known: week 0 = AOV − CAC,
 * then each week adds ~(Fire price × trial→paid rate) / 4 — a rough monthly
 * subscription ARPU spread across four weeks. Not a real cohort curve.
 */
export function buildSimpleCumulativeProfitCurve(
  aovMinorUnits: number | null,
  cacMinorUnits: number | null,
  firePriceMinorUnits = 0,
  trialToPaidRate = 0.72
): WeeklyPoint[] {
  if (aovMinorUnits === null || cacMinorUnits === null) return [];
  const weeklyClimb = (firePriceMinorUnits * trialToPaidRate) / 4;
  let value = aovMinorUnits - cacMinorUnits;
  const points: WeeklyPoint[] = [];
  for (let week = 0; week <= 12; week++) {
    points.push({ weekLabel: `Wk ${week}`, value: Math.round(value) });
    value += weeklyClimb;
  }
  return points;
}

/** @deprecated Orders chart retired in V16 — kept for transitional imports. */
export async function getWeeklyOrders(
  admin: SupabaseClient,
  products: ProductRow[],
  weeks: number = TREND_WEEKS
): Promise<WeeklyPoint[]> {
  const buckets = weekBuckets(weeks);
  const frontendId = productByKey(products, FRONTEND_PRODUCT_KEY)?.id;
  if (!frontendId) return buckets.map((b) => ({ weekLabel: b.weekLabel, value: 0 }));

  const ordersQuery = reportingFrom(admin, "purchases")
    .select("created_at")
    .eq("product_id", frontendId)
    .eq("status", "succeeded")
    .gte("created_at", buckets[0].start.toISOString());
  const { data, error } = await fetchPaged(ordersQuery, { pageSize: 1000, maxRows: 20000 });
  if (error) {
    console.error("Admin dashboard: failed to load weekly orders:", error.message);
    return buckets.map((b) => ({ weekLabel: b.weekLabel, value: 0 }));
  }
  return bucketWeeklyCounts(data ?? [], buckets);
}

// DASH-UPGRADE-2B item 1: exported purely so dummy-data.ts's static weekly
// series can label their points with the exact same "12 weeks ending now"
// calendar labels Live's own weekly helpers produce.
export function weekLabels(weeks: number = TREND_WEEKS): string[] {
  return weekBuckets(weeks).map((b) => b.weekLabel);
}

export type TrendsData = {
  mrrWeekly: WeeklyPoint[];
  newCustomersWeekly: WeeklyPoint[];
  profitWeekly: WeeklyPoint[];
  // Average CUMULATIVE profit per customer since acquisition (Wk 0..12) —
  // minor units. Empty whenever costTrackingAvailable is false.
  cumulativeProfitPerCustomerWeekly: WeeklyPoint[];
  // True when ad spend exists (hasAdSpendInPeriod over the trend window
  // or any ad_spend row). Gates profitWeekly + the cumulative curve.
  costTrackingAvailable: boolean;
};

// ----------------------------------------------------------------------------
// Recent orders — the newest orders in the period, one entry per checkout
// session so a post-purchase upsell or the Fire App trial shows up as part
// of the same order it belongs to, not as a separate line.
//
// app/api/webhooks/stripe/route.ts (the main order) and
// app/api/upsell/accept/route.ts + app/api/checkout/plan-trial/route.ts
// (upsells and the trial) all deliberately reuse the ORIGINAL checkout
// session's id on every purchases row they insert — upsells/trial rows set
// stripe_checkout_session_id to the origin session, not to a session of
// their own — so grouping purchases by that single column already gets
// this right with no extra join needed.
// ----------------------------------------------------------------------------

export type RecentOrderLineItem = {
  name: string;
  amountMinorUnits: number;
  currency: string;
  isTrial: boolean;
};

export type RecentOrder = {
  orderKey: string;
  createdAt: string;
  customerEmail: string;
  lineItems: RecentOrderLineItem[];
  totalMinorUnits: number;
  currency: string;
  utmSource: string | null;
  utmCampaign: string | null;
};

const RECENT_ORDERS_LIMIT = 20;
// How many raw (ungrouped) purchase rows to scan before grouping and
// capping to the newest 20 orders. Generous relative to typical order
// size (1-4 line items) so the newest 20 orders are reliably captured
// even when interleaved with other customers' purchases in the same scan.
const RECENT_ORDERS_SCAN_LIMIT = 300;

export async function getRecentOrders(
  admin: SupabaseClient,
  products: ProductRow[],
  since: Date | null,
  utm: UtmFilter,
  until?: Date | null
): Promise<RecentOrder[]> {
  const byProductId = new Map(products.map((p) => [p.id, p]));

  // checkout_attribution carries the UTM columns and campaign IDs
  // tying checkout sessions to traffic sources — read it to (a) show
  // traffic source/campaign per order and (b) when a traffic filter is
  // active, decide which sessions qualify at all.
  const attrQuery = reportingFrom(
    admin,
    "checkout_attribution"
  )
    .select(
      "stripe_checkout_session_id, utm_source, utm_medium, utm_campaign, utm_term, utm_content, campaign_id, adset_id, ad_id, sales_page_version"
    )
    .order("created_at", { ascending: false });

  const { data: attrRows, error: attrError } = await fetchPaged(attrQuery, {
    pageSize: 1000,
    maxRows: 20000,
  });

  if (attrError) {
    console.error(
      "Admin dashboard: failed to load attribution for recent orders:",
      attrError.message
    );
  }

  const sessionAttribution = new Map<string, { source: string | null; campaign: string | null }>();
  const utmEligibleSessions = new Set<string>();

  for (const row of attrRows ?? []) {
    const sessionId = row.stripe_checkout_session_id as string;
    if (!sessionId) continue;

    sessionAttribution.set(sessionId, {
      source: (row.utm_source as string | null) ?? null,
      campaign: (row.utm_campaign as string | null) ?? null,
    });

    const campaignId = (row.campaign_id as string | null) ?? null;
    const adsetId = (row.adset_id as string | null) ?? null;
    const adId = (row.ad_id as string | null) ?? null;
    const spv = (row.sales_page_version as string | null) ?? DEFAULT_SALES_PAGE_VERSION_STAMP;

    const matches =
      columnMatchesUtmSource(row.utm_source as string | null, utm.source) &&
      (!utm.medium || row.utm_medium === utm.medium) &&
      (!utm.campaign ||
        (isMetaId(utm.campaign)
          ? campaignId === utm.campaign
          : (campaignId ?? row.utm_campaign) === utm.campaign)) &&
      (!utm.term ||
        (isMetaId(utm.term)
          ? adId === utm.term
          : (adId ?? row.utm_term) === utm.term)) &&
      (!utm.content ||
        (isMetaId(utm.content)
          ? adsetId === utm.content
          : (adsetId ?? row.utm_content) === utm.content)) &&
      (!utm.salesPage || spv === utm.salesPage);

    if (matches) {
      utmEligibleSessions.add(sessionId);
    }
  }

  if (utm.adAccount) {
    const campaignIds = await resolveCampaignIdsForAccount(admin, utm.adAccount);
    if (campaignIds !== null && campaignIds.length === 0) {
      utmEligibleSessions.clear();
    } else if (campaignIds !== null) {
      const campaignSet = new Set(campaignIds);
      for (const row of attrRows ?? []) {
        const sid = row.stripe_checkout_session_id as string;
        if (utmEligibleSessions.has(sid)) {
          if (!row.campaign_id || !campaignSet.has(row.campaign_id as string)) {
            utmEligibleSessions.delete(sid);
          }
        }
      }
    }
  }

  let purchasesQuery = reportingFrom(admin, "purchases")
    .select(
      "id, product_id, amount, currency, created_at, stripe_checkout_session_id, customer_id, products(name), customers(email)"
    )
    .eq("status", "succeeded")
    .order("created_at", { ascending: false })
    .limit(RECENT_ORDERS_SCAN_LIMIT);
  if (since) purchasesQuery = purchasesQuery.gte("created_at", since.toISOString());
  if (until) purchasesQuery = purchasesQuery.lt("created_at", until.toISOString());

  const { data: purchaseRows, error: purchasesError } = await purchasesQuery;
  if (purchasesError) {
    console.error("Admin dashboard: failed to load purchases for recent orders:", purchasesError.message);
    return [];
  }

  const utmActive = isUtmFilterActive(utm);

  type Accumulator = {
    orderKey: string;
    createdAt: string;
    customerEmail: string;
    lineItems: RecentOrderLineItem[];
    totalMinorUnits: number;
    currency: string;
  };

  const orders = new Map<string, Accumulator>();

  for (const row of purchaseRows ?? []) {
    const sessionId = row.stripe_checkout_session_id as string | null;

    // Can't confirm this row matches the traffic filter without a
    // purchase_completed event tying it to a session — exclude rather
    // than guess.
    if (utmActive && (!sessionId || !utmEligibleSessions.has(sessionId))) continue;

    // Falls back to the row's own id only for the (unexpected, given how
    // every write path today sets this) case of a null session id, so a
    // row is never silently dropped from the list.
    const orderKey = sessionId ?? `purchase:${row.id}`;
    const product = byProductId.get(row.product_id as string);

    const lineItem: RecentOrderLineItem = {
      name: product?.name ?? "Unknown product",
      amountMinorUnits: row.amount as number,
      currency: row.currency as string,
      isTrial: product?.product_type === "subscription",
    };

    const existing = orders.get(orderKey);
    if (existing) {
      existing.lineItems.push(lineItem);
      existing.totalMinorUnits += lineItem.amountMinorUnits;
      if ((row.created_at as string) < existing.createdAt) {
        existing.createdAt = row.created_at as string;
      }
    } else {
      const customer = row.customers as unknown as { email?: string } | null;
      orders.set(orderKey, {
        orderKey,
        createdAt: row.created_at as string,
        customerEmail: customer?.email ?? "Unknown",
        lineItems: [lineItem],
        totalMinorUnits: lineItem.amountMinorUnits,
        currency: lineItem.currency,
      });
    }
  }

  return [...orders.values()]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, RECENT_ORDERS_LIMIT)
    .map((order) => {
      const attribution = sessionAttribution.get(order.orderKey) ?? null;
      return {
        orderKey: order.orderKey,
        createdAt: order.createdAt,
        customerEmail: order.customerEmail,
        lineItems: order.lineItems,
        totalMinorUnits: order.totalMinorUnits,
        currency: order.currency,
        utmSource: attribution?.source ?? null,
        utmCampaign: attribution?.campaign ?? null,
      };
    });
}

// ----------------------------------------------------------------------------
// Fire App subscription economics. Snapshot counts (in trial / active /
// current MRR) come from Stripe. Period rates that need a conversion or
// MRR-movement ledger (trial → paid, churn %, MRR change breakdown) unlock
// only when that history exists — Live never invents them.
// ----------------------------------------------------------------------------

export type SubscriptionEconomics = {
  currency: string;
  error: string | null;
  priceMinorUnits: number;
  inTrialCount: number;
  inTrialPendingMinorUnits: number;
  activePayingCount: number;
  /** Active on Fire App ($9) vs Fire Pro ($19), from live Stripe price ids. */
  activeOnFireCount: number;
  activeOnProCount: number;
  proShareOfPayingPercent: number | null;
  currentMrrMinorUnits: number;
  arpuMinorUnits: number | null;
  projectedMrrMinorUnits: number;
  projectedExtraMinorUnits: number;
  /** True until trial → paid rate exists — projection assumes 100% convert. */
  projectedAssumesAllConvert: boolean;
  trialToPaid: {
    unlocked: boolean;
    unlockLabel: string;
    ratePercent: number | null;
    convertedCount: number | null;
    endedCount: number | null;
    wonMinorUnits: number | null;
    comparison: PeriodComparison | null;
  };
  churn: {
    rateUnlocked: boolean;
    unlockLabel: string;
    ratePercent: number | null;
    comparison: PeriodComparison | null;
    cancelledCount: number;
    failedPaymentCount: number;
    lostMinorUnits: number;
  };
  mrrChange: {
    unlocked: boolean;
    unlockLabel: string;
    netMinorUnits: number | null;
    newMinorUnits: number | null;
    upgradesMinorUnits: number | null;
    upgradesCount: number | null;
    downgradesMinorUnits: number | null;
    cancelledMinorUnits: number | null;
  };
};

const TRIAL_TO_PAID_UNLOCK = "unlocks when the first trials end";
const CHURN_RATE_UNLOCK = "unlocks after a full month of paying life";
const MRR_CHANGE_UNLOCK = "unlocks when MRR movement history is available";

function emptySubscriptionEconomics(
  currency: string,
  error: string | null,
  priceMinorUnits = 0
): SubscriptionEconomics {
  return {
    currency,
    error,
    priceMinorUnits,
    inTrialCount: 0,
    inTrialPendingMinorUnits: 0,
    activePayingCount: 0,
    activeOnFireCount: 0,
    activeOnProCount: 0,
    proShareOfPayingPercent: null,
    currentMrrMinorUnits: 0,
    arpuMinorUnits: null,
    projectedMrrMinorUnits: 0,
    projectedExtraMinorUnits: 0,
    projectedAssumesAllConvert: true,
    trialToPaid: {
      unlocked: false,
      unlockLabel: TRIAL_TO_PAID_UNLOCK,
      ratePercent: null,
      convertedCount: null,
      endedCount: null,
      wonMinorUnits: null,
      comparison: null,
    },
    churn: {
      rateUnlocked: false,
      unlockLabel: CHURN_RATE_UNLOCK,
      ratePercent: null,
      comparison: null,
      cancelledCount: 0,
      failedPaymentCount: 0,
      lostMinorUnits: 0,
    },
    mrrChange: {
      unlocked: false,
      unlockLabel: MRR_CHANGE_UNLOCK,
      netMinorUnits: null,
      newMinorUnits: null,
      upgradesMinorUnits: null,
      upgradesCount: null,
      downgradesMinorUnits: null,
      cancelledMinorUnits: null,
    },
  };
}

export async function getSubscriptionEconomics(
  admin: SupabaseClient,
  products: ProductRow[],
  since: Date | null,
  until?: Date | null
): Promise<SubscriptionEconomics> {
  const fireProduct = productByKey(products, FIRE_APP_PRODUCT_KEY) ?? null;
  const proProduct = productByKey(products, FIRE_APP_PRO_PRODUCT_KEY) ?? null;

  if (!fireProduct) {
    return emptySubscriptionEconomics(
      "usd",
      "No monthly plan product found.",
      0
    );
  }

  const firePrice = fireProduct.price_amount;
  const proPrice = proProduct?.price_amount ?? firePrice;

  try {
    const firePriceId = fireProduct.stripe_default_price_id;
    const proPriceId = proProduct?.stripe_default_price_id ?? null;

    const [trialing, activeFire, activePro] = await Promise.all([
      listAllSubscriptions({ price: firePriceId, status: "trialing" }),
      listAllSubscriptions({ price: firePriceId, status: "active" }),
      proPriceId
        ? listAllSubscriptions({ price: proPriceId, status: "active" })
        : Promise.resolve([] as Stripe.Subscription[]),
    ]);

    const inTrialCount = trialing.length;
    const activeOnFireCount = activeFire.length;
    const activeOnProCount = activePro.length;
    const activePayingCount = activeOnFireCount + activeOnProCount;
    const currentMrrMinorUnits =
      activeOnFireCount * firePrice + activeOnProCount * proPrice;

    // Churn counts (cancelled / failed) are available from fire_subscriptions
    // + webhook events until the subscription_events ledger covers the
    // period. The churn % still needs paying-at-period-start — leave locked.
    const [legacyCancelledCount, legacyFailedPaymentCount, ledgerCovers] =
      await Promise.all([
        countFireSubscriptionsCanceled(admin, since, until),
        countFailedPayments(admin, since, until),
        subscriptionLedgerCoversPeriod(admin, since),
      ]);

    let cancelledCount = legacyCancelledCount;
    let failedPaymentCount = legacyFailedPaymentCount;
    let lostMinorUnits = cancelledCount * firePrice;

    let trialToPaid: SubscriptionEconomics["trialToPaid"] = {
      unlocked: false,
      unlockLabel: TRIAL_TO_PAID_UNLOCK,
      ratePercent: null,
      convertedCount: null,
      endedCount: null,
      wonMinorUnits: null,
      comparison: null,
    };

    let mrrChange: SubscriptionEconomics["mrrChange"] = {
      unlocked: false,
      unlockLabel: MRR_CHANGE_UNLOCK,
      netMinorUnits: null,
      newMinorUnits: null,
      upgradesMinorUnits: null,
      upgradesCount: null,
      downgradesMinorUnits: null,
      cancelledMinorUnits: null,
    };

    // Period figures from the ledger only when it covers the whole window —
    // never a partial young ledger that would under-count.
    if (ledgerCovers) {
      const events = await listSubscriptionEventsInPeriod(admin, since, undefined, until);
      const converted = events.filter((e) => e.event_type === "trial_converted");
      const cancelled = events.filter((e) => e.event_type === "cancellation");
      const failed = events.filter((e) => e.event_type === "payment_failed");
      const upgrades = events.filter((e) => e.event_type === "upgrade");
      const downgrades = events.filter((e) => e.event_type === "downgrade");

      cancelledCount = cancelled.length;
      failedPaymentCount = failed.length;
      lostMinorUnits = cancelled.reduce(
        (s, e) => s + Math.abs(eventMrrDelta(e)),
        0
      );

      const trialEndedFromCancel = cancelled.filter(
        (e) => e.details?.was_trialing === true
      ).length;
      const endedCount = converted.length + trialEndedFromCancel;
      const wonMinorUnits = converted.reduce((s, e) => s + eventMrrDelta(e), 0);
      if (endedCount > 0) {
        trialToPaid = {
          unlocked: true,
          unlockLabel: TRIAL_TO_PAID_UNLOCK,
          ratePercent: (converted.length / endedCount) * 100,
          convertedCount: converted.length,
          endedCount,
          wonMinorUnits,
          comparison: null,
        };
      }

      const newMinorUnits = wonMinorUnits;
      const upgradesMinorUnits = upgrades.reduce((s, e) => s + eventMrrDelta(e), 0);
      const downgradesMinorUnits = Math.abs(
        downgrades.reduce((s, e) => s + eventMrrDelta(e), 0)
      );
      const cancelledMinorUnits = lostMinorUnits;
      const netMinorUnits =
        newMinorUnits + upgradesMinorUnits - downgradesMinorUnits - cancelledMinorUnits;

      mrrChange = {
        unlocked: true,
        unlockLabel: MRR_CHANGE_UNLOCK,
        netMinorUnits,
        newMinorUnits,
        upgradesMinorUnits,
        upgradesCount: upgrades.length,
        downgradesMinorUnits,
        cancelledMinorUnits,
      };
    }

    // Projection: use ledger trial→paid rate when unlocked; else assume 100%.
    const trialRate =
      trialToPaid.unlocked && trialToPaid.ratePercent !== null
        ? trialToPaid.ratePercent / 100
        : 1;
    const projectedExtraMinorUnits = Math.round(inTrialCount * firePrice * trialRate);
    const projectedMrrMinorUnits = currentMrrMinorUnits + projectedExtraMinorUnits;

    return {
      currency: fireProduct.currency,
      error: null,
      priceMinorUnits: firePrice,
      inTrialCount,
      inTrialPendingMinorUnits: inTrialCount * firePrice,
      activePayingCount,
      activeOnFireCount,
      activeOnProCount,
      proShareOfPayingPercent:
        activePayingCount > 0 ? (activeOnProCount / activePayingCount) * 100 : null,
      currentMrrMinorUnits,
      arpuMinorUnits: activePayingCount > 0 ? currentMrrMinorUnits / activePayingCount : null,
      projectedMrrMinorUnits,
      projectedExtraMinorUnits,
      projectedAssumesAllConvert: !(
        trialToPaid.unlocked && trialToPaid.ratePercent !== null
      ),
      trialToPaid,
      churn: {
        rateUnlocked: false,
        unlockLabel: CHURN_RATE_UNLOCK,
        ratePercent: null,
        comparison: null,
        cancelledCount,
        failedPaymentCount,
        lostMinorUnits,
      },
      mrrChange,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error(
      "Admin dashboard: failed to load live Fire App subscription data from Stripe:",
      message
    );
    return emptySubscriptionEconomics(
      fireProduct.currency,
      "Couldn't load live subscription data from Stripe just now.",
      firePrice
    );
  }
}

async function countFireSubscriptionsCanceled(
  admin: SupabaseClient,
  since: Date | null,
  until?: Date | null
): Promise<number> {
  let query = reportingFrom(admin, "fire_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("status", "canceled");
  if (since) query = query.gte("updated_at", since.toISOString());
  if (until) query = query.lt("updated_at", until.toISOString());
  const { count, error } = await query;
  if (error) {
    console.error("Admin dashboard: failed to count cancelled subscriptions:", error.message);
    return 0;
  }
  return count ?? 0;
}

async function countFailedPayments(admin: SupabaseClient, since: Date | null, until?: Date | null): Promise<number> {
  // Prefer a dedicated event if webhooks ever emit one; otherwise past_due
  // rows updated in the window are the closest stored signal.
  const eventCount = await countEvents(admin, "subscription_payment_failed", {
    since,
    until: until ?? undefined,
    utm: EMPTY_UTM_FILTER,
  });
  if (eventCount > 0) return eventCount;

  let query = reportingFrom(admin, "fire_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("status", "past_due");
  if (since) query = query.gte("updated_at", since.toISOString());
  if (until) query = query.lt("updated_at", until.toISOString());
  const { count, error } = await query;
  if (error) {
    console.error("Admin dashboard: failed to count failed-payment subscriptions:", error.message);
    return 0;
  }
  return count ?? 0;
}

async function listAllSubscriptions(
  params: Stripe.SubscriptionListParams
): Promise<Stripe.Subscription[]> {
  const results: Stripe.Subscription[] = [];
  let startingAfter: string | undefined;

  // Safety cap, not an expected limit: this business has a handful of
  // subscribers today. 20 pages of 100 (2,000 subscriptions) is far more
  // headroom than needed and stops a runaway loop from paging forever.
  for (let page = 0; page < 20; page++) {
    const response = await stripe.subscriptions.list({
      ...params,
      limit: 100,
      starting_after: startingAfter,
    });
    results.push(...response.data);
    if (!response.has_more) break;
    startingAfter = response.data[response.data.length - 1]?.id;
  }

  if (includeTestRows()) return results;
  return results.filter(
    (sub) => !stripeMetadataIsTest(sub.metadata ?? null)
  );
}

// ----------------------------------------------------------------------------
// The one shape every /admin section reads from (DASH-UPGRADE-1C item 1).
// lib/admin/dashboard-data.ts's getDashboardData() is the single accessor
// that returns one of these — built for real from this module in Live
// mode, or read straight out of lib/admin/dummy-data.ts's static dataset
// in Dummy mode. app/admin/page.tsx never calls a live-data function or
// the dummy module directly; it only ever holds one `DashboardData` and
// passes pieces of it to each section component, so no section can drift
// out of sync with the toggle.
// ----------------------------------------------------------------------------

export type DashboardData = {
  mode: "live" | "dummy";
  periodText: string;
  facets: DashboardFacets;
  oneTimeRevenue: OneTimeRevenue;
  oneTimeRevenueComparison: PeriodComparison | null;
  kpis: TopKpiData;
  subscriptions: SubscriptionEconomics;
  // A dummy-mode-only synthetic comparison for the MRR card — see
  // lib/admin/dummy-data.ts. Always null in Live mode: no historical MRR
  // snapshot is stored anywhere to compare against (flagged in the
  // DASH-UPGRADE-1C report, not approximated).
  mrrComparison: PeriodComparison | null;
  funnel: FunnelResult;
  byAdAccount: MoneyBreakdownResult;
  byTrafficSource: MoneyBreakdownResult;
  adSpendAvailable: boolean;
  moneyMap: MoneyMapRow[];
  offerCards: OfferPerformanceCard[];
  offerFlows: OfferFlowPerformance[];
  bumps: BumpStat[];
  upsells: UpsellStat[];
  recentOrders: RecentOrder[];
  trends: TrendsData;
  customerValue: CustomerValueMetrics;
};
