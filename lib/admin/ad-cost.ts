import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchPaged } from "@/lib/supabase/paged-query";
import { reportingWeekBuckets, zonedDateStamp, zonedDayStart } from "./period";
import { isMetaId } from "./meta-id";
import { getActiveSalesPageVersionForDate, SALES_PAGE_PATHS } from "@/lib/sales-pages/versions";

/** Shown on every ad-spend-dependent figure until `ad_spend` has rows. */
export const AD_SPEND_UNLOCK_LABEL = "No ad numbers yet";

export type AdAccountFacet = {
  accountId: string;
  displayName: string;
  timezoneName: string | null;
  currency: string | null;
};

export type AdSpendNameFilter = {
  campaign: string | null;
  /** utm_content — Ad set */
  content: string | null;
  /** utm_term — Ad */
  term: string | null;
  adAccount: string | null;
  salesPage?: string | null;
  includeTest?: boolean;
};

/** Meta Insights `spend` is dollars; dashboard money is minor units. */
function dollarsToMinor(spend: number): number {
  return Math.round(spend * 100);
}

function dateString(d: Date): string {
  return zonedDateStamp(d);
}

async function sumAllocatedAdSpendFallback(
  admin: SupabaseClient,
  since: Date | null,
  until: Date | undefined,
  filter: AdSpendNameFilter
): Promise<number> {
  let query = admin.from("ad_spend").select("date, ad_id, spend");
  if (since) query = query.gte("date", dateString(since));
  if (until) query = query.lt("date", dateString(until));
  if (filter.adAccount) query = query.eq("ad_account_id", filter.adAccount);
  if (filter.campaign) {
    if (isMetaId(filter.campaign)) query = query.eq("campaign_id", filter.campaign);
    else query = query.eq("campaign_name", filter.campaign);
  }
  if (filter.content) {
    if (isMetaId(filter.content)) query = query.eq("adset_id", filter.content);
    else query = query.eq("adset_name", filter.content);
  }
  if (filter.term) {
    if (isMetaId(filter.term)) query = query.eq("ad_id", filter.term);
    else query = query.eq("ad_name", filter.term);
  }

  const { data: spendRows, error } = await fetchPaged(query, { pageSize: 1000, maxRows: 50000 });
  if (error || !spendRows || spendRows.length === 0) return 0;

  const adIds = [...new Set(spendRows.map((r) => r.ad_id as string).filter(Boolean))];
  if (adIds.length === 0) {
    let total = 0;
    for (const r of spendRows) {
      if (getActiveSalesPageVersionForDate(r.date as string) === filter.salesPage) {
        total += Number(r.spend) || 0;
      }
    }
    return dollarsToMinor(total);
  }

  let eventsQuery = admin
    .from("events")
    .select("created_at, ad_id, visitor_id, sales_page_version")
    .eq("event_name", "page_view")
    .in("page_path", [...SALES_PAGE_PATHS])
    .in("ad_id", adIds);
  if (since) eventsQuery = eventsQuery.gte("created_at", since.toISOString());
  if (until) eventsQuery = eventsQuery.lt("created_at", until.toISOString());
  if (!filter.includeTest) eventsQuery = eventsQuery.eq("is_test", false);

  const { data: eventRows } = await fetchPaged(eventsQuery, { pageSize: 1000, maxRows: 50000 });

  const visitorsByDateAdSpv = new Map<string, Set<string>>();
  const visitorsByDateAd = new Map<string, Set<string>>();

  for (const ev of eventRows ?? []) {
    const d = zonedDateStamp(new Date(ev.created_at as string));
    const adId = ev.ad_id as string;
    const vid = ev.visitor_id as string;
    const spv = (ev.sales_page_version as string) || "main-product:v1";
    if (!adId || !vid) continue;

    const keyDateAd = `${d}:${adId}`;
    let setDateAd = visitorsByDateAd.get(keyDateAd);
    if (!setDateAd) {
      setDateAd = new Set();
      visitorsByDateAd.set(keyDateAd, setDateAd);
    }
    setDateAd.add(vid);

    const keySpv = `${d}:${adId}:${spv}`;
    let setSpv = visitorsByDateAdSpv.get(keySpv);
    if (!setSpv) {
      setSpv = new Set();
      visitorsByDateAdSpv.set(keySpv, setSpv);
    }
    setSpv.add(vid);
  }

  let allocatedDollars = 0;
  for (const r of spendRows) {
    const d = r.date as string;
    const adId = r.ad_id as string;
    const spend = Number(r.spend) || 0;
    const totalSet = visitorsByDateAd.get(`${d}:${adId}`);
    const totalVisitors = totalSet ? totalSet.size : 0;

    if (totalVisitors > 0) {
      const spvSet = visitorsByDateAdSpv.get(`${d}:${adId}:${filter.salesPage}`);
      const spvVisitors = spvSet ? spvSet.size : 0;
      allocatedDollars += spend * (spvVisitors / totalVisitors);
    } else {
      if (getActiveSalesPageVersionForDate(d) === filter.salesPage) {
        allocatedDollars += spend;
      }
    }
  }
  return dollarsToMinor(allocatedDollars);
}

/**
 * Sum `ad_spend.spend` for [since, until) with optional account / name / sales-page
 * filters. When salesPage is selected, spend is allocated across versions in proportion
 * to distinct ad visitors who saw each version (or active version on that day if no visitors).
 */
export async function sumAdSpendMinorUnits(
  admin: SupabaseClient,
  since: Date | null,
  until: Date | undefined,
  filter: AdSpendNameFilter
): Promise<number> {
  if (filter.salesPage) {
    const { data, error } = await admin.rpc("admin_sum_allocated_ad_spend", {
      p_since: since?.toISOString() ?? null,
      p_until: until?.toISOString() ?? null,
      p_sales_page: filter.salesPage,
      p_include_test: filter.includeTest ?? false,
      p_ad_account_id: filter.adAccount ?? null,
      p_campaign: filter.campaign ?? null,
      p_adset: filter.content ?? null,
      p_ad: filter.term ?? null,
    });
    if (!error && data !== null) {
      return dollarsToMinor(Number(data) || 0);
    }
    return sumAllocatedAdSpendFallback(admin, since, until, filter);
  }

  let query = admin.from("ad_spend").select("spend");
  if (since) query = query.gte("date", dateString(since));
  if (until) query = query.lt("date", dateString(until));
  if (filter.adAccount) query = query.eq("ad_account_id", filter.adAccount);
  if (filter.campaign) {
    if (isMetaId(filter.campaign)) {
      query = query.eq("campaign_id", filter.campaign);
    } else {
      query = query.eq("campaign_name", filter.campaign);
    }
  }
  if (filter.content) {
    if (isMetaId(filter.content)) {
      query = query.eq("adset_id", filter.content);
    } else {
      query = query.eq("adset_name", filter.content);
    }
  }
  if (filter.term) {
    if (isMetaId(filter.term)) {
      query = query.eq("ad_id", filter.term);
    } else {
      query = query.eq("ad_name", filter.term);
    }
  }

  const { data, error } = await fetchPaged(query, { pageSize: 1000, maxRows: 50000 });
  if (error) {
    console.error("Admin dashboard: failed to sum ad spend:", error.message);
    return 0;
  }

  let dollars = 0;
  for (const row of data ?? []) {
    dollars += Number(row.spend) || 0;
  }
  return dollarsToMinor(dollars);
}

/** True when any `ad_spend` row exists in the window (ignores dimension filters). */
export async function hasAdSpendInPeriod(
  admin: SupabaseClient,
  since: Date | null,
  until?: Date
): Promise<boolean> {
  let query = admin.from("ad_spend").select("id", { count: "exact", head: true });
  if (since) query = query.gte("date", dateString(since));
  if (until) query = query.lt("date", dateString(until));

  const { count, error } = await query;
  if (error) {
    console.error("Admin dashboard: failed to probe ad_spend:", error.message);
    return false;
  }
  return (count ?? 0) > 0;
}

export async function listAdAccountFacets(admin: SupabaseClient): Promise<AdAccountFacet[]> {
  const { data, error } = await admin
    .from("ad_accounts")
    .select("account_id, display_name, timezone_name, currency")
    .order("display_name", { ascending: true })
    .limit(500);
  if (error) {
    console.error("Admin dashboard: failed to load ad_accounts:", error.message);
    return [];
  }

  // Only offer accounts that already have spend rows — until then the
  // dropdown is All-only (V16 filter wiring).
  const spendAccountsQuery = admin
    .from("ad_spend")
    .select("ad_account_id");
  const { data: spendAccounts, error: spendError } = await fetchPaged(spendAccountsQuery, {
    pageSize: 1000,
    maxRows: 5000,
  });
  if (spendError) {
    console.error("Admin dashboard: failed to load spend account ids:", spendError.message);
    return [];
  }
  const withSpend = new Set(
    (spendAccounts ?? []).map((r) => r.ad_account_id as string).filter(Boolean)
  );

  return (data ?? [])
    .filter((row) => withSpend.has(row.account_id as string))
    .map((row) => ({
      accountId: row.account_id as string,
      displayName: (row.display_name as string | null)?.trim() || (row.account_id as string),
      timezoneName: (row.timezone_name as string | null)?.trim() || null,
      currency: (row.currency as string | null)?.trim() || null,
    }));
}

/** campaign_id → ad_account_id from ad_campaigns lookup table, falling back to ad_spend. */
export async function mapCampaignIdsToAccounts(
  admin: SupabaseClient
): Promise<Map<string, string>> {
  const map = new Map<string, string>();

  // 1. Primary: ad_campaigns lookup table (populated on every cron run regardless of spend)
  try {
    const campQuery = admin
      .from("ad_campaigns")
      .select("campaign_id, ad_account_id");
    const { data: campaigns, error: campError } = await fetchPaged(campQuery, {
      pageSize: 1000,
      maxRows: 20000,
    });
    if (!campError && campaigns) {
      for (const row of campaigns as Record<string, unknown>[]) {
        const campaignId = row.campaign_id as string | null;
        const accountId = row.ad_account_id as string | null;
        if (campaignId && accountId) map.set(campaignId, accountId);
      }
    }
  } catch {
    // Graceful fallback if ad_campaigns table has not been created yet
  }

  // 2. Fallback: ad_spend table for any campaign not already in ad_campaigns
  const spendCampQuery = admin
    .from("ad_spend")
    .select("campaign_id, ad_account_id");
  const { data, error } = await fetchPaged(spendCampQuery, {
    pageSize: 1000,
    maxRows: 20000,
  });
  if (error) {
    if (map.size === 0) {
      console.error("Admin dashboard: failed to map campaigns to accounts:", error.message);
    }
    return map;
  }
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const campaignId = row.campaign_id as string | null;
    const accountId = row.ad_account_id as string | null;
    if (campaignId && accountId && !map.has(campaignId)) {
      map.set(campaignId, accountId);
    }
  }
  return map;
}

async function sumAllocatedAdSpendByAccountFallback(
  admin: SupabaseClient,
  since: Date | null,
  until: Date | undefined,
  filter: Pick<AdSpendNameFilter, "campaign" | "content" | "term" | "salesPage" | "includeTest">
): Promise<Map<string, number>> {
  let query = admin.from("ad_spend").select("date, ad_account_id, ad_id, spend");
  if (since) query = query.gte("date", dateString(since));
  if (until) query = query.lt("date", dateString(until));
  if (filter.campaign) {
    if (isMetaId(filter.campaign)) query = query.eq("campaign_id", filter.campaign);
    else query = query.eq("campaign_name", filter.campaign);
  }
  if (filter.content) {
    if (isMetaId(filter.content)) query = query.eq("adset_id", filter.content);
    else query = query.eq("adset_name", filter.content);
  }
  if (filter.term) {
    if (isMetaId(filter.term)) query = query.eq("ad_id", filter.term);
    else query = query.eq("ad_name", filter.term);
  }

  const { data: spendRows, error } = await fetchPaged(query, { pageSize: 1000, maxRows: 50000 });
  const byAccount = new Map<string, number>();
  if (error || !spendRows || spendRows.length === 0) return byAccount;

  const adIds = [...new Set(spendRows.map((r) => r.ad_id as string).filter(Boolean))];
  const visitorsByDateAdSpv = new Map<string, Set<string>>();
  const visitorsByDateAd = new Map<string, Set<string>>();

  if (adIds.length > 0) {
    let eventsQuery = admin
      .from("events")
      .select("created_at, ad_id, visitor_id, sales_page_version")
      .eq("event_name", "page_view")
      .in("page_path", [...SALES_PAGE_PATHS])
      .in("ad_id", adIds);
    if (since) eventsQuery = eventsQuery.gte("created_at", since.toISOString());
    if (until) eventsQuery = eventsQuery.lt("created_at", until.toISOString());
    if (!filter.includeTest) eventsQuery = eventsQuery.eq("is_test", false);

    const { data: eventRows } = await fetchPaged(eventsQuery, { pageSize: 1000, maxRows: 50000 });

    for (const ev of eventRows ?? []) {
      const d = zonedDateStamp(new Date(ev.created_at as string));
      const adId = ev.ad_id as string;
      const vid = ev.visitor_id as string;
      const spv = (ev.sales_page_version as string) || "main-product:v1";
      if (!adId || !vid) continue;

      const keyDateAd = `${d}:${adId}`;
      let setDateAd = visitorsByDateAd.get(keyDateAd);
      if (!setDateAd) {
        setDateAd = new Set();
        visitorsByDateAd.set(keyDateAd, setDateAd);
      }
      setDateAd.add(vid);

      const keySpv = `${d}:${adId}:${spv}`;
      let setSpv = visitorsByDateAdSpv.get(keySpv);
      if (!setSpv) {
        setSpv = new Set();
        visitorsByDateAdSpv.set(keySpv, setSpv);
      }
      setSpv.add(vid);
    }
  }

  for (const r of spendRows) {
    const accId = r.ad_account_id as string;
    if (!accId) continue;
    const d = r.date as string;
    const adId = r.ad_id as string;
    const spend = Number(r.spend) || 0;
    const totalSet = visitorsByDateAd.get(`${d}:${adId}`);
    const totalVisitors = totalSet ? totalSet.size : 0;

    let allocated = 0;
    if (totalVisitors > 0) {
      const spvSet = visitorsByDateAdSpv.get(`${d}:${adId}:${filter.salesPage}`);
      const spvVisitors = spvSet ? spvSet.size : 0;
      allocated = spend * (spvVisitors / totalVisitors);
    } else {
      if (getActiveSalesPageVersionForDate(d) === filter.salesPage) {
        allocated = spend;
      }
    }
    byAccount.set(accId, (byAccount.get(accId) ?? 0) + dollarsToMinor(allocated));
  }
  return byAccount;
}

export async function sumAdSpendByAccount(
  admin: SupabaseClient,
  since: Date | null,
  until: Date | undefined,
  filter: Pick<AdSpendNameFilter, "campaign" | "content" | "term" | "salesPage" | "includeTest">
): Promise<Map<string, number>> {
  if (filter.salesPage) {
    const { data, error } = await admin.rpc("admin_sum_allocated_ad_spend_by_account", {
      p_since: since?.toISOString() ?? null,
      p_until: until?.toISOString() ?? null,
      p_sales_page: filter.salesPage,
      p_include_test: filter.includeTest ?? false,
      p_campaign: filter.campaign ?? null,
      p_adset: filter.content ?? null,
      p_ad: filter.term ?? null,
    });
    if (!error && Array.isArray(data)) {
      const byAccount = new Map<string, number>();
      for (const row of data as { ad_account_id: string; spend: number }[]) {
        if (row.ad_account_id) {
          byAccount.set(
            row.ad_account_id,
            (byAccount.get(row.ad_account_id) ?? 0) + dollarsToMinor(Number(row.spend) || 0)
          );
        }
      }
      return byAccount;
    }
    return sumAllocatedAdSpendByAccountFallback(admin, since, until, filter);
  }

  let query = admin.from("ad_spend").select("ad_account_id, spend");
  if (since) query = query.gte("date", dateString(since));
  if (until) query = query.lt("date", dateString(until));
  if (filter.campaign) {
    if (isMetaId(filter.campaign)) {
      query = query.eq("campaign_id", filter.campaign);
    } else {
      query = query.eq("campaign_name", filter.campaign);
    }
  }
  if (filter.content) {
    if (isMetaId(filter.content)) {
      query = query.eq("adset_id", filter.content);
    } else {
      query = query.eq("adset_name", filter.content);
    }
  }
  if (filter.term) {
    if (isMetaId(filter.term)) {
      query = query.eq("ad_id", filter.term);
    } else {
      query = query.eq("ad_name", filter.term);
    }
  }

  const { data, error } = await fetchPaged(query, { pageSize: 1000, maxRows: 50000 });
  if (error) {
    console.error("Admin dashboard: failed to sum ad spend by account:", error.message);
    return new Map();
  }

  const byAccount = new Map<string, number>();
  for (const row of data ?? []) {
    const id = row.ad_account_id as string;
    byAccount.set(id, (byAccount.get(id) ?? 0) + dollarsToMinor(Number(row.spend) || 0));
  }
  return byAccount;
}

/** Resolve Meta campaign_ids that belong to a filter's ad account. null = no filter. */
export async function resolveCampaignIdsForAccount(
  admin: SupabaseClient,
  adAccount: string | null
): Promise<string[] | null> {
  if (!adAccount) return null;
  const map = await mapCampaignIdsToAccounts(admin);
  const ids = [...map.entries()]
    .filter(([, accountId]) => accountId === adAccount)
    .map(([campaignId]) => campaignId);
  return ids;
}

/** Weekly ad spend totals (minor units) for the last `weeks` weeks. */
export async function getWeeklyAdSpend(
  admin: SupabaseClient,
  weeks: number
): Promise<{ weekLabel: string; value: number; start: Date; end: Date }[]> {
  const buckets = reportingWeekBuckets(weeks).map((bucket) => ({
    ...bucket,
    value: 0,
  }));

  const spendQuery = admin
    .from("ad_spend")
    .select("date, spend")
    .gte("date", dateString(buckets[0].start));
  const { data, error } = await fetchPaged(spendQuery, { pageSize: 1000, maxRows: 50000 });
  if (error) {
    console.error("Admin dashboard: failed to load weekly ad spend:", error.message);
    return buckets;
  }

  for (const row of data ?? []) {
    const t = zonedDayStart(row.date as string).getTime();
    const minor = dollarsToMinor(Number(row.spend) || 0);
    for (const bucket of buckets) {
      if (t >= bucket.start.getTime() && t < bucket.end.getTime()) {
        bucket.value += minor;
        break;
      }
    }
  }
  return buckets;
}
