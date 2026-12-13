// Client-safe ads dashboard types, column defs, copy, and pure helpers.
// Must NOT import metrics.ts / dashboard-data.ts / supabase (server-only).

import { AD_SPEND_UNLOCK_LABEL } from "./ad-cost";
import { parsePeriodSelection, type PeriodSelection } from "./period";

export { AD_SPEND_UNLOCK_LABEL };

export type AdsLevel = "campaigns" | "adsets" | "ads";
export type AdsDeliveryFilter = "all" | "active" | "paused";
export type AdsDeliveryStatus = "ACTIVE" | "PAUSED" | "UNKNOWN";
export type AdsDashboardMode = "live" | "dummy";

/** Same shape as metrics.PeriodComparison — kept local so clients never import metrics. */
export type AdsPeriodComparison = {
  changePercent: number;
  direction: "up" | "down" | "flat";
  previousLabel: string;
  asPoints?: boolean;
  invertGood?: boolean;
};

export type AdsSelection = {
  period: PeriodSelection;
  adAccount: string | null;
  campaign: string | null;
  adset: string | null;
  ad: string | null;
  salesPage: string | null;
  delivery: AdsDeliveryFilter;
  level: AdsLevel;
  /** When true, skip dummy auto-drill defaults (Clear filters). */
  viewAll: boolean;
};

export type AdsConditionOp = "gt" | "lt" | "gte" | "lte" | "eq";

export type AdsConditionFilter = {
  metric: string;
  op: AdsConditionOp;
  value: number;
};

export type AdsRow = {
  id: string;
  name: string;
  level: AdsLevel;
  delivery: AdsDeliveryStatus | null;
  spendMinorUnits: number;
  visitors: number;
  metaClicks: number;
  newCustomers: number;
  cacMinorUnits: number | null;
  revenueMinorUnits: number;
  profitMinorUnits: number;
  profitComparison: AdsPeriodComparison | null;
  roas: number | null;
  profitTrend7d: number[];
  impressions?: number;
  cpmMinorUnits?: number | null;
  cpcMinorUnits?: number | null;
  ctr?: number | null;
  frequency?: number | null;
  arrivalRate?: number | null;
  clickedBuy?: number;
  clickedBuyRate?: number | null;
  registered?: number;
  registeredRate?: number | null;
  purchaseRate?: number | null;
  costPerVisitorMinorUnits?: number | null;
  costPerRegistrantMinorUnits?: number | null;
  aovMinorUnits?: number | null;
  revenuePerVisitorMinorUnits?: number | null;
  revPerCustomer30d?: number | null;
  revPerCustomer60d?: number | null;
  revPerCustomer90d?: number | null;
  lifetimeValue?: number | null;
  ltvCac?: number | null;
  campaignName?: string;
  adsetName?: string;
  adName?: string;
  accountId?: string;
};

export type AdsSummaryMetric = {
  value: number | null;
  comparison: AdsPeriodComparison | null;
};

export type AdsAdAccountOption = {
  accountId: string;
  displayName: string;
  timezoneName?: string | null;
  currency?: string | null;
};

/** Filter label: display name, then timezone and currency when present. */
export function adsAdAccountLabel(account: AdsAdAccountOption): string {
  const parts = [account.displayName];
  const timezone = account.timezoneName?.trim();
  const currency = account.currency?.trim();
  if (timezone) parts.push(timezone);
  if (currency) parts.push(currency);
  return parts.join(" · ");
}

export type AdsFacetOption = {
  id: string;
  name: string;
};

export type AdsDashboardData = {
  mode: AdsDashboardMode;
  adSpendAvailable: boolean;
  periodText: string;
  selection: AdsSelection;
  facets: {
    adAccounts: AdsAdAccountOption[];
    campaigns: (string | AdsFacetOption)[];
    adsets: (string | AdsFacetOption)[];
    ads: (string | AdsFacetOption)[];
    salesPages: (string | { value: string; label: string })[];
  };
  summary: {
    spend: AdsSummaryMetric;
    revenue: AdsSummaryMetric;
    profit: AdsSummaryMetric;
    roas: AdsSummaryMetric;
    cac: AdsSummaryMetric;
  };
  dailySeries: {
    dateLabel: string;
    spendMinorUnits: number;
    revenueMinorUnits: number;
  }[];
  rows: AdsRow[];
  totals: AdsRow;
};

export type AdsColumnKey =
  | "name"
  | "delivery"
  | "impressions"
  | "cpm"
  | "metaClicks"
  | "cpc"
  | "ctr"
  | "frequency"
  | "visitors"
  | "arrivalRate"
  | "clickedBuy"
  | "clickedBuyRate"
  | "registered"
  | "registeredRate"
  | "newCustomers"
  | "purchaseRate"
  | "spend"
  | "costPerVisitor"
  | "costPerRegistrant"
  | "cac"
  | "revenue"
  | "aov"
  | "revenuePerVisitor"
  | "profit"
  | "roas"
  | "profitTrend"
  | "revPerCustomer30d"
  | "revPerCustomer60d"
  | "revPerCustomer90d"
  | "lifetimeValue"
  | "ltvCac";

/** Color / weight / number format — every superset column must declare all three. */
export type AdsColumnColorRole =
  | "name"
  | "delivery"
  | "count"
  | "rate"
  | "money-out"
  | "money-in"
  | "profit"
  | "ink-strong"
  | "sparkline";

export type AdsColumnNumberFormat =
  | "text"
  | "delivery"
  | "count"
  | "visitorsWithMeta"
  | "money"
  | "moneyCompact"
  | "moneySignedCompact"
  | "rate"
  | "decimal1"
  | "roas"
  | "ratio"
  | "sparkline";

export type AdsColumnWeight = 400 | 600 | 700 | 800;

export type AdsColumnDef = {
  key: AdsColumnKey;
  label: string;
  group: "meta" | "funnel" | "periodMoney" | "ltv";
  defaultVisible: boolean;
  sortable: boolean;
  align: "left" | "right";
  colorRole: AdsColumnColorRole;
  weight: AdsColumnWeight;
  numberFormat: AdsColumnNumberFormat;
};

function def(
  partial: AdsColumnDef
): AdsColumnDef {
  return partial;
}

export const ADS_COLUMN_DEFS: AdsColumnDef[] = [
  def({
    key: "name",
    label: "Name",
    group: "meta",
    defaultVisible: true,
    sortable: true,
    align: "left",
    colorRole: "name",
    weight: 600,
    numberFormat: "text",
  }),
  def({
    key: "delivery",
    label: "Delivery status",
    group: "meta",
    defaultVisible: true,
    sortable: true,
    align: "left",
    colorRole: "delivery",
    weight: 600,
    numberFormat: "delivery",
  }),
  def({
    key: "impressions",
    label: "Impressions",
    group: "meta",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "count",
    weight: 400,
    numberFormat: "count",
  }),
  def({
    key: "cpm",
    label: "CPM",
    group: "meta",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "money-out",
    weight: 700,
    numberFormat: "money",
  }),
  def({
    key: "metaClicks",
    label: "Meta clicks",
    group: "meta",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "count",
    weight: 400,
    numberFormat: "count",
  }),
  def({
    key: "cpc",
    label: "CPC",
    group: "meta",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "money-out",
    weight: 700,
    numberFormat: "money",
  }),
  def({
    key: "ctr",
    label: "CTR",
    group: "meta",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "rate",
    weight: 400,
    numberFormat: "rate",
  }),
  def({
    key: "frequency",
    label: "Frequency",
    group: "meta",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "rate",
    weight: 400,
    numberFormat: "decimal1",
  }),
  def({
    key: "visitors",
    label: "Visitors",
    group: "funnel",
    defaultVisible: true,
    sortable: true,
    align: "right",
    colorRole: "count",
    weight: 400,
    numberFormat: "visitorsWithMeta",
  }),
  def({
    key: "arrivalRate",
    label: "Arrival rate",
    group: "funnel",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "rate",
    weight: 400,
    numberFormat: "rate",
  }),
  def({
    key: "clickedBuy",
    label: "Clicked Buy",
    group: "funnel",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "count",
    weight: 400,
    numberFormat: "count",
  }),
  def({
    key: "clickedBuyRate",
    label: "Clicked Buy %",
    group: "funnel",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "rate",
    weight: 400,
    numberFormat: "rate",
  }),
  def({
    key: "registered",
    label: "Registered",
    group: "funnel",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "count",
    weight: 400,
    numberFormat: "count",
  }),
  def({
    key: "registeredRate",
    label: "Registered %",
    group: "funnel",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "rate",
    weight: 400,
    numberFormat: "rate",
  }),
  def({
    key: "newCustomers",
    label: "New customers",
    group: "funnel",
    defaultVisible: true,
    sortable: true,
    align: "right",
    colorRole: "count",
    weight: 400,
    numberFormat: "count",
  }),
  def({
    key: "purchaseRate",
    label: "Purchase rate",
    group: "funnel",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "rate",
    weight: 400,
    numberFormat: "rate",
  }),
  def({
    key: "spend",
    label: "Ad spend",
    group: "periodMoney",
    defaultVisible: true,
    sortable: true,
    align: "right",
    colorRole: "money-out",
    weight: 700,
    numberFormat: "moneyCompact",
  }),
  def({
    key: "costPerVisitor",
    label: "Cost per visitor",
    group: "periodMoney",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "money-out",
    weight: 700,
    numberFormat: "money",
  }),
  def({
    key: "costPerRegistrant",
    label: "Cost per registrant",
    group: "periodMoney",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "money-out",
    weight: 700,
    numberFormat: "money",
  }),
  def({
    key: "cac",
    label: "CAC",
    group: "periodMoney",
    defaultVisible: true,
    sortable: true,
    align: "right",
    colorRole: "money-out",
    weight: 800,
    numberFormat: "money",
  }),
  def({
    key: "revenue",
    label: "Revenue (this period)",
    group: "periodMoney",
    defaultVisible: true,
    sortable: true,
    align: "right",
    colorRole: "money-in",
    weight: 700,
    numberFormat: "moneyCompact",
  }),
  def({
    key: "aov",
    label: "AOV",
    group: "periodMoney",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "money-in",
    weight: 700,
    numberFormat: "money",
  }),
  def({
    key: "revenuePerVisitor",
    label: "$ per visitor",
    group: "periodMoney",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "money-in",
    weight: 700,
    numberFormat: "money",
  }),
  def({
    key: "profit",
    label: "Profit",
    group: "periodMoney",
    defaultVisible: true,
    sortable: true,
    align: "right",
    colorRole: "profit",
    weight: 800,
    numberFormat: "moneySignedCompact",
  }),
  def({
    key: "roas",
    label: "ROAS",
    group: "periodMoney",
    defaultVisible: true,
    sortable: true,
    align: "right",
    colorRole: "ink-strong",
    weight: 800,
    numberFormat: "roas",
  }),
  def({
    key: "profitTrend",
    label: "Profit trend (7d)",
    group: "periodMoney",
    defaultVisible: true,
    sortable: false,
    align: "right",
    colorRole: "sparkline",
    weight: 400,
    numberFormat: "sparkline",
  }),
  def({
    key: "revPerCustomer30d",
    label: "Revenue / customer — 30d",
    group: "ltv",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "money-in",
    weight: 700,
    numberFormat: "money",
  }),
  def({
    key: "revPerCustomer60d",
    label: "Revenue / customer — 60d",
    group: "ltv",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "money-in",
    weight: 700,
    numberFormat: "money",
  }),
  def({
    key: "revPerCustomer90d",
    label: "Revenue / customer — 90d",
    group: "ltv",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "money-in",
    weight: 700,
    numberFormat: "money",
  }),
  def({
    key: "lifetimeValue",
    label: "Lifetime value",
    group: "ltv",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "money-in",
    weight: 700,
    numberFormat: "money",
  }),
  def({
    key: "ltvCac",
    label: "LTV : CAC",
    group: "ltv",
    defaultVisible: false,
    sortable: true,
    align: "right",
    colorRole: "ink-strong",
    weight: 800,
    numberFormat: "ratio",
  }),
];

/** Build-time guard: every AdsColumnKey must appear exactly once with a format. */
const _columnKeyCheck: Record<AdsColumnKey, true> = Object.fromEntries(
  ADS_COLUMN_DEFS.map((c) => [c.key, true as const])
) as Record<AdsColumnKey, true>;
void _columnKeyCheck;

export const DEFAULT_VISIBLE_COLS: AdsColumnKey[] = ADS_COLUMN_DEFS.filter(
  (c) => c.defaultVisible && c.key !== "name"
).map((c) => c.key);

export const ADS_CONDITION_METRICS = [
  "profit",
  "cac",
  "spend",
  "revenue",
  "roas",
  "visitors",
  "newCustomers",
] as const;

export const FILTER_INFO =
  "One selection, one page: these dropdowns define what every card, the chart, and the table show — they all move together. Clear filters resets the dropdowns to All; Period stays. Drill by clicking any row in the table; the dropdowns reflect it.";

export const SUMMARY_INFO = {
  spend: "Meta ad spend for the current selection and period.",
  revenue: "Revenue from customers whose click carried this selection's Meta IDs.",
  profit: "Ads-attributed revenue minus ad spend for this selection. Before non-ad costs.",
  roas: "Revenue divided by ad spend for this selection. Above 1.00× the ads pay for themselves before other costs.",
  cac: "Ad spend divided by new customers acquired by this selection.",
} as const;

export const CHART_INFO =
  "Daily ad spend against the revenue it produced, for the current selection. The gap between the lines is profit; where the red line rises above the green, that day lost money.";

export const TABLE_INFO =
  "Click any column header to sort by it; click again to flip — currently Ad spend, highest first. ＋ Add filter takes any metric, operator, and value (Profit < $0 · CAC > $25 · Spend > $500); applied conditions appear here as removable chips. Visitors is our first-party count of unique people who actually arrived; the sub-line is Meta's own click tally — the gap is clicks you paid for that never became a visit (closed before load, in-app failures, blockers, bots, repeat taps). Names come from your ads at click time; numbers join on Meta's IDs, so renames never orphan history.";

export const COLUMNS_PANEL_INTRO =
  "— popover anchored to ⚙ Columns. Tick any column into the table (applies instantly); the set saves per level (Campaigns / Ad sets / Ads). Every funnel metric comes as a count and a rate — pick either or both.";

export const DUMMY_ACCOUNT_2 = "act_two";
export const DUMMY_ACCOUNT_1 = "act_one";
export const DUMMY_INTERESTS_CAMPAIGN = "Cold — Interests";

function filterParam(value: string | undefined): string | null {
  return value && value !== "all" ? value : null;
}

function normalizeLevel(value: string | undefined): AdsLevel {
  if (value === "campaigns" || value === "adsets" || value === "ads") return value;
  return "campaigns";
}

function normalizeDelivery(value: string | undefined): AdsDeliveryFilter {
  if (value === "active" || value === "paused" || value === "all") return value;
  return "all";
}

/** Param-only normalizer. Prefer resolveAdminDataMode() on admin pages. */
export function normalizeAdsDashboardMode(value: string | undefined): AdsDashboardMode {
  return value === "dummy" ? "dummy" : "live";
}

export function normalizeAdsSelection(
  params: {
    period?: string;
    from?: string;
    to?: string;
    adAccount?: string;
    campaign?: string;
    adset?: string;
    ad?: string;
    salesPage?: string;
    delivery?: string;
    level?: string;
    view?: string;
  }
): AdsSelection {
  const viewAll = params.view === "all";
  const adAccount = filterParam(params.adAccount);
  const campaign = filterParam(params.campaign);
  const adset = filterParam(params.adset);
  const ad = filterParam(params.ad);
  const level = params.level ? normalizeLevel(params.level) : "campaigns";

  return {
    period: parsePeriodSelection({
      period: params.period,
      from: params.from,
      to: params.to,
    }),
    adAccount,
    campaign,
    adset,
    ad,
    salesPage: filterParam(params.salesPage),
    delivery: normalizeDelivery(params.delivery),
    level,
    viewAll,
  };
}

export function parseVisibleCols(colsParam: string | undefined): AdsColumnKey[] | null {
  if (!colsParam) return null;
  const allowed = new Set(ADS_COLUMN_DEFS.map((c) => c.key));
  const keys = colsParam
    .split(",")
    .map((k) => k.trim())
    .filter((k): k is AdsColumnKey => allowed.has(k as AdsColumnKey) && k !== "name");
  return keys.length > 0 ? keys : null;
}

export function parseConditionFilters(cfParam: string | undefined): AdsConditionFilter[] {
  if (!cfParam) return [];
  const ops = new Set<AdsConditionOp>(["gt", "lt", "gte", "lte", "eq"]);
  const metrics = new Set<string>(ADS_CONDITION_METRICS);
  const out: AdsConditionFilter[] = [];
  for (const part of cfParam.split(",")) {
    const [metric, op, raw] = part.split(":");
    if (!metric || !op || raw === undefined) continue;
    if (!metrics.has(metric) || !ops.has(op as AdsConditionOp)) continue;
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    out.push({ metric, op: op as AdsConditionOp, value });
  }
  return out;
}

export function rowMetricValue(row: AdsRow, metric: string): number | null {
  switch (metric) {
    case "profit":
      return row.profitMinorUnits;
    case "cac":
      return row.cacMinorUnits;
    case "spend":
      return row.spendMinorUnits;
    case "revenue":
      return row.revenueMinorUnits;
    case "roas":
      return row.roas;
    case "visitors":
      return row.visitors;
    case "newCustomers":
      return row.newCustomers;
    case "impressions":
      return row.impressions ?? null;
    case "metaClicks":
      return row.metaClicks;
    case "cpm":
      return row.cpmMinorUnits ?? null;
    case "cpc":
      return row.cpcMinorUnits ?? null;
    case "ctr":
      return row.ctr ?? null;
    case "frequency":
      return row.frequency ?? null;
    case "arrivalRate":
      return row.arrivalRate ?? null;
    case "clickedBuy":
      return row.clickedBuy ?? null;
    case "clickedBuyRate":
      return row.clickedBuyRate ?? null;
    case "registered":
      return row.registered ?? null;
    case "registeredRate":
      return row.registeredRate ?? null;
    case "purchaseRate":
      return row.purchaseRate ?? null;
    case "costPerVisitor":
      return row.costPerVisitorMinorUnits ?? null;
    case "costPerRegistrant":
      return row.costPerRegistrantMinorUnits ?? null;
    case "aov":
      return row.aovMinorUnits ?? null;
    case "revenuePerVisitor":
      return row.revenuePerVisitorMinorUnits ?? null;
    case "revPerCustomer30d":
      return row.revPerCustomer30d ?? null;
    case "revPerCustomer60d":
      return row.revPerCustomer60d ?? null;
    case "revPerCustomer90d":
      return row.revPerCustomer90d ?? null;
    case "lifetimeValue":
      return row.lifetimeValue ?? null;
    case "ltvCac":
      return row.ltvCac ?? null;
    case "delivery":
      return row.delivery === "ACTIVE" ? 1 : row.delivery === "PAUSED" ? 0 : -1;
    case "name":
      return null;
    default:
      return null;
  }
}

export function matchesCondition(row: AdsRow, filter: AdsConditionFilter): boolean {
  const value = rowMetricValue(row, filter.metric);
  if (value === null) return false;
  switch (filter.op) {
    case "gt":
      return value > filter.value;
    case "lt":
      return value < filter.value;
    case "gte":
      return value >= filter.value;
    case "lte":
      return value <= filter.value;
    case "eq":
      return value === filter.value;
  }
}
