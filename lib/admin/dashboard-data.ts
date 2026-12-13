import { FIRE_APP_PRODUCT_KEY } from "@/lib/checkout/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { includeTestRows } from "./include-test-server";
import {
  hasAdSpendInPeriod,
  listAdAccountFacets,
  mapCampaignIdsToAccounts,
  sumAdSpendByAccount,
  sumAdSpendMinorUnits,
  type AdSpendNameFilter,
} from "./ad-cost";
import {
  periodBounds,
  periodLabel,
  previousPeriodWindow,
  reportingWeekBuckets,
} from "./period";
import { getAttributedRevenueRows } from "./revenue-query";
import {
  aggregateProductSales,
  applyUtmEq,
  attachFunnelCost,
  attachFunnelWorth,
  buildMoneyMap,
  buildOfferPerformanceCards,
  buildSimpleCumulativeProfitCurve,
  computeComparison,
  countNewCustomersBySource,
  countNewCustomersFromAds,
  countPaidSalesPageVisitors,
  countPaidVisitorsBySource,
  getBumpPerformance,
  getCustomerValueMetrics,
  getFireSubscriptionCollectedRevenue,
  getFunnel,
  getFunnelBySourceWithRevenue,
  getOfferFlowsPerformance,
  getOfferTakeStats,
  getOneTimeRevenueComparison,
  getRecentOrders,
  getSubscriptionEconomics,
  getTopKpis,
  getUpsellPerformance,
  getWeeklyNewCustomers,
  getWeeklyProfit,
  listDashboardFacets,
  listProducts,
  NONE_SOURCE_LABEL,
  NOT_FROM_ADS_LABEL,
  resolveCampaignIdsForAccount,
  SALES_PAGE_PATHS,
  summarizeOneTimeRevenue,
  TREND_WEEKS,
  type DashboardData,
  type MoneyBreakdownResult,
  type MoneyBreakdownRow,
  type PeriodKey,
  type PeriodSelection,
  type ProductRow,
  type TrendsData,
  type UtmFilter,
} from "./metrics";
import {
  normalizeAdminDataMode,
  type AdminDataMode,
} from "./data-mode";
import { getDummyDashboardData } from "./dummy-data";
import { reportingFrom, runWithIncludeTest } from "./include-test-server";
import { fetchPaged } from "@/lib/supabase/paged-query";

export type DashboardMode = AdminDataMode;

/** Param-only normalizer. Prefer resolveAdminDataMode() on admin pages. */
export function normalizeDashboardMode(value: string | undefined): DashboardMode {
  return normalizeAdminDataMode(value);
}

function toAdSpendFilter(utm: UtmFilter): AdSpendNameFilter {
  return {
    campaign: utm.campaign,
    content: utm.content,
    term: utm.term,
    adAccount: utm.adAccount,
    salesPage: utm.salesPage,
    includeTest: includeTestRows(),
  };
}

type AdminClient = ReturnType<typeof createAdminClient>;

/**
 * Live by-traffic-source money table. Allocates total filtered ad spend to
 * sources that have any campaign_id traffic, proportional to each source's
 * paid (campaign_id) sales-page visitors. Non-ad sources get dash spend/CAC.
 */
async function buildLiveByTrafficSource(
  admin: AdminClient,
  products: ProductRow[],
  since: Date | null,
  utm: UtmFilter,
  scope: {
    campaignIdsForAccount: string[] | null;
  },
  adSpendMinorUnits: number | null,
  adSpendAvailable: boolean,
  until?: Date | null
): Promise<MoneyBreakdownResult> {
  const [funnelBySource, newCustomersBySource, paidBySource] = await Promise.all([
    getFunnelBySourceWithRevenue(admin, products, since, utm, scope, until),
    countNewCustomersBySource(admin, since, until ?? undefined, utm, scope),
    countPaidVisitorsBySource(admin, since, utm, scope, until),
  ]);

  const totalPaidVisitors = [...paidBySource.values()].reduce((s, n) => s + n, 0);

  const rows: MoneyBreakdownRow[] = funnelBySource.rows.map((row) => {
    const visitors = row.stages[0] ?? 0;
    const newCustomers = newCustomersBySource.get(row.source) ?? 0;
    const paidVisitors = paidBySource.get(row.source) ?? 0;
    const isAdRow = paidVisitors > 0;
    const revenueMinorUnits = row.revenueMinorUnits ?? 0;

    const spend =
      adSpendAvailable && isAdRow && adSpendMinorUnits !== null && totalPaidVisitors > 0
        ? (adSpendMinorUnits * paidVisitors) / totalPaidVisitors
        : null;

    const profit =
      !adSpendAvailable && isAdRow
        ? null
        : isAdRow && spend !== null
          ? revenueMinorUnits - spend
          : revenueMinorUnits;

    return {
      key: row.source,
      label: row.source,
      muted: row.source === NONE_SOURCE_LABEL,
      isAdRow,
      visitors,
      newCustomers,
      overallConversion: row.overallConversion,
      adSpendMinorUnits: isAdRow ? spend : null,
      revenueMinorUnits,
      profitMinorUnits: profit,
      earningsPerVisitorMinorUnits: row.earningsPerVisitorMinorUnits,
      costPerVisitorMinorUnits:
        isAdRow && spend !== null && visitors > 0 ? spend / visitors : null,
      cacMinorUnits:
        isAdRow && spend !== null && newCustomers > 0 ? spend / newCustomers : null,
    };
  });

  rows.sort((a, b) => b.visitors - a.visitors);
  return { rows };
}

async function loadFirstPurchaseSessionsInWindow(
  admin: AdminClient,
  since: Date | null,
  until?: Date | null
): Promise<string[]> {
  const query = reportingFrom(admin, "purchases")
    .select("customer_id, created_at, stripe_checkout_session_id")
    .eq("status", "succeeded")
    .order("created_at", { ascending: true });
  const { data, error } = await fetchPaged(query, { pageSize: 1000, maxRows: 50000 });
  if (error) {
    console.error("Admin dashboard: failed to load first purchases for ad accounts:", error.message);
    return [];
  }

  const firstByCustomer = new Map<string, { created_at: string; sessionId: string | null }>();
  for (const row of data ?? []) {
    const customerId = row.customer_id as string | null;
    if (!customerId || firstByCustomer.has(customerId)) continue;
    firstByCustomer.set(customerId, {
      created_at: row.created_at as string,
      sessionId: (row.stripe_checkout_session_id as string | null) ?? null,
    });
  }

  const sinceMs = since ? since.getTime() : null;
  const untilMs = until ? until.getTime() : null;
  return [...firstByCustomer.values()]
    .filter((row) => {
      const t = new Date(row.created_at).getTime();
      if (sinceMs !== null && t < sinceMs) return false;
      if (untilMs !== null && t >= untilMs) return false;
      return true;
    })
    .map((row) => row.sessionId)
    .filter((id): id is string => Boolean(id));
}

/**
 * Live by-ad-account table. Ignores the Ad account filter (mockup ⓘ).
 * Visitors/revenue/new customers without campaign_id sit in Not-from-ads.
 *
 * Limitation: account assignment depends on campaign_id → ad_account_id from
 * ad_spend. Campaigns with traffic but no spend rows land in "unknown" and
 * are dropped from named account rows (their visitors may under-count).
 */
async function buildLiveByAdAccount(
  admin: AdminClient,
  products: ProductRow[],
  since: Date | null,
  utm: UtmFilter,
  adSpendAvailable: boolean,
  until?: Date | null
): Promise<MoneyBreakdownResult> {
  const tableUtm: UtmFilter = { ...utm, adAccount: null, source: null };

  const [accountFacets, campaignMap, spendByAccount, sessionIds] = await Promise.all([
    listAdAccountFacets(admin),
    mapCampaignIdsToAccounts(admin),
    sumAdSpendByAccount(admin, since, until ?? undefined, {
      campaign: tableUtm.campaign,
      content: tableUtm.content,
      term: tableUtm.term,
      salesPage: tableUtm.salesPage,
      includeTest: includeTestRows(),
    }),
    loadFirstPurchaseSessionsInWindow(admin, since, until),
  ]);

  // Sales-page visitors by campaign_id.
  let salesQuery = reportingFrom(admin, "events")
    .select("visitor_id, campaign_id")
    .eq("event_name", "page_view")
    .in("page_path", [...SALES_PAGE_PATHS]);
  if (since) salesQuery = salesQuery.gte("created_at", since.toISOString());
  if (until) salesQuery = salesQuery.lt("created_at", until.toISOString());
  salesQuery = applyUtmEq(salesQuery, tableUtm);

  const { data: salesRows, error: salesError } = await fetchPaged(salesQuery, {
    pageSize: 1000,
    maxRows: 20000,
  });
  if (salesError) {
    console.error("Admin dashboard: failed to load ad-account visitors:", salesError.message);
  }

  const visitorsByAccount = new Map<string, Set<string>>();
  const visitorsNotFromAds = new Set<string>();

  for (const row of salesRows ?? []) {
    const visitorId = row.visitor_id as string;
    const campaignId = row.campaign_id as string | null;
    if (!campaignId) {
      visitorsNotFromAds.add(visitorId);
      continue;
    }
    const accountId = campaignMap.get(campaignId);
    if (!accountId) {
      visitorsNotFromAds.add(visitorId);
      continue;
    }
    const set = visitorsByAccount.get(accountId) ?? new Set<string>();
    set.add(visitorId);
    visitorsByAccount.set(accountId, set);
  }

  // New customers by account via attribution.campaign_id.
  // Sessions with no attribution / null campaign_id / unmapped campaign → Not-from-ads.
  // UTM name filters drop a session from the table entirely (not counted in either bucket).
  const ncByAccount = new Map<string, number>();
  let ncNotFromAds = 0;
  const chunk = 200;
  const sessionSet = new Set(sessionIds);
  for (let i = 0; i < sessionIds.length; i += chunk) {
    const slice = sessionIds.slice(i, i + chunk);
    let q = reportingFrom(admin, "checkout_attribution")
      .select("stripe_checkout_session_id, campaign_id, utm_campaign, utm_content, utm_term, utm_medium")
      .in("stripe_checkout_session_id", slice);
    if (tableUtm.campaign) q = q.eq("utm_campaign", tableUtm.campaign);
    if (tableUtm.content) q = q.eq("utm_content", tableUtm.content);
    if (tableUtm.term) q = q.eq("utm_term", tableUtm.term);
    if (tableUtm.medium) q = q.eq("utm_medium", tableUtm.medium);
    const { data: attrs, error } = await q;
    if (error) {
      console.error("Admin dashboard: failed to load ad-account new customers:", error.message);
      continue;
    }
    const seen = new Set<string>();
    for (const row of attrs ?? []) {
      const sessionId = row.stripe_checkout_session_id as string;
      seen.add(sessionId);
      const campaignId = row.campaign_id as string | null;
      if (!campaignId) {
        ncNotFromAds += 1;
        continue;
      }
      const accountId = campaignMap.get(campaignId);
      if (!accountId) {
        ncNotFromAds += 1;
        continue;
      }
      ncByAccount.set(accountId, (ncByAccount.get(accountId) ?? 0) + 1);
    }
    if (!tableUtm.campaign && !tableUtm.content && !tableUtm.term && !tableUtm.medium) {
      for (const id of slice) {
        if (!seen.has(id) && sessionSet.has(id)) ncNotFromAds += 1;
      }
    }
  }

  // Revenue by account via single-source revenue query.
  const revenueByAccount = new Map<string, number>();
  let revenueNotFromAds = 0;
  {
    const revenueRows = await getAttributedRevenueRows(admin, {
      since,
      until: until ?? undefined,
      utm: tableUtm,
      productType: "one_time",
    });
    for (const row of revenueRows) {
      const campaignId = row.campaignId;
      if (!campaignId) {
        revenueNotFromAds += row.amount;
        continue;
      }
      const accountId = campaignMap.get(campaignId);
      if (!accountId) {
        revenueNotFromAds += row.amount;
        continue;
      }
      revenueByAccount.set(accountId, (revenueByAccount.get(accountId) ?? 0) + row.amount);
    }
  }

  const displayName = new Map(accountFacets.map((a) => [a.accountId, a.displayName]));
  const accountIds = new Set([
    ...visitorsByAccount.keys(),
    ...spendByAccount.keys(),
    ...revenueByAccount.keys(),
    ...ncByAccount.keys(),
  ]);

  const rows: MoneyBreakdownRow[] = [];
  for (const accountId of accountIds) {
    const visitors = visitorsByAccount.get(accountId)?.size ?? 0;
    const newCustomers = ncByAccount.get(accountId) ?? 0;
    const spend = adSpendAvailable ? (spendByAccount.get(accountId) ?? 0) : null;
    const revenue = revenueByAccount.get(accountId) ?? 0;
    rows.push({
      key: accountId,
      label: displayName.get(accountId) ?? accountId,
      isAdRow: true,
      visitors,
      newCustomers,
      overallConversion: visitors > 0 ? (newCustomers / visitors) * 100 : null,
      adSpendMinorUnits: spend,
      revenueMinorUnits: revenue,
      profitMinorUnits: spend !== null ? revenue - spend : null,
      earningsPerVisitorMinorUnits: visitors > 0 ? revenue / visitors : null,
      costPerVisitorMinorUnits: spend !== null && visitors > 0 ? spend / visitors : null,
      cacMinorUnits: spend !== null && newCustomers > 0 ? spend / newCustomers : null,
    });
  }

  rows.sort((a, b) => b.visitors - a.visitors);

  const notVisitors = visitorsNotFromAds.size;
  rows.push({
    key: "not-from-ads",
    label: NOT_FROM_ADS_LABEL,
    muted: true,
    isAdRow: false,
    visitors: notVisitors,
    newCustomers: ncNotFromAds,
    overallConversion: notVisitors > 0 ? (ncNotFromAds / notVisitors) * 100 : null,
    adSpendMinorUnits: null,
    revenueMinorUnits: revenueNotFromAds,
    profitMinorUnits: revenueNotFromAds,
    earningsPerVisitorMinorUnits: notVisitors > 0 ? revenueNotFromAds / notVisitors : null,
    costPerVisitorMinorUnits: null,
    cacMinorUnits: null,
  });

  return { rows };
}

export async function getDashboardData(
  mode: DashboardMode,
  period: PeriodKey | PeriodSelection,
  utm: UtmFilter,
  includeTest = false
): Promise<DashboardData> {
  if (mode === "dummy") {
    return getDummyDashboardData(period, utm);
  }
  return runWithIncludeTest(includeTest, () =>
    getLiveDashboardData(period, utm)
  );
}

async function getLiveDashboardData(period: PeriodKey | PeriodSelection, utm: UtmFilter): Promise<DashboardData> {
  const admin = createAdminClient();
  const { since, until } = periodBounds(period);
  const periodText = periodLabel(period);
  const prevWindow = previousPeriodWindow(period);

  const campaignIdsForAccount = await resolveCampaignIdsForAccount(admin, utm.adAccount);
  const scope = { campaignIdsForAccount };

  const products = await listProducts(admin);
  const adSpendFilter = toAdSpendFilter(utm);

  const trendSince = reportingWeekBuckets(TREND_WEEKS)[0].start;

  const [
    facets,
    sales,
    funnel,
    recentOrders,
    offerStats,
    offerFlows,
    subscriptions,
    fireCollected,
    customerValue,
    adSpendAvailable,
    costTrackingAvailable,
    newCustomersFromAds,
    paidVisitors,
    newCustomersWeekly,
  ] = await Promise.all([
    listDashboardFacets(admin, { period, utm }),
    aggregateProductSales(admin, since, utm, until ?? undefined, scope),
    getFunnel(admin, since, utm, scope, until),
    getRecentOrders(admin, products, since, utm, until),
    getOfferTakeStats(admin, since, utm, until, scope),
    getOfferFlowsPerformance(admin, products, since, until, utm, scope),
    getSubscriptionEconomics(admin, products, since, until),
    getFireSubscriptionCollectedRevenue(admin, products, since, until ?? undefined),
    getCustomerValueMetrics(admin),
    hasAdSpendInPeriod(admin, since, until ?? undefined),
    hasAdSpendInPeriod(admin, trendSince),
    countNewCustomersFromAds(admin, since, until ?? undefined, utm, scope),
    countPaidSalesPageVisitors(admin, since, until ?? undefined, utm, scope),
    getWeeklyNewCustomers(admin),
  ]);

  const bumps = await getBumpPerformance(admin, products, offerStats);
  const upsells = getUpsellPerformance(offerStats);

  const adSpendMinorUnits = adSpendAvailable
    ? await sumAdSpendMinorUnits(admin, since, until ?? undefined, adSpendFilter)
    : null;

  const oneTimeRevenue = summarizeOneTimeRevenue(sales, products);
  const salesPageVisitors = funnel.stages[0]?.visitors ?? 0;

  const [
    oneTimeRevenueComparison,
    kpisBase,
    prevFireCollected,
    prevAdSpend,
    prevFromAds,
    byTrafficSource,
    byAdAccount,
    profitWeekly,
    prevSales,
  ] = await Promise.all([
    getOneTimeRevenueComparison(admin, products, period, utm, oneTimeRevenue.minorUnits),
    getTopKpis(admin, products, period, utm, {
      sales,
      oneTimeRevenueMinorUnits: oneTimeRevenue.minorUnits,
      salesPageVisitors,
      frontEndBuyerCount: offerStats.frontEndBuyers,
      fireAppTrialsCount: offerStats.takersByKey[FIRE_APP_PRODUCT_KEY] ?? 0,
    }, scope),
    prevWindow
      ? getFireSubscriptionCollectedRevenue(admin, products, prevWindow.start, prevWindow.end)
      : Promise.resolve({ minorUnits: 0, currency: "usd" }),
    prevWindow && adSpendAvailable
      ? sumAdSpendMinorUnits(admin, prevWindow.start, prevWindow.end, adSpendFilter)
      : Promise.resolve(null as number | null),
    prevWindow
      ? countNewCustomersFromAds(admin, prevWindow.start, prevWindow.end, utm, scope)
      : Promise.resolve(0),
    buildLiveByTrafficSource(
      admin,
      products,
      since,
      utm,
      scope,
      adSpendMinorUnits,
      adSpendAvailable,
      until
    ),
    buildLiveByAdAccount(admin, products, since, utm, adSpendAvailable, until),
    getWeeklyProfit(admin, products, TREND_WEEKS, costTrackingAvailable || adSpendAvailable),
    prevWindow
      ? aggregateProductSales(admin, prevWindow.start, utm, prevWindow.end, scope)
      : Promise.resolve([]),
  ]);

  const totalProductMoney = oneTimeRevenue.minorUnits + fireCollected.minorUnits;
  const moneyMap = buildMoneyMap(
    products,
    sales,
    bumps,
    upsells,
    totalProductMoney,
    fireCollected.minorUnits,
    offerStats.frontEndBuyers
  );
  const offerCards = buildOfferPerformanceCards(
    products,
    sales,
    bumps,
    upsells,
    fireCollected.minorUnits,
    offerStats.frontEndBuyers
  );

  const newCustomersCount = kpisBase.newCustomersCount;
  const newCustomersNotFromAds = Math.max(0, newCustomersCount - newCustomersFromAds);

  const subscriptionCollectedMinorUnits = fireCollected.minorUnits;
  const subscriptionCollectedComparison =
    prevWindow && prevFireCollected.minorUnits > 0
      ? computeComparison(
          subscriptionCollectedMinorUnits,
          prevFireCollected.minorUnits,
          prevWindow.days
        )
      : null;

  const adSpendComparison =
    prevWindow && adSpendMinorUnits !== null && prevAdSpend !== null && prevAdSpend > 0
      ? computeComparison(adSpendMinorUnits, prevAdSpend, prevWindow.days)
      : null;

  const profitMinorUnits =
    adSpendAvailable && adSpendMinorUnits !== null
      ? oneTimeRevenue.minorUnits + subscriptionCollectedMinorUnits - adSpendMinorUnits
      : null;

  let profitComparison = null as ReturnType<typeof computeComparison>;
  if (prevWindow && profitMinorUnits !== null && prevAdSpend !== null) {
    const prevOneTime = summarizeOneTimeRevenue(prevSales, products).minorUnits;
    const previousProfit = prevOneTime + prevFireCollected.minorUnits - prevAdSpend;
    profitComparison = computeComparison(profitMinorUnits, previousProfit, prevWindow.days);
  }

  const grossCollected = oneTimeRevenue.minorUnits + subscriptionCollectedMinorUnits;
  const profitMarginPercent =
    profitMinorUnits !== null && grossCollected > 0
      ? (profitMinorUnits / grossCollected) * 100
      : null;

  const cacMinorUnits =
    adSpendAvailable && adSpendMinorUnits !== null && newCustomersFromAds > 0
      ? adSpendMinorUnits / newCustomersFromAds
      : null;

  let cacComparison = null as ReturnType<typeof computeComparison>;
  if (prevWindow && cacMinorUnits !== null && prevAdSpend !== null && prevFromAds > 0) {
    const prevCac = prevAdSpend / prevFromAds;
    const base = computeComparison(cacMinorUnits, prevCac, prevWindow.days);
    if (base) cacComparison = { ...base, invertGood: true };
  }

  const costPerPaidVisitorMinorUnits =
    adSpendAvailable && adSpendMinorUnits !== null && paidVisitors > 0
      ? adSpendMinorUnits / paidVisitors
      : null;
  const costPerVisitorBlendedMinorUnits =
    adSpendAvailable && adSpendMinorUnits !== null && salesPageVisitors > 0
      ? adSpendMinorUnits / salesPageVisitors
      : null;

  const revenuePerCustomer30dMinorUnits =
    customerValue.windows.find((w) => w.days === 30)?.averageMinorUnits ?? null;

  const fireAppTrialsTakeRatePercent =
    bumps.find((bump) => bump.name === FIRE_APP_PRODUCT_KEY)?.takeRate ?? null;

  const funnelWithCost = attachFunnelCost(
    attachFunnelWorth(funnel, oneTimeRevenue.minorUnits),
    adSpendAvailable ? adSpendMinorUnits : null
  );

  const tracking = costTrackingAvailable || adSpendAvailable;
  const trends: TrendsData = {
    mrrWeekly: [],
    newCustomersWeekly,
    profitWeekly,
    cumulativeProfitPerCustomerWeekly: tracking
      ? buildSimpleCumulativeProfitCurve(
          kpisBase.aovMinorUnits,
          cacMinorUnits,
          products.find((p) => p.key === FIRE_APP_PRODUCT_KEY)?.price_amount ?? 0
        )
      : [],
    costTrackingAvailable: tracking,
  };

  return {
    mode: "live",
    periodText,
    facets,
    oneTimeRevenue,
    oneTimeRevenueComparison,
    kpis: {
      ...kpisBase,
      fireAppTrialsTakeRatePercent,
      subscriptionCollectedMinorUnits,
      subscriptionCollectedComparison,
      adSpendMinorUnits,
      adSpendComparison,
      adSpendAvailable,
      profitMinorUnits,
      profitComparison,
      profitMarginPercent,
      cacMinorUnits,
      cacComparison,
      newCustomersFromAds,
      newCustomersNotFromAds,
      costPerPaidVisitorMinorUnits,
      costPerVisitorBlendedMinorUnits,
      revenuePerCustomer30dMinorUnits,
    },
    subscriptions,
    mrrComparison: null,
    funnel: funnelWithCost,
    byAdAccount,
    byTrafficSource,
    adSpendAvailable,
    moneyMap,
    offerCards,
    offerFlows,
    bumps,
    upsells,
    recentOrders,
    trends,
    customerValue,
  };
}
