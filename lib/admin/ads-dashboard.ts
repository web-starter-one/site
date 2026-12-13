import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  hasAdSpendInPeriod,
  listAdAccountFacets,
} from "./ad-cost";
import {
  computeComparison,
  listDashboardFacets,
  previousPeriodWindow,
  SALES_PAGE_PATH,
  SALES_PAGE_PATHS,
  type PeriodComparison,
  type UtmFilter,
} from "./metrics";
import {
  DEFAULT_SALES_PAGE_VERSION_STAMP,
  getActiveSalesPageVersionForDate,
  listAllSalesPageVersionOptions,
} from "@/lib/sales-pages/versions";
import { isMetaId } from "./meta-id";
import { includeTestRows, reportingFrom, runWithIncludeTest } from "./include-test-server";
import { fetchPaged } from "@/lib/supabase/paged-query";
import { getAttributedRevenueRows } from "./revenue-query";
import { addCalendarDays, formatChartDayLabel, periodBounds, periodLabel, zonedDateStamp } from "./period";
import {
  DUMMY_ACCOUNT_2,
  DUMMY_INTERESTS_CAMPAIGN,
  DUMMY_ACCOUNT_1,
  normalizeAdsDashboardMode,
  type AdsDashboardData,
  type AdsDashboardMode,
  type AdsDeliveryFilter,
  type AdsDeliveryStatus,
  type AdsLevel,
  type AdsRow,
  type AdsSelection,
} from "./ads-shared";

export {
  AD_SPEND_UNLOCK_LABEL,
  ADS_COLUMN_DEFS,
  ADS_CONDITION_METRICS,
  CHART_INFO,
  COLUMNS_PANEL_INTRO,
  DEFAULT_VISIBLE_COLS,
  FILTER_INFO,
  SUMMARY_INFO,
  TABLE_INFO,
  matchesCondition,
  normalizeAdsDashboardMode,
  normalizeAdsSelection,
  parseConditionFilters,
  parseVisibleCols,
  rowMetricValue,
} from "./ads-shared";

export type {
  AdsColumnDef,
  AdsColumnKey,
  AdsConditionFilter,
  AdsConditionOp,
  AdsDashboardData,
  AdsDashboardMode,
  AdsDeliveryFilter,
  AdsDeliveryStatus,
  AdsLevel,
  AdsPeriodComparison,
  AdsRow,
  AdsSelection,
  AdsSummaryMetric,
} from "./ads-shared";

/** Alias for dashboard-data parity. */
export const normalizeDashboardMode = normalizeAdsDashboardMode;

const DUMMY_TWO = DUMMY_ACCOUNT_2;
const DUMMY_ONE = DUMMY_ACCOUNT_1;
const DUMMY_CAMPAIGN = DUMMY_INTERESTS_CAMPAIGN;

function dollarsToMinor(n: number): number {
  return Math.round(n * 100);
}

function safeDiv(num: number, den: number): number | null {
  if (den <= 0) return null;
  return num / den;
}

function roasOf(revenue: number, spend: number): number | null {
  return safeDiv(revenue, spend);
}

function cacOf(spend: number, nc: number): number | null {
  if (nc <= 0) return null;
  return Math.round(spend / nc);
}

function enrichRow(
  base: Omit<
    AdsRow,
    | "cacMinorUnits"
    | "profitMinorUnits"
    | "roas"
    | "arrivalRate"
    | "purchaseRate"
    | "costPerVisitorMinorUnits"
    | "costPerRegistrantMinorUnits"
    | "aovMinorUnits"
    | "revenuePerVisitorMinorUnits"
    | "cpmMinorUnits"
    | "cpcMinorUnits"
    | "ctr"
  > &
    Partial<AdsRow>
): AdsRow {
  const impressions = base.impressions ?? 0;
  const metaClicks = base.metaClicks;
  const spend = base.spendMinorUnits;
  const visitors = base.visitors;
  const registered = base.registered ?? 0;
  const newCustomers = base.newCustomers;
  const revenue = base.revenueMinorUnits;
  return {
    ...base,
    impressions,
    cacMinorUnits: cacOf(spend, newCustomers),
    profitMinorUnits: revenue - spend,
    roas: roasOf(revenue, spend),
    arrivalRate: safeDiv(visitors, metaClicks),
    purchaseRate: safeDiv(newCustomers, visitors),
    costPerVisitorMinorUnits: visitors > 0 ? Math.round(spend / visitors) : null,
    costPerRegistrantMinorUnits: registered > 0 ? Math.round(spend / registered) : null,
    aovMinorUnits: newCustomers > 0 ? Math.round(revenue / newCustomers) : null,
    revenuePerVisitorMinorUnits: visitors > 0 ? Math.round(revenue / visitors) : null,
    cpmMinorUnits: impressions > 0 ? Math.round((spend / impressions) * 1000) : null,
    cpcMinorUnits: metaClicks > 0 ? Math.round(spend / metaClicks) : null,
    ctr: impressions > 0 ? metaClicks / impressions : null,
    clickedBuyRate:
      base.clickedBuy !== undefined && visitors > 0 ? base.clickedBuy / visitors : base.clickedBuyRate ?? null,
    registeredRate: visitors > 0 && registered > 0 ? registered / visitors : base.registeredRate ?? null,
  };
}

function sumRows(rows: AdsRow[], level: AdsLevel, name: string): AdsRow {
  const spend = rows.reduce((s, r) => s + r.spendMinorUnits, 0);
  const visitors = rows.reduce((s, r) => s + r.visitors, 0);
  const metaClicks = rows.reduce((s, r) => s + r.metaClicks, 0);
  const newCustomers = rows.reduce((s, r) => s + r.newCustomers, 0);
  const revenue = rows.reduce((s, r) => s + r.revenueMinorUnits, 0);
  const impressions = rows.reduce((s, r) => s + (r.impressions ?? 0), 0);
  const clickedBuy = rows.reduce((s, r) => s + (r.clickedBuy ?? 0), 0);
  const registered = rows.reduce((s, r) => s + (r.registered ?? 0), 0);
  const anyActive = rows.some((r) => r.delivery === "ACTIVE");
  const allPaused = rows.length > 0 && rows.every((r) => r.delivery === "PAUSED");
  return enrichRow({
    id: `totals-${level}`,
    name,
    level,
    delivery: anyActive ? "ACTIVE" : allPaused ? "PAUSED" : null,
    spendMinorUnits: spend,
    visitors,
    metaClicks,
    newCustomers,
    revenueMinorUnits: revenue,
    profitComparison: null,
    profitTrend7d: [],
    impressions,
    clickedBuy,
    registered,
    frequency: null,
    revPerCustomer30d: null,
    revPerCustomer60d: null,
    revPerCustomer90d: null,
    lifetimeValue: null,
    ltvCac: null,
  });
}

function pctComparison(current: number, changePct: number, days: number, invertGood?: boolean): PeriodComparison {
  // current = previous * (1 + changePct/100) â†’ previous = current / (1 + p)
  const previous = changePct === -100 ? 0 : current / (1 + changePct / 100);
  const comparison = computeComparison(current, previous, days);
  if (!comparison) {
    return {
      changePercent: changePct,
      direction: changePct > 0 ? "up" : changePct < 0 ? "down" : "flat",
      previousLabel: days === 1 ? "previous day" : `previous ${days} days`,
      invertGood,
    };
  }
  if (invertGood) comparison.invertGood = true;
  return comparison;
}

function sparkRising(): number[] {
  return [20, 28, 24, 40, 52, 64, 80];
}
function sparkGentleUp(): number[] {
  return [40, 42, 38, 48, 52, 56, 60];
}
function sparkFlatDown(): number[] {
  return [60, 56, 58, 48, 46, 42, 40];
}
function sparkFalling(): number[] {
  return [70, 62, 50, 42, 34, 22, 16];
}
function sparkHardFall(): number[] {
  return [80, 64, 50, 38, 26, 16, 10];
}
function sparkCrash(): number[] {
  return [85, 64, 48, 36, 24, 14, 8];
}

// ----------------------------------------------------------------------------
// Dummy — ONE flat ad-grain dataset; every level / card / chart aggregates it.
// ----------------------------------------------------------------------------

type DummyAdSeed = {
  id: string;
  name: string;
  accountId: string;
  campaignId: string;
  campaignName: string;
  adsetId: string;
  adsetName: string;
  delivery: AdsDeliveryStatus;
  spend: number;
  visitors: number;
  metaClicks: number;
  newCustomers: number;
  revenue: number;
  profitDeltaPct: number;
  trend: number[];
  impressions: number;
  clickedBuy: number;
  registered: number;
  frequency: number;
  rev30: number;
  rev60: number;
  rev90: number;
  ltv: number;
};

const CAMP_ONE_BROAD = "camp_one_broad";
const CAMP_ONE_RETARGET = "camp_one_retarget";
const CAMP_TWO_INTERESTS = "camp_two_interests";
const CAMP_NAME_BROAD = "Cold — Broad";
const CAMP_NAME_RETARGET = "Retargeting";

/** Flat ad grain — 11 ads. Campaign / ad-set / ads / cards / chart all roll up from here. */
const DUMMY_ADS: DummyAdSeed[] = [
  // --- Cold — Broad · Broad 25–55 US ---
  {
    id: "ad_one_1",
    name: "Video 1 — UGC",
    accountId: DUMMY_ONE,
    campaignId: CAMP_ONE_BROAD,
    campaignName: CAMP_NAME_BROAD,
    adsetId: "adset_broad_2555",
    adsetName: "Broad 25–55 US",
    delivery: "ACTIVE",
    spend: 387_000,
    visitors: 1600,
    metaClicks: 1720,
    newCustomers: 80,
    revenue: 954_600,
    profitDeltaPct: 11,
    trend: sparkRising(),
    impressions: 142_000,
    clickedBuy: 235,
    registered: 133,
    frequency: 1.8,
    rev30: 13000,
    rev60: 16600,
    rev90: 19200,
    ltv: 22900,
  },
  {
    id: "ad_one_2",
    name: "Video 2 — talking head",
    accountId: DUMMY_ONE,
    campaignId: CAMP_ONE_BROAD,
    campaignName: CAMP_NAME_BROAD,
    adsetId: "adset_broad_2555",
    adsetName: "Broad 25–55 US",
    delivery: "ACTIVE",
    spend: 284_000,
    visitors: 1190,
    metaClicks: 1290,
    newCustomers: 53,
    revenue: 642_000,
    profitDeltaPct: 7,
    trend: sparkGentleUp(),
    impressions: 106_000,
    clickedBuy: 174,
    registered: 91,
    frequency: 1.7,
    rev30: 12000,
    rev60: 15100,
    rev90: 17200,
    ltv: 20300,
  },
  {
    id: "ad_one_3",
    name: "Video 3 — split screen",
    accountId: DUMMY_ONE,
    campaignId: CAMP_ONE_BROAD,
    campaignName: CAMP_NAME_BROAD,
    adsetId: "adset_broad_2555",
    adsetName: "Broad 25–55 US",
    delivery: "ACTIVE",
    spend: 193_000,
    visitors: 800,
    metaClicks: 870,
    newCustomers: 34,
    revenue: 411_600,
    profitDeltaPct: 5,
    trend: sparkGentleUp(),
    impressions: 72_000,
    clickedBuy: 117,
    registered: 58,
    frequency: 1.75,
    rev30: 10900,
    rev60: 13500,
    rev90: 15600,
    ltv: 18200,
  },
  // --- Retargeting · Site visitors 7d ---
  {
    id: "ad_one_4",
    name: "Cart-abandon reminder — 24h",
    accountId: DUMMY_ONE,
    campaignId: CAMP_ONE_RETARGET,
    campaignName: CAMP_NAME_RETARGET,
    adsetId: "adset_site_visitors_7d",
    adsetName: "Site visitors 7d",
    delivery: "ACTIVE",
    spend: 261_000,
    visitors: 1160,
    metaClicks: 1260,
    newCustomers: 52,
    revenue: 625_600,
    profitDeltaPct: 9,
    trend: sparkRising(),
    impressions: 104_000,
    clickedBuy: 171,
    registered: 89,
    frequency: 2.1,
    rev30: 12700,
    rev60: 16100,
    rev90: 18500,
    ltv: 21300,
  },
  {
    id: "ad_one_5",
    name: "Testimonial wall — 7d window",
    accountId: DUMMY_ONE,
    campaignId: CAMP_ONE_RETARGET,
    campaignName: CAMP_NAME_RETARGET,
    adsetId: "adset_site_visitors_7d",
    adsetName: "Site visitors 7d",
    delivery: "ACTIVE",
    spend: 184_000,
    visitors: 770,
    metaClicks: 840,
    newCustomers: 31,
    revenue: 362_200,
    profitDeltaPct: 4,
    trend: sparkGentleUp(),
    impressions: 70_000,
    clickedBuy: 114,
    registered: 52,
    frequency: 2.3,
    rev30: 10400,
    rev60: 13000,
    rev90: 14800,
    ltv: 17200,
  },
  // --- Cold — Interests ---
  {
    id: "ad_two_1",
    name: "Video 4 — UGC v3",
    accountId: DUMMY_TWO,
    campaignId: CAMP_TWO_INTERESTS,
    campaignName: DUMMY_CAMPAIGN,
    adsetId: "adset_interests_broad",
    adsetName: "Interests — Broad",
    delivery: "ACTIVE",
    spend: 261_000,
    visitors: 920,
    metaClicks: 1020,
    newCustomers: 44,
    revenue: 586_100,
    profitDeltaPct: 9,
    trend: sparkRising(),
    impressions: 84_000,
    clickedBuy: 138,
    registered: 74,
    frequency: 1.8,
    rev30: 12500,
    rev60: 16100,
    rev90: 18700,
    ltv: 21800,
  },
  {
    id: "ad_two_2",
    name: "Video 5 — talking head",
    accountId: DUMMY_TWO,
    campaignId: CAMP_TWO_INTERESTS,
    campaignName: DUMMY_CAMPAIGN,
    adsetId: "adset_interests_broad",
    adsetName: "Interests — Broad",
    delivery: "ACTIVE",
    spend: 223_000,
    visitors: 760,
    metaClicks: 850,
    newCustomers: 30,
    revenue: 408_300,
    profitDeltaPct: 4,
    trend: sparkGentleUp(),
    impressions: 70_000,
    clickedBuy: 107,
    registered: 51,
    frequency: 1.7,
    rev30: 11400,
    rev60: 14600,
    rev90: 16600,
    ltv: 19800,
  },
  {
    id: "ad_two_3",
    name: "Video 6 — timelapse",
    accountId: DUMMY_TWO,
    campaignId: CAMP_TWO_INTERESTS,
    campaignName: DUMMY_CAMPAIGN,
    adsetId: "adset_interests_creators",
    adsetName: "Interests — Creators",
    delivery: "ACTIVE",
    spend: 173_000,
    visitors: 610,
    metaClicks: 690,
    newCustomers: 20,
    revenue: 266_700,
    profitDeltaPct: -6,
    trend: sparkFlatDown(),
    impressions: 58_000,
    clickedBuy: 80,
    registered: 34,
    frequency: 1.9,
    rev30: 10400,
    rev60: 13000,
    rev90: 14600,
    ltv: 17200,
  },
  {
    id: "ad_two_4",
    name: "Image 1 — long copy",
    accountId: DUMMY_TWO,
    campaignId: CAMP_TWO_INTERESTS,
    campaignName: DUMMY_CAMPAIGN,
    adsetId: "adset_interests_creators",
    adsetName: "Interests — Creators",
    delivery: "ACTIVE",
    spend: 157_000,
    visitors: 560,
    metaClicks: 630,
    newCustomers: 17,
    revenue: 217_300,
    profitDeltaPct: -12,
    trend: sparkFalling(),
    impressions: 52_000,
    clickedBuy: 67,
    registered: 28,
    frequency: 2.0,
    rev30: 9400,
    rev60: 11400,
    rev90: 13000,
    ltv: 15100,
  },
  {
    id: "ad_two_5",
    name: "Video 7 — close-up",
    accountId: DUMMY_TWO,
    campaignId: CAMP_TWO_INTERESTS,
    campaignName: DUMMY_CAMPAIGN,
    adsetId: "adset_interests_retarget",
    adsetName: "Interests — Retargeting",
    delivery: "ACTIVE",
    spend: 145_000,
    visitors: 490,
    metaClicks: 570,
    newCustomers: 12,
    revenue: 148_200,
    profitDeltaPct: -21,
    trend: sparkHardFall(),
    impressions: 48_000,
    clickedBuy: 53,
    registered: 21,
    frequency: 2.2,
    rev30: 8300,
    rev60: 9900,
    rev90: 10900,
    ltv: 12500,
  },
  {
    id: "ad_two_6",
    name: "Video 8 — explainer",
    accountId: DUMMY_TWO,
    campaignId: CAMP_TWO_INTERESTS,
    campaignName: DUMMY_CAMPAIGN,
    adsetId: "adset_interests_retarget",
    adsetName: "Interests — Retargeting",
    delivery: "PAUSED",
    spend: 132_000,
    visitors: 340,
    metaClicks: 550,
    newCustomers: 7,
    revenue: 85600,
    profitDeltaPct: -27,
    trend: sparkCrash(),
    impressions: 44_000,
    clickedBuy: 31,
    registered: 12,
    frequency: 2.4,
    rev30: 7300,
    rev60: 8300,
    rev90: 8800,
    ltv: 9900,
  },
];

function filterDummyAds(selection: AdsSelection): DummyAdSeed[] {
  // If V2 is selected in Dummy, simulate 40% allocation (V1 gets 60%).
  // The seeds' numbers are scaled proportionally by spend & revenue if a version is selected.
  const versionMultiplier =
    selection.salesPage === "main-product:v2"
      ? 0.4
      : selection.salesPage === "main-product:v1"
        ? 0.6
        : 1.0;

  return DUMMY_ADS.filter((a) => {
    if (selection.adAccount && a.accountId !== selection.adAccount) return false;
    if (selection.campaign && a.campaignName !== selection.campaign) return false;
    if (selection.adset && a.adsetName !== selection.adset) return false;
    if (selection.ad && a.name !== selection.ad) return false;
    if (selection.delivery === "active" && a.delivery !== "ACTIVE") return false;
    if (selection.delivery === "paused" && a.delivery !== "PAUSED") return false;
    return true;
  }).map((a) => {
    if (versionMultiplier === 1.0) return a;
    return {
      ...a,
      spend: Math.round(a.spend * versionMultiplier),
      revenue: Math.round(a.revenue * versionMultiplier),
      visitors: Math.round(a.visitors * versionMultiplier),
      metaClicks: Math.round(a.metaClicks * versionMultiplier),
      newCustomers: Math.round(a.newCustomers * versionMultiplier),
      impressions: Math.round(a.impressions * versionMultiplier),
      clickedBuy: Math.round(a.clickedBuy * versionMultiplier),
      registered: Math.round(a.registered * versionMultiplier),
    };
  });
}

function adSeedToRow(seed: DummyAdSeed, days: number): AdsRow {
  const profit = seed.revenue - seed.spend;
  const cac = cacOf(seed.spend, seed.newCustomers);
  return enrichRow({
    id: seed.id,
    name: seed.name,
    level: "ads",
    delivery: seed.delivery,
    spendMinorUnits: seed.spend,
    visitors: seed.visitors,
    metaClicks: seed.metaClicks,
    newCustomers: seed.newCustomers,
    revenueMinorUnits: seed.revenue,
    profitComparison: pctComparison(profit, seed.profitDeltaPct, days),
    profitTrend7d: seed.trend,
    impressions: seed.impressions,
    clickedBuy: seed.clickedBuy,
    registered: seed.registered,
    frequency: seed.frequency,
    campaignName: seed.campaignName,
    adsetName: seed.adsetName,
    adName: seed.name,
    accountId: seed.accountId,
    revPerCustomer30d: seed.rev30,
    revPerCustomer60d: seed.rev60,
    revPerCustomer90d: seed.rev90,
    lifetimeValue: seed.ltv,
    ltvCac: cac && cac > 0 ? seed.ltv / cac : null,
  });
}

function averageTrend(ads: DummyAdSeed[]): number[] {
  if (ads.length === 0) return [];
  const len = ads[0].trend.length;
  return Array.from({ length: len }, (_, i) =>
    Math.round(ads.reduce((s, a) => s + (a.trend[i] ?? 0), 0) / ads.length)
  );
}

function aggregateSeedGroup(
  ads: DummyAdSeed[],
  level: AdsLevel,
  id: string,
  name: string,
  days: number
): AdsRow {
  const built = ads.map((a) => adSeedToRow(a, days));
  const row = sumRows(built, level, name);
  row.id = id;
  row.accountId = ads[0]?.accountId;
  row.campaignName = ads[0]?.campaignName;
  row.adsetName = level === "campaigns" ? undefined : ads[0]?.adsetName;
  const avgDelta = ads.reduce((s, a) => s + a.profitDeltaPct, 0) / ads.length;
  row.profitComparison = pctComparison(row.profitMinorUnits, avgDelta, days);
  row.profitTrend7d = averageTrend(ads);
  row.frequency = ads.reduce((s, a) => s + a.frequency, 0) / ads.length;
  row.revPerCustomer30d = Math.round(ads.reduce((s, a) => s + a.rev30, 0) / ads.length);
  row.revPerCustomer60d = Math.round(ads.reduce((s, a) => s + a.rev60, 0) / ads.length);
  row.revPerCustomer90d = Math.round(ads.reduce((s, a) => s + a.rev90, 0) / ads.length);
  row.lifetimeValue = Math.round(ads.reduce((s, a) => s + a.ltv, 0) / ads.length);
  row.ltvCac =
    row.cacMinorUnits && row.cacMinorUnits > 0 && row.lifetimeValue
      ? row.lifetimeValue / row.cacMinorUnits
      : null;
  return row;
}

function rowsFromFlatAds(ads: DummyAdSeed[], level: AdsLevel, days: number): AdsRow[] {
  if (level === "ads") {
    return ads.map((a) => adSeedToRow(a, days));
  }
  if (level === "adsets") {
    const byAdset = new Map<string, DummyAdSeed[]>();
    for (const ad of ads) {
      const key = `${ad.accountId}::${ad.campaignId}::${ad.adsetId}`;
      const list = byAdset.get(key) ?? [];
      list.push(ad);
      byAdset.set(key, list);
    }
    return [...byAdset.entries()].map(([key, group]) =>
      aggregateSeedGroup(group, "adsets", `adset:${key}`, group[0].adsetName, days)
    );
  }
  const byCampaign = new Map<string, DummyAdSeed[]>();
  for (const ad of ads) {
    const key = `${ad.accountId}::${ad.campaignId}`;
    const list = byCampaign.get(key) ?? [];
    list.push(ad);
    byCampaign.set(key, list);
  }
  return [...byCampaign.entries()].map(([key, group]) =>
    aggregateSeedGroup(group, "campaigns", `campaign:${key}`, group[0].campaignName, days)
  );
}

function dummyDailySeries(
  spendMinorUnits: number,
  revenueMinorUnits: number
): AdsDashboardData["dailySeries"] {
  // Shape from the mockup (~13 points); scale to the filtered selection's totals.
  const spendDollars = [152, 158, 155, 162, 160, 166, 163, 168, 165, 170, 168, 172, 170];
  const revDollars = [148, 162, 146, 171, 168, 154, 175, 180, 166, 182, 178, 188, 192];
  // Thirteen sample days that end today.
  const dayLabel = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const today = Date.now();
  const labels = [29, 27, 24, 22, 19, 17, 14, 12, 9, 7, 4, 2, 0].map((daysAgo) =>
    dayLabel.format(new Date(today - daysAgo * 86_400_000))
  );
  const baseSpend = spendDollars.reduce((s, n) => s + n, 0);
  const baseRev = revDollars.reduce((s, n) => s + n, 0);
  const spendScale = baseSpend > 0 ? spendMinorUnits / 100 / baseSpend : 0;
  const revScale = baseRev > 0 ? revenueMinorUnits / 100 / baseRev : 0;
  return labels.map((dateLabel, i) => ({
    dateLabel,
    spendMinorUnits: dollarsToMinor(spendDollars[i] * spendScale),
    revenueMinorUnits: dollarsToMinor(revDollars[i] * revScale),
  }));
}

function getDummyAdsDashboardData(selection: AdsSelection): AdsDashboardData {
  const days = previousPeriodWindow(selection.period)?.days ?? 30;
  const filtered = filterDummyAds(selection);

  const facets = {
    adAccounts: [
      {
        accountId: DUMMY_ONE,
        displayName: "Ad account 1",
        timezoneName: "America/New_York",
        currency: "USD",
      },
      {
        accountId: DUMMY_TWO,
        displayName: "Ad account 2",
        timezoneName: "America/New_York",
        currency: "USD",
      },
    ],
    campaigns: [...new Set(DUMMY_ADS.map((a) => a.campaignName))],
    adsets: [...new Set(DUMMY_ADS.map((a) => a.adsetName))],
    ads: DUMMY_ADS.map((a) => a.name),
    salesPages: listAllSalesPageVersionOptions(),
  };

  const rows = rowsFromFlatAds(filtered, selection.level, days).sort(
    (a, b) => b.spendMinorUnits - a.spendMinorUnits
  );

  const totalsName =
    selection.level === "campaigns"
      ? "All campaigns"
      : selection.level === "adsets"
        ? "All ad sets"
        : "All ads";
  // Cards / chart sum the filtered ad grain (same source as the table).
  const spend = filtered.reduce((s, a) => s + a.spend, 0);
  const revenue = filtered.reduce((s, a) => s + a.revenue, 0);
  const newCustomers = filtered.reduce((s, a) => s + a.newCustomers, 0);
  const profit = revenue - spend;
  const roas = roasOf(revenue, spend);
  const cac = cacOf(spend, newCustomers);

  const isDrilledTwo =
    selection.adAccount === DUMMY_TWO &&
    (selection.campaign === DUMMY_CAMPAIGN || !selection.campaign) &&
    !selection.adset &&
    !selection.ad;

  const summary = {
    spend: {
      value: spend,
      comparison: isDrilledTwo
        ? pctComparison(spend, 6, days)
        : computeComparison(spend, spend / 1.106, days),
    },
    revenue: {
      value: revenue,
      comparison: isDrilledTwo
        ? pctComparison(revenue, -11, days)
        : computeComparison(revenue, revenue / 1.179, days),
    },
    profit: {
      value: profit,
      comparison: isDrilledTwo
        ? pctComparison(profit, -18, days)
        : computeComparison(Math.max(profit, 1), Math.max(profit, 1) / 1.256, days),
    },
    roas: {
      value: roas,
      comparison:
        isDrilledTwo && roas !== null
          ? pctComparison(roas, -9, days)
          : roas !== null
            ? computeComparison(roas, roas / 1.066, days)
            : null,
    },
    cac: {
      value: cac,
      comparison: isDrilledTwo
        ? pctComparison(cac ?? 0, 14, days, true)
        : cac !== null
          ? (() => {
              const c = computeComparison(cac, cac / 0.968, days);
              if (c) c.invertGood = true;
              return c;
            })()
          : null,
    },
  };

  // Totals row = same grain aggregation as the table (not a separate source).
  const tableTotals = sumRows(rows, selection.level, totalsName);

  return {
    mode: "dummy",
    adSpendAvailable: true,
    periodText: periodLabel(selection.period),
    selection,
    facets,
    summary,
    dailySeries: dummyDailySeries(spend, revenue),
    rows,
    totals: tableTotals,
  };
}

// ----------------------------------------------------------------------------
// Live
// ----------------------------------------------------------------------------

type SpendRow = {
  date: string;
  ad_account_id: string;
  campaign_id: string;
  campaign_name: string | null;
  adset_id: string;
  adset_name: string | null;
  ad_id: string;
  ad_name: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  effective_status: string | null;
};

function dateString(d: Date): string {
  return zonedDateStamp(d);
}

function normalizeStatus(raw: string | null): AdsDeliveryStatus {
  if (!raw) return "UNKNOWN";
  const u = raw.toUpperCase();
  if (u === "ACTIVE") return "ACTIVE";
  if (u.includes("PAUSE") || u === "CAMPAIGN_PAUSED" || u === "ADSET_PAUSED") return "PAUSED";
  if (u === "ACTIVE" || u === "WITH_ISSUES") return "ACTIVE";
  return "UNKNOWN";
}

function dominantStatus(statuses: AdsDeliveryStatus[]): AdsDeliveryStatus | null {
  if (statuses.length === 0) return null;
  if (statuses.some((s) => s === "ACTIVE")) return "ACTIVE";
  if (statuses.every((s) => s === "PAUSED")) return "PAUSED";
  return statuses[0] ?? null;
}

async function loadAllocatedSpendRowsFallback(
  admin: SupabaseClient,
  since: Date | null,
  until: Date | undefined,
  selection: AdsSelection
): Promise<SpendRow[]> {
  let query = admin
    .from("ad_spend")
    .select(
      "date, ad_account_id, campaign_id, campaign_name, adset_id, adset_name, ad_id, ad_name, spend, impressions, clicks, effective_status"
    );
  if (since) query = query.gte("date", dateString(since));
  if (until) query = query.lt("date", dateString(until));
  if (selection.adAccount) query = query.eq("ad_account_id", selection.adAccount);
  if (selection.campaign) {
    if (isMetaId(selection.campaign)) {
      query = query.eq("campaign_id", selection.campaign);
    } else {
      query = query.eq("campaign_name", selection.campaign);
    }
  }
  if (selection.adset) {
    if (isMetaId(selection.adset)) {
      query = query.eq("adset_id", selection.adset);
    } else {
      query = query.eq("adset_name", selection.adset);
    }
  }
  if (selection.ad) {
    if (isMetaId(selection.ad)) {
      query = query.eq("ad_id", selection.ad);
    } else {
      query = query.eq("ad_name", selection.ad);
    }
  }

  const { data, error } = await fetchPaged(query, { pageSize: 1000, maxRows: 50000 });
  if (error || !data || data.length === 0) return [];
  const rows = data as SpendRow[];

  const adIds = [...new Set(rows.map((r) => r.ad_id).filter(Boolean))];
  const visitorsByDateAdSpv = new Map<string, Set<string>>();
  const visitorsByDateAd = new Map<string, Set<string>>();

  if (adIds.length > 0) {
    let eventsQuery = reportingFrom(admin, "events")
      .select("created_at, ad_id, visitor_id, sales_page_version")
      .eq("event_name", "page_view")
      .in("page_path", [...SALES_PAGE_PATHS])
      .in("ad_id", adIds);
    if (since) eventsQuery = eventsQuery.gte("created_at", since.toISOString());
    if (until) eventsQuery = eventsQuery.lt("created_at", until.toISOString());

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

  return rows.map((r) => {
    const d = r.date;
    const adId = r.ad_id;
    const rawSpend = Number(r.spend) || 0;
    const totalSet = visitorsByDateAd.get(`${d}:${adId}`);
    const totalVisitors = totalSet ? totalSet.size : 0;

    let allocatedSpend = 0;
    if (totalVisitors > 0) {
      const spvSet = visitorsByDateAdSpv.get(`${d}:${adId}:${selection.salesPage}`);
      const spvVisitors = spvSet ? spvSet.size : 0;
      allocatedSpend = rawSpend * (spvVisitors / totalVisitors);
    } else {
      if (getActiveSalesPageVersionForDate(d) === selection.salesPage) {
        allocatedSpend = rawSpend;
      }
    }

    return {
      ...r,
      spend: allocatedSpend,
    };
  });
}

async function loadSpendRows(
  admin: SupabaseClient,
  since: Date | null,
  until: Date | undefined,
  selection: AdsSelection
): Promise<SpendRow[]> {
  if (selection.salesPage) {
    const { data, error } = await admin.rpc("admin_allocated_ad_spend", {
      p_since: since?.toISOString() ?? null,
      p_until: until?.toISOString() ?? null,
      p_sales_page: selection.salesPage,
      p_include_test: includeTestRows(),
      p_ad_account_id: selection.adAccount ?? null,
      p_campaign: selection.campaign ?? null,
      p_adset: selection.adset ?? null,
      p_ad: selection.ad ?? null,
    });
    if (!error && Array.isArray(data)) {
      return data as SpendRow[];
    }
    return loadAllocatedSpendRowsFallback(admin, since, until, selection);
  }

  let query = admin
    .from("ad_spend")
    .select(
      "date, ad_account_id, campaign_id, campaign_name, adset_id, adset_name, ad_id, ad_name, spend, impressions, clicks, effective_status"
    );
  if (since) query = query.gte("date", dateString(since));
  if (until) query = query.lt("date", dateString(until));
  if (selection.adAccount) query = query.eq("ad_account_id", selection.adAccount);
  if (selection.campaign) {
    if (isMetaId(selection.campaign)) {
      query = query.eq("campaign_id", selection.campaign);
    } else {
      query = query.eq("campaign_name", selection.campaign);
    }
  }
  if (selection.adset) {
    if (isMetaId(selection.adset)) {
      query = query.eq("adset_id", selection.adset);
    } else {
      query = query.eq("adset_name", selection.adset);
    }
  }
  if (selection.ad) {
    if (isMetaId(selection.ad)) {
      query = query.eq("ad_id", selection.ad);
    } else {
      query = query.eq("ad_name", selection.ad);
    }
  }

  const { data, error } = await fetchPaged(query, { pageSize: 1000, maxRows: 50000 });
  if (error) {
    console.error("Ads dashboard: failed to load ad_spend:", error.message);
    return [];
  }
  return (data ?? []) as SpendRow[];
}

type AggBucket = {
  id: string;
  name: string;
  level: AdsLevel;
  accountId: string;
  campaignId: string;
  campaignName: string;
  adsetId: string;
  adsetName: string;
  adId: string;
  adName: string;
  spendDollars: number;
  impressions: number;
  clicks: number;
  statuses: AdsDeliveryStatus[];
  byDate: Map<string, { spend: number; revenue: number }>;
};

function groupKey(level: AdsLevel, row: SpendRow): string {
  if (level === "campaigns") return `c:${row.campaign_id}`;
  if (level === "adsets") return `s:${row.adset_id}`;
  return `a:${row.ad_id}`;
}

function emptyLiveDashboard(
  mode: AdsDashboardMode,
  selection: AdsSelection,
  facets: AdsDashboardData["facets"],
  adSpendAvailable: boolean
): AdsDashboardData {
  const emptyTotals = enrichRow({
    id: "totals",
    name: "All",
    level: selection.level,
    delivery: null,
    spendMinorUnits: 0,
    visitors: 0,
    metaClicks: 0,
    newCustomers: 0,
    revenueMinorUnits: 0,
    profitComparison: null,
    profitTrend7d: [],
  });
  return {
    mode,
    adSpendAvailable,
    periodText: periodLabel(selection.period),
    selection,
    facets,
    summary: {
      spend: { value: adSpendAvailable ? 0 : null, comparison: null },
      revenue: { value: 0, comparison: null },
      profit: { value: adSpendAvailable ? 0 : null, comparison: null },
      roas: { value: null, comparison: null },
      cac: { value: null, comparison: null },
    },
    dailySeries: [],
    rows: [],
    totals: emptyTotals,
  };
}

async function getLiveAdsDashboardData(selection: AdsSelection): Promise<AdsDashboardData> {
  const admin = createAdminClient();
  const { since, until } = periodBounds(selection.period);
  const prev = previousPeriodWindow(selection.period);

  const [adSpendAvailable, dashboardFacets] = await Promise.all([
    hasAdSpendInPeriod(admin, since, until ?? undefined),
    listDashboardFacets(admin, {
      period: selection.period,
      utm: {
        source: null,
        medium: null,
        campaign: selection.campaign,
        content: selection.adset,
        term: selection.ad,
        adAccount: selection.adAccount,
        salesPage: selection.salesPage,
      },
    }),
  ]);

  const spendRows = adSpendAvailable ? await loadSpendRows(admin, since, until ?? undefined, selection) : [];

  const facets: AdsDashboardData["facets"] = {
    adAccounts: dashboardFacets.adAccounts,
    campaigns: dashboardFacets.campaigns,
    adsets: dashboardFacets.adsets,
    ads: dashboardFacets.ads,
    salesPages: dashboardFacets.salesPages,
  };

  if (!adSpendAvailable) {
    return emptyLiveDashboard("live", selection, facets, false);
  }

  const buckets = new Map<string, AggBucket>();
  for (const row of spendRows) {
    const status = normalizeStatus(row.effective_status);
    if (selection.delivery === "active" && status !== "ACTIVE") continue;
    if (selection.delivery === "paused" && status !== "PAUSED") continue;

    const key = groupKey(selection.level, row);
    let bucket = buckets.get(key);
    if (!bucket) {
      const name =
        selection.level === "campaigns"
          ? row.campaign_name || row.campaign_id
          : selection.level === "adsets"
            ? row.adset_name || row.adset_id
            : row.ad_name || row.ad_id;
      bucket = {
        id: key,
        name,
        level: selection.level,
        accountId: row.ad_account_id,
        campaignId: row.campaign_id,
        campaignName: row.campaign_name || row.campaign_id,
        adsetId: row.adset_id,
        adsetName: row.adset_name || row.adset_id,
        adId: row.ad_id,
        adName: row.ad_name || row.ad_id,
        spendDollars: 0,
        impressions: 0,
        clicks: 0,
        statuses: [],
        byDate: new Map(),
      };
      buckets.set(key, bucket);
    }
    bucket.spendDollars += Number(row.spend) || 0;
    bucket.impressions += Number(row.impressions) || 0;
    bucket.clicks += Number(row.clicks) || 0;
    bucket.statuses.push(status);
    const day = bucket.byDate.get(row.date) ?? { spend: 0, revenue: 0 };
    day.spend += dollarsToMinor(Number(row.spend) || 0);
    bucket.byDate.set(row.date, day);
  }

  // Meta ID sets for first-party joins.
  const campaignIds = [...new Set(spendRows.map((r) => r.campaign_id))];
  const adsetIds = [...new Set(spendRows.map((r) => r.adset_id))];
  const adIds = [...new Set(spendRows.map((r) => r.ad_id))];

  // Visitors by Meta ID (sales-page page_views).
  const visitorsByCampaign = new Map<string, Set<string>>();
  const visitorsByAdset = new Map<string, Set<string>>();
  const visitorsByAd = new Map<string, Set<string>>();

  if (campaignIds.length > 0) {
    for (let i = 0; i < campaignIds.length; i += 200) {
      const chunk = campaignIds.slice(i, i + 200);
      let q = reportingFrom(admin, "events")
        .select("visitor_id, campaign_id, adset_id, ad_id")
        .eq("event_name", "page_view")
        .in("page_path", [...SALES_PAGE_PATHS])
        .in("campaign_id", chunk);
      if (since) q = q.gte("created_at", since.toISOString());
      if (until) q = q.lt("created_at", until.toISOString());
      if (selection.salesPage) {
        if (selection.salesPage === DEFAULT_SALES_PAGE_VERSION_STAMP) {
          q = q.or(
            `sales_page_version.eq.${DEFAULT_SALES_PAGE_VERSION_STAMP},sales_page_version.is.null`
          );
        } else {
          q = q.eq("sales_page_version", selection.salesPage);
        }
      }
      const { data, error } = await fetchPaged(q, { pageSize: 1000, maxRows: 20000 });
      if (error) {
        console.error("Ads dashboard: visitors query failed:", error.message);
        continue;
      }
      for (const row of (data ?? []) as Record<string, unknown>[]) {
        const visitorId = row.visitor_id as string | null;
        if (!visitorId) continue;
        const cId = row.campaign_id as string | null;
        const sId = row.adset_id as string | null;
        const aId = row.ad_id as string | null;
        if (cId) {
          const set = visitorsByCampaign.get(cId) ?? new Set();
          set.add(visitorId);
          visitorsByCampaign.set(cId, set);
        }
        if (sId) {
          const set = visitorsByAdset.get(sId) ?? new Set();
          set.add(visitorId);
          visitorsByAdset.set(sId, set);
        }
        if (aId) {
          const set = visitorsByAd.get(aId) ?? new Set();
          set.add(visitorId);
          visitorsByAd.set(aId, set);
        }
      }
    }
  }

  // Revenue + new customers from checkout_attribution × purchases / events.
  const revenueByCampaign = new Map<string, number>();
  const revenueByAdset = new Map<string, number>();
  const revenueByAd = new Map<string, number>();
  const ncByCampaign = new Map<string, number>();
  const ncByAdset = new Map<string, number>();
  const ncByAd = new Map<string, number>();
  const revenueByDate = new Map<string, number>();

  type AttrRow = {
    stripe_checkout_session_id: string;
    campaign_id: string | null;
    adset_id: string | null;
    ad_id: string | null;
  };

  const attrs: AttrRow[] = [];
  if (campaignIds.length > 0) {
    for (let i = 0; i < campaignIds.length; i += 200) {
      const chunk = campaignIds.slice(i, i + 200);
      let attrQuery = reportingFrom(admin, "checkout_attribution")
        .select("stripe_checkout_session_id, campaign_id, adset_id, ad_id, sales_page_version")
        .in("campaign_id", chunk);
      if (selection.salesPage) {
        if (selection.salesPage === DEFAULT_SALES_PAGE_VERSION_STAMP) {
          attrQuery = attrQuery.or(
            `sales_page_version.eq.${DEFAULT_SALES_PAGE_VERSION_STAMP},sales_page_version.is.null`
          );
        } else {
          attrQuery = attrQuery.eq("sales_page_version", selection.salesPage);
        }
      }
      const { data, error } = await fetchPaged(attrQuery, { pageSize: 1000, maxRows: 20000 });
      if (error) {
        console.error("Ads dashboard: attribution query failed:", error.message);
        continue;
      }
      for (const row of data ?? []) {
        attrs.push(row as AttrRow);
      }
    }
  }

  const sessionToMeta = new Map<
    string,
    { campaignId: string | null; adsetId: string | null; adId: string | null }
  >();
  for (const row of attrs) {
    sessionToMeta.set(row.stripe_checkout_session_id, {
      campaignId: row.campaign_id,
      adsetId: row.adset_id,
      adId: row.ad_id,
    });
  }

function toSalesPageUtmFilter(salesPage: string | null): UtmFilter | undefined {
  if (!salesPage) return undefined;
  return {
    source: null,
    medium: null,
    campaign: null,
    content: null,
    term: null,
    adAccount: null,
    salesPage,
  };
}

  // Revenue from single-source revenue query.
  const revenueRows = await getAttributedRevenueRows(admin, {
    since,
    until: until ?? undefined,
    utm: toSalesPageUtmFilter(selection.salesPage),
    productType: "one_time",
  });

  for (const row of revenueRows) {
    if (selection.adAccount && row.campaignId) {
      const matchAccount = spendRows.find((s) => s.campaign_id === row.campaignId)?.ad_account_id;
      if (matchAccount && matchAccount !== selection.adAccount) continue;
    }
    if (selection.campaign) {
      const matchCamp = spendRows.find((s) => s.campaign_id === row.campaignId);
      if (matchCamp && matchCamp.campaign_name !== selection.campaign) continue;
      if (!matchCamp && row.utmCampaign !== selection.campaign) continue;
    }
    if (selection.adset) {
      const matchSet = spendRows.find((s) => s.adset_id === row.adsetId);
      if (matchSet && matchSet.adset_name !== selection.adset) continue;
    }
    if (selection.ad) {
      const matchAd = spendRows.find((s) => s.ad_id === row.adId);
      if (matchAd && matchAd.ad_name !== selection.ad) continue;
    }

    if (row.campaignId) {
      revenueByCampaign.set(
        row.campaignId,
        (revenueByCampaign.get(row.campaignId) ?? 0) + row.amount
      );
    }
    if (row.adsetId) {
      revenueByAdset.set(row.adsetId, (revenueByAdset.get(row.adsetId) ?? 0) + row.amount);
    }
    if (row.adId) {
      revenueByAd.set(row.adId, (revenueByAd.get(row.adId) ?? 0) + row.amount);
    }
    const day = zonedDateStamp(row.purchasedAtDate);
    revenueByDate.set(day, (revenueByDate.get(day) ?? 0) + row.amount);
  }

  // New customers = first succeeded purchase in window with matching attribution.
  const purchQuery = reportingFrom(admin, "purchases")
    .select("customer_id, created_at, stripe_checkout_session_id")
    .eq("status", "succeeded")
    .order("created_at", { ascending: true });
  const { data: purchases, error: purchError } = await fetchPaged(purchQuery, {
    pageSize: 1000,
    maxRows: 20000,
  });
  if (purchError) {
    console.error("Ads dashboard: purchases query failed:", purchError.message);
  } else {
    const firstByCustomer = new Map<string, { at: string; session: string | null }>();
    for (const row of purchases ?? []) {
      const customerId = row.customer_id as string;
      if (firstByCustomer.has(customerId)) continue;
      firstByCustomer.set(customerId, {
        at: row.created_at as string,
        session: (row.stripe_checkout_session_id as string | null) ?? null,
      });
    }
    const sinceMs = since?.getTime() ?? null;
    for (const { at, session } of firstByCustomer.values()) {
      const t = new Date(at).getTime();
      if (sinceMs !== null && t < sinceMs) continue;
      if (!session) continue;
      const meta = sessionToMeta.get(session);
      if (!meta) continue;
      if (meta.campaignId) {
        ncByCampaign.set(meta.campaignId, (ncByCampaign.get(meta.campaignId) ?? 0) + 1);
      }
      if (meta.adsetId) {
        ncByAdset.set(meta.adsetId, (ncByAdset.get(meta.adsetId) ?? 0) + 1);
      }
      if (meta.adId) {
        ncByAd.set(meta.adId, (ncByAd.get(meta.adId) ?? 0) + 1);
      }
    }
  }

  // Previous-period spend for summary comparisons.
  let prevSpend = 0;
  let prevRevenue = 0;
  let prevNc = 0;
  if (prev) {
    const prevRows = await loadSpendRows(admin, prev.start, prev.end, selection);
    for (const row of prevRows) {
      const status = normalizeStatus(row.effective_status);
      if (selection.delivery === "active" && status !== "ACTIVE") continue;
      if (selection.delivery === "paused" && status !== "PAUSED") continue;
      prevSpend += dollarsToMinor(Number(row.spend) || 0);
    }
    // Previous revenue from single-source revenue query.
    const prevRevenueRows = await getAttributedRevenueRows(admin, {
      since: prev.start,
      until: prev.end,
      utm: toSalesPageUtmFilter(selection.salesPage),
      productType: "one_time",
    });
    for (const row of prevRevenueRows) {
      if (selection.campaign) {
        const matchCamp = prevRows.find((s) => s.campaign_id === row.campaignId);
        if (matchCamp && matchCamp.campaign_name !== selection.campaign) continue;
        if (!matchCamp && row.utmCampaign !== selection.campaign) continue;
      }
      if (selection.adset) {
        const matchSet = prevRows.find((s) => s.adset_id === row.adsetId);
        if (matchSet && matchSet.adset_name !== selection.adset) continue;
      }
      if (selection.ad) {
        const matchAd = prevRows.find((s) => s.ad_id === row.adId);
        if (matchAd && matchAd.ad_name !== selection.ad) continue;
      }
      prevRevenue += row.amount;
    }
  }

  const rows: AdsRow[] = [];
  for (const bucket of buckets.values()) {
    const spendMinor = dollarsToMinor(bucket.spendDollars);
    let visitors = 0;
    let revenue = 0;
    let newCustomers = 0;
    if (selection.level === "campaigns") {
      visitors = visitorsByCampaign.get(bucket.campaignId)?.size ?? 0;
      revenue = revenueByCampaign.get(bucket.campaignId) ?? 0;
      newCustomers = ncByCampaign.get(bucket.campaignId) ?? 0;
    } else if (selection.level === "adsets") {
      visitors = visitorsByAdset.get(bucket.adsetId)?.size ?? 0;
      revenue = revenueByAdset.get(bucket.adsetId) ?? 0;
      newCustomers = ncByAdset.get(bucket.adsetId) ?? 0;
    } else {
      visitors = visitorsByAd.get(bucket.adId)?.size ?? 0;
      revenue = revenueByAd.get(bucket.adId) ?? 0;
      newCustomers = ncByAd.get(bucket.adId) ?? 0;
    }

    // 7d profit trend from daily spend vs revenue (revenue only on totals daily).
    const last7: number[] = [];
    const today = zonedDateStamp();
    for (let i = 6; i >= 0; i--) {
      const key = addCalendarDays(today, -i);
      const daySpend = bucket.byDate.get(key)?.spend ?? 0;
      // Per-bucket daily revenue not tracked — approximate flat share.
      last7.push(0 - daySpend);
    }

    rows.push(
      enrichRow({
        id: bucket.id,
        name: bucket.name,
        level: selection.level,
        delivery: dominantStatus(bucket.statuses),
        spendMinorUnits: spendMinor,
        visitors,
        metaClicks: bucket.clicks,
        newCustomers,
        revenueMinorUnits: revenue,
        profitComparison: null,
        profitTrend7d: last7,
        impressions: bucket.impressions,
        clickedBuy: undefined,
        registered: undefined,
        frequency: null,
        campaignName: bucket.campaignName,
        adsetName: bucket.adsetName,
        adName: bucket.adName,
        accountId: bucket.accountId,
        revPerCustomer30d: null,
        revPerCustomer60d: null,
        revPerCustomer90d: null,
        lifetimeValue: null,
        ltvCac: null,
      })
    );
  }

  rows.sort((a, b) => b.spendMinorUnits - a.spendMinorUnits);

  const totals = sumRows(
    rows,
    selection.level,
    selection.level === "campaigns"
      ? "All campaigns"
      : selection.level === "adsets"
        ? "All ad sets"
        : "All ads"
  );

  const spend = totals.spendMinorUnits;
  const revenue = totals.revenueMinorUnits;
  const profit = totals.profitMinorUnits;
  const roas = totals.roas;
  const cac = totals.cacMinorUnits;
  const days = prev?.days ?? 30;

  // Daily series for selection.
  const dayMap = new Map<string, { spend: number; revenue: number }>();
  for (const row of spendRows) {
    const status = normalizeStatus(row.effective_status);
    if (selection.delivery === "active" && status !== "ACTIVE") continue;
    if (selection.delivery === "paused" && status !== "PAUSED") continue;
    const cur = dayMap.get(row.date) ?? { spend: 0, revenue: 0 };
    cur.spend += dollarsToMinor(Number(row.spend) || 0);
    dayMap.set(row.date, cur);
  }
  for (const [day, rev] of revenueByDate) {
    const cur = dayMap.get(day) ?? { spend: 0, revenue: 0 };
    cur.revenue += rev;
    dayMap.set(day, cur);
  }
  const dailySeries = [...dayMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({
      dateLabel: formatChartDayLabel(date),
      spendMinorUnits: v.spend,
      revenueMinorUnits: v.revenue,
    }));

  const spendCmp = prev ? computeComparison(spend, prevSpend, days) : null;
  const revenueCmp = prev ? computeComparison(revenue, prevRevenue, days) : null;
  const profitCmp = prev ? computeComparison(profit, prevRevenue - prevSpend, days) : null;
  const prevRoas = roasOf(prevRevenue, prevSpend);
  const roasCmp =
    prev && roas !== null && prevRoas !== null ? computeComparison(roas, prevRoas, days) : null;
  const prevCac = cacOf(prevSpend, prevNc);
  let cacCmp =
    prev && cac !== null && prevCac !== null ? computeComparison(cac, prevCac, days) : null;
  if (cacCmp) cacCmp.invertGood = true;

  return {
    mode: "live",
    adSpendAvailable: true,
    periodText: periodLabel(selection.period),
    selection,
    facets,
    summary: {
      spend: { value: spend, comparison: spendCmp },
      revenue: { value: revenue, comparison: revenueCmp },
      profit: { value: profit, comparison: profitCmp },
      roas: { value: roas, comparison: roasCmp },
      cac: { value: cac, comparison: cacCmp },
    },
    dailySeries,
    rows,
    totals,
  };
}

export async function getAdsDashboardData(
  mode: AdsDashboardMode,
  selection: AdsSelection,
  includeTest = false
): Promise<AdsDashboardData> {
  if (mode === "dummy") return getDummyAdsDashboardData(selection);
  return runWithIncludeTest(includeTest, () =>
    getLiveAdsDashboardData(selection)
  );
}

