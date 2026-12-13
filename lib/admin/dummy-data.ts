import {
  BUMP_PRODUCT_KEY,
  FIRE_APP_PRODUCT_KEY,
  FIRE_APP_PRO_PRODUCT_KEY,
  FRONTEND_PRODUCT_KEY,
} from "@/lib/checkout/config";
import { UPSELL_1_KEY, UPSELL_2_KEY } from "@/lib/products/keys";
import { MEMBER_CATALOG } from "@/lib/products/member-catalog";
import { UPSELL_SEQUENCE } from "@/lib/upsell/config";
import { OFFER_FLOWS } from "@/lib/offers/flows";
import { listAllSalesPageVersionOptions } from "@/lib/sales-pages/versions";
import type { ProductPriceRow } from "@/lib/products/lookup";
import {
  attachFunnelCost,
  attachFunnelWorth,
  buildMoneyMap,
  buildOfferPerformanceCards,
  formatOfferPrice,
  computeComparison,
  NONE_SOURCE_LABEL,
  summarizeOneTimeRevenue,
  takeRatePercent,
  weekLabels,
  type BumpStat,
  type CustomerValueMetrics,
  type DashboardData,
  type FlowOfferRowPerformance,
  type FunnelResult,
  type MoneyBreakdownResult,
  type MoneyBreakdownRow,
  type OfferFlowPerformance,
  type PeriodKey,
  type PeriodSelection,
  type ProductRow,
  type ProductSaleAgg,
  type RecentOrder,
  type RecentOrderLineItem,
  type SubscriptionEconomics,
  type TrendsData,
  type UpsellStat,
  type UtmFilter,
  type WeeklyPoint,
} from "./metrics";
import { periodLabel } from "./period";

// Dummy dataset tuned to admin-dashboard-mockup-v16.html — numbers reconcile
// across KPI / funnel cost / by-account / by-source / trends (V16 + V10
// DUMMY-COHERENCE). Same pure helpers as Live where applicable.

const DUMMY_PRODUCTS: ProductRow[] = [
  {
    id: "dummy-frontend",
    key: FRONTEND_PRODUCT_KEY,
    name: MEMBER_CATALOG[FRONTEND_PRODUCT_KEY].title,
    product_type: "one_time",
    price_amount: 3700,
    currency: "usd",
    stripe_default_price_id: "dummy",
  },
  {
    id: "dummy-bump",
    key: BUMP_PRODUCT_KEY,
    name: "Demo Order Bump",
    product_type: "one_time",
    price_amount: 7700,
    currency: "usd",
    stripe_default_price_id: "dummy",
  },
  {
    id: "dummy-app",
    key: FIRE_APP_PRODUCT_KEY,
    name: "Demo Monthly Plan",
    product_type: "subscription",
    price_amount: 900,
    currency: "usd",
    stripe_default_price_id: "dummy",
  },
  {
    id: "dummy-upsell-1",
    key: UPSELL_1_KEY,
    name: "Demo Upsell 1",
    product_type: "one_time",
    price_amount: 19700,
    currency: "usd",
    stripe_default_price_id: "dummy-upsell-1-47",
  },
  {
    id: "dummy-upsell-2",
    key: UPSELL_2_KEY,
    name: "Demo Upsell 2",
    product_type: "one_time",
    price_amount: 9700,
    currency: "usd",
    stripe_default_price_id: "dummy-upsell-2-47",
  },
  {
    id: "dummy-app-pro",
    key: FIRE_APP_PRO_PRODUCT_KEY,
    name: MEMBER_CATALOG[FIRE_APP_PRO_PRODUCT_KEY].title,
    product_type: "subscription",
    price_amount: 1900,
    currency: "usd",
    stripe_default_price_id: "dummy-fire-pro",
  },
];

function productId(key: string): string {
  return DUMMY_PRODUCTS.find((p) => p.key === key)?.id ?? key;
}

const DUMMY_PRODUCT_PRICES: ProductPriceRow[] = [
  {
    id: "dummy-price-cap-up",
    product_id: productId(UPSELL_1_KEY),
    variant: "upsell",
    stripe_price_id: "dummy",
    amount: 19700,
    currency: "usd",
  },
  {
    id: "dummy-price-cap-std",
    product_id: productId(UPSELL_1_KEY),
    variant: "standard",
    stripe_price_id: "dummy",
    amount: 19700,
    currency: "usd",
  },
  {
    id: "dummy-price-play-up",
    product_id: productId(UPSELL_2_KEY),
    variant: "upsell",
    stripe_price_id: "dummy",
    amount: 9700,
    currency: "usd",
  },
  {
    id: "dummy-price-play-std",
    product_id: productId(UPSELL_2_KEY),
    variant: "standard",
    stripe_price_id: "dummy",
    amount: 9700,
    currency: "usd",
  },
];

const FIRE_PRICE = 900;

// KIT-011 (J36 to J38): one sample month of a one-time offer.
// Main Product $37, Order Bump $77 (30%), Upsell 1 $197 (25%), Upsell 2 $97 (15%).
// 10,000 visitors, 400 buyers (4%), $24,000 ad spend: CAC $60.
// One-time: 400×3700 + 120×7700 + 100×19700 + 60×9700 = $49,560. No monthly plan.
const CURRENT_SALES: ProductSaleAgg[] = [
  { productId: productId(FRONTEND_PRODUCT_KEY), units: 400, revenue: 400 * 3700, currency: "usd" },
  { productId: productId(BUMP_PRODUCT_KEY), units: 120, revenue: 120 * 7700, currency: "usd" },
  { productId: productId(UPSELL_SEQUENCE[0].key), units: 100, revenue: 100 * 19700, currency: "usd" },
  { productId: productId(UPSELL_SEQUENCE[1].key), units: 60, revenue: 60 * 9700, currency: "usd" },
];

// Previous: 350×3700 + 100×7700 + 84×19700 + 50×9700 = $42,048, so revenue is up 18%.
const PREVIOUS_SALES: ProductSaleAgg[] = [
  { productId: productId(FRONTEND_PRODUCT_KEY), units: 350, revenue: 350 * 3700, currency: "usd" },
  { productId: productId(BUMP_PRODUCT_KEY), units: 100, revenue: 100 * 7700, currency: "usd" },
  { productId: productId(UPSELL_SEQUENCE[0].key), units: 84, revenue: 84 * 19700, currency: "usd" },
  { productId: productId(UPSELL_SEQUENCE[1].key), units: 50, revenue: 50 * 9700, currency: "usd" },
];

const FRONTEND_BUYERS = 400;
const PREVIOUS_FRONTEND_BUYERS = 350;
const CURRENT_SALES_PAGE_VISITORS = 10000;
const PREVIOUS_SALES_PAGE_VISITORS = 8900;
const CURRENT_NEW_CUSTOMERS = 400;
const PREVIOUS_NEW_CUSTOMERS = 350;

// Cost layer: profit = 49560 − 24000 = 25560 (ROI 107%);
// CAC from ads = 24000/380 = 63.16; blended cost = 24000/10000 = 2.40.
const AD_SPEND = 2_400_000;
const PREV_AD_SPEND = 2_170_000;
const SUB_COLLECTED = 0;
const PREV_SUB_COLLECTED = 0;
const FROM_ADS = 380;
const NOT_FROM_ADS = 20; // 400 − 380
const PAID_VISITORS = 9200; // facebook ad traffic in dummy
const CAC = 6316; // 2400000 / 380
const PREV_CAC = 6510;
const PROFIT = 2_556_000; // 4956000 − 2400000
const PREV_PROFIT = 2_034_800; // 4204800 − 2170000
const PROFIT_MARGIN = 52; // 2556000 / 4956000

const DUMMY_BUMPS: BumpStat[] = [
  {
    name: BUMP_PRODUCT_KEY,
    shown: FRONTEND_BUYERS,
    added: 120,
    removed: 0,
    takeRate: takeRatePercent(120, FRONTEND_BUYERS),
    allTimePaidOrders: 310,
  },
];

const DUMMY_UPSELLS: UpsellStat[] = [
  {
    name: UPSELL_SEQUENCE[0].key,
    step: 1,
    viewed: FRONTEND_BUYERS,
    accepted: 100,
    declined: 0,
    takeRate: takeRatePercent(100, FRONTEND_BUYERS),
  },
  {
    name: UPSELL_SEQUENCE[1].key,
    step: 2,
    viewed: FRONTEND_BUYERS,
    accepted: 60,
    declined: 0,
    takeRate: takeRatePercent(60, FRONTEND_BUYERS),
  },
];

const DUMMY_FUNNEL: FunnelResult = (() => {
  const keys = ["sales_page", "checkout_gate", "payment_step", "purchased"] as const;
  const labels = ["Viewed Sales Page", "Clicked Buy", "Registered", "Purchased"];
  const counts = [10000, 1400, 700, 400];
  const first = counts[0];
  const stages = counts.map((visitors, i) => ({
    key: keys[i],
    label: labels[i],
    visitors,
    percentOfFirst: first > 0 ? (visitors / first) * 100 : null,
    worthMinorUnits: null,
    costPerPersonMinorUnits: null,
  }));
  const conversions: (number | null)[] = [];
  for (let i = 0; i < counts.length - 1; i++) {
    conversions.push(counts[i] > 0 ? (counts[i + 1] / counts[i]) * 100 : null);
  }
  return { stages, conversions };
})();

// Funnel costs in cents per person: 24000 / stage visitors.
const FUNNEL_COSTS = [240, 1714, 3429, 6000];

const DUMMY_BY_AD_ACCOUNT: MoneyBreakdownResult = {
  rows: [
    {
      key: "act_one",
      label: "Ad account 1",
      isAdRow: true,
      visitors: 9200,
      newCustomers: 380,
      overallConversion: 4.1,
      adSpendMinorUnits: 2_400_000,
      revenueMinorUnits: 4_708_200,
      profitMinorUnits: 2_308_200,
      earningsPerVisitorMinorUnits: 512,
      costPerVisitorMinorUnits: 261,
      cacMinorUnits: 6316,
    },
    {
      key: "not-from-ads",
      label: "Not from ads",
      muted: true,
      isAdRow: false,
      visitors: 800,
      newCustomers: 20,
      overallConversion: 2.5,
      adSpendMinorUnits: null,
      revenueMinorUnits: 247_800,
      profitMinorUnits: 247_800,
      earningsPerVisitorMinorUnits: 310,
      costPerVisitorMinorUnits: null,
      cacMinorUnits: null,
    },
  ],
};

const DUMMY_BY_TRAFFIC_SOURCE: MoneyBreakdownResult = {
  rows: [
    {
      key: "facebook",
      label: "facebook",
      isAdRow: true,
      visitors: 9200,
      newCustomers: 380,
      overallConversion: 4.1,
      adSpendMinorUnits: 2_400_000,
      revenueMinorUnits: 4_708_200,
      profitMinorUnits: 2_308_200,
      earningsPerVisitorMinorUnits: 512,
      costPerVisitorMinorUnits: 261,
      cacMinorUnits: 6316,
    },
    {
      key: "google",
      label: "google",
      isAdRow: false,
      visitors: 500,
      newCustomers: 12,
      overallConversion: 2.4,
      adSpendMinorUnits: null,
      revenueMinorUnits: 148_680,
      profitMinorUnits: 148_680,
      earningsPerVisitorMinorUnits: 297,
      costPerVisitorMinorUnits: null,
      cacMinorUnits: null,
    },
    {
      key: "direct",
      label: "Direct / untagged",
      muted: true,
      isAdRow: false,
      visitors: 300,
      newCustomers: 8,
      overallConversion: 2.7,
      adSpendMinorUnits: null,
      revenueMinorUnits: 99_120,
      profitMinorUnits: 99_120,
      earningsPerVisitorMinorUnits: 330,
      costPerVisitorMinorUnits: null,
      cacMinorUnits: null,
    },
  ],
};

const FIRE_PRO_PRICE = 1900;
const MRR_NEW = 576 * FIRE_PRICE;
const MRR_UPGRADES = 50_000;
const MRR_UPGRADES_COUNT = 50;
const MRR_DOWNGRADES = 3_000;
const MRR_CANCELLED = 76 * FIRE_PRICE;
const MRR_NET = MRR_NEW + MRR_UPGRADES - MRR_DOWNGRADES - MRR_CANCELLED;
const ACTIVE_ON_FIRE = 3230;
const ACTIVE_ON_PRO = 270;
const ACTIVE_PAYING = ACTIVE_ON_FIRE + ACTIVE_ON_PRO;
const CURRENT_MRR = ACTIVE_ON_FIRE * FIRE_PRICE + ACTIVE_ON_PRO * FIRE_PRO_PRICE;
const PREVIOUS_MRR = CURRENT_MRR - MRR_NET;
const TRIAL_TO_PAID_RATE = 72;
const IN_TRIAL = 200;
const PROJECTED_EXTRA = IN_TRIAL * (TRIAL_TO_PAID_RATE / 100) * FIRE_PRICE;
const PROJECTED_MRR = CURRENT_MRR + PROJECTED_EXTRA;
const CHURN_RATE = 2.2;

const DUMMY_SUBSCRIPTIONS: SubscriptionEconomics = {
  currency: "usd",
  error: null,
  priceMinorUnits: FIRE_PRICE,
  inTrialCount: IN_TRIAL,
  inTrialPendingMinorUnits: IN_TRIAL * FIRE_PRICE,
  activePayingCount: ACTIVE_PAYING,
  activeOnFireCount: ACTIVE_ON_FIRE,
  activeOnProCount: ACTIVE_ON_PRO,
  proShareOfPayingPercent: (ACTIVE_ON_PRO / ACTIVE_PAYING) * 100,
  currentMrrMinorUnits: CURRENT_MRR,
  arpuMinorUnits: CURRENT_MRR / ACTIVE_PAYING,
  projectedMrrMinorUnits: PROJECTED_MRR,
  projectedExtraMinorUnits: PROJECTED_EXTRA,
  projectedAssumesAllConvert: false,
  trialToPaid: {
    unlocked: true,
    unlockLabel: "unlocks when the first trials end",
    ratePercent: TRIAL_TO_PAID_RATE,
    convertedCount: 576,
    endedCount: 800,
    wonMinorUnits: MRR_NEW,
    comparison: {
      changePercent: 4,
      direction: "up",
      previousLabel: "previous 30 days",
      asPoints: true,
    },
  },
  churn: {
    rateUnlocked: true,
    unlockLabel: "unlocks after a full month of paying life",
    ratePercent: CHURN_RATE,
    comparison: {
      changePercent: 0.4,
      direction: "down",
      previousLabel: "previous 30 days",
      asPoints: true,
      invertGood: true,
    },
    cancelledCount: 76,
    failedPaymentCount: 13,
    lostMinorUnits: MRR_CANCELLED,
  },
  mrrChange: {
    unlocked: true,
    unlockLabel: "unlocks when MRR movement history is available",
    netMinorUnits: MRR_NET,
    newMinorUnits: MRR_NEW,
    upgradesMinorUnits: MRR_UPGRADES,
    upgradesCount: MRR_UPGRADES_COUNT,
    downgradesMinorUnits: MRR_DOWNGRADES,
    cancelledMinorUnits: MRR_CANCELLED,
  },
};

const WEEK_LABELS = weekLabels(12);

function toWeeklyPoints(values: number[]): WeeklyPoint[] {
  return values.map((value, index) => ({ weekLabel: WEEK_LABELS[index], value }));
}

const DUMMY_MRR_WEEKLY = toWeeklyPoints([
  2_430_000, 2_500_000, 2_570_000, 2_640_000, 2_710_000, 2_780_000, 2_850_000, 2_920_000,
  3_090_000, 3_200_000, 3_310_000, 3_420_000,
]);

const DUMMY_NEW_CUSTOMERS_WEEKLY = toWeeklyPoints([
  46, 50, 54, 58, 62, 68, 74, 82, 92, 98, 102, 108,
]);

// Weekly profit rising from $2.6K to $7.1K; the last four weeks add up to $25,560.
const DUMMY_PROFIT_WEEKLY = toWeeklyPoints([
  260_000, 290_000, 320_000, 350_000, 390_000, 430_000, 470_000, 520_000, 580_000,
  620_000, 650_000, 706_000,
]);

// Cumulative payback curve Wk0..Wk12: starts at +$63.90 (AOV − CAC).
const DUMMY_CUMULATIVE_PROFIT_WEEKLY: WeeklyPoint[] = [
  6390, 6600, 6800, 7000, 7250, 7500, 7800, 8100, 8400, 8800, 9200, 9700, 10800,
].map((value, week) => ({ weekLabel: `Wk ${week}`, value }));

const DUMMY_TRENDS: TrendsData = {
  mrrWeekly: DUMMY_MRR_WEEKLY,
  newCustomersWeekly: DUMMY_NEW_CUSTOMERS_WEEKLY,
  profitWeekly: DUMMY_PROFIT_WEEKLY,
  cumulativeProfitPerCustomerWeekly: DUMMY_CUMULATIVE_PROFIT_WEEKLY,
  costTrackingAvailable: true,
};

const DUMMY_CUSTOMER_VALUE: CustomerValueMetrics = {
  currency: "usd",
  windows: [
    {
      days: 30,
      unlocked: true,
      unlockLabel: "unlocks when the first customers reach 30 days",
      averageMinorUnits: 13100,
      cohortSize: 340,
    },
    {
      days: 60,
      unlocked: true,
      unlockLabel: "unlocks when the first customers reach 60 days",
      averageMinorUnits: 14200,
      cohortSize: 280,
    },
    {
      days: 90,
      unlocked: true,
      unlockLabel: "unlocks when the first customers reach 90 days",
      averageMinorUnits: 15100,
      cohortSize: 190,
    },
  ],
  lifetimeAverageMinorUnits: 16800,
  lifetimeCustomerCount: 190,
  lifetimeUnlocked: true,
  lifetimeUnlockLabel: "unlocks when the first customers pass 90 days",
  ignoresUtmFilters: true,
};

function buildDummyRecentOrders(): RecentOrder[] {
  const now = Date.now();
  const hour = 60 * 60 * 1000;

  const frontend: RecentOrderLineItem = {
    name: FRONTEND_PRODUCT_KEY,
    amountMinorUnits: 3700,
    currency: "usd",
    isTrial: false,
  };
  const bumpItem: RecentOrderLineItem = {
    name: BUMP_PRODUCT_KEY,
    amountMinorUnits: 7700,
    currency: "usd",
    isTrial: false,
  };
  const upsell1Item: RecentOrderLineItem = {
    name: UPSELL_SEQUENCE[0].key,
    amountMinorUnits: 19700,
    currency: "usd",
    isTrial: false,
  };
  const upsell2Item: RecentOrderLineItem = {
    name: UPSELL_SEQUENCE[1].key,
    amountMinorUnits: 9700,
    currency: "usd",
    isTrial: false,
  };

  const templates: {
    hoursAgo: number;
    email: string;
    source: string | null;
    items: RecentOrderLineItem[];
  }[] = [
    { hoursAgo: 1, email: "jmartinez482@example.com", source: "google", items: [frontend, bumpItem, upsell1Item] },
    { hoursAgo: 3, email: "k.chen91@example.com", source: "facebook", items: [frontend] },
    { hoursAgo: 5, email: "taylor.b@example.com", source: "google", items: [frontend, upsell1Item, upsell2Item] },
    { hoursAgo: 8, email: "r.osei@example.com", source: null, items: [frontend, upsell2Item] },
    { hoursAgo: 11, email: "morgan.lee@example.com", source: "facebook", items: [frontend, bumpItem] },
    { hoursAgo: 14, email: "d.oyelaran@example.com", source: "google", items: [frontend, bumpItem, upsell2Item] },
    { hoursAgo: 18, email: "s.whitfield@example.com", source: null, items: [frontend] },
    { hoursAgo: 23, email: "a.nakamura@example.com", source: "google", items: [frontend, bumpItem, upsell1Item, upsell2Item] },
  ];

  return templates.map((order, index) => ({
    orderKey: `dummy-order-${index + 1}`,
    createdAt: new Date(now - order.hoursAgo * hour).toISOString(),
    customerEmail: order.email,
    lineItems: order.items,
    totalMinorUnits: order.items.reduce((sum, item) => sum + item.amountMinorUnits, 0),
    currency: "usd",
    utmSource: order.source,
    utmCampaign: order.source ? "spring-launch" : null,
  }));
}

export function buildDummyOfferFlows(
  products: ProductRow[],
  productPrices: ProductPriceRow[]
): OfferFlowPerformance[] {
  const byKey = new Map(products.map((p) => [p.key, p]));
  const pricesByProductAndVariant = new Map<string, ProductPriceRow>();
  for (const pp of productPrices) {
    pricesByProductAndVariant.set(`${pp.product_id}:${pp.variant}`, pp);
  }

  // One sample flow (J40): 400 buyers. Main 400 × $37, Bump 120, Upsell 1 100, Upsell 2 60.
  const flow1Buyers = 400;
  const flow1OfferSpecs: Record<string, { buyers: number; revenueMinorUnits: number }> = {
    [FRONTEND_PRODUCT_KEY]: { buyers: 400, revenueMinorUnits: 400 * 3700 },
    [BUMP_PRODUCT_KEY]: { buyers: 120, revenueMinorUnits: 120 * 7700 },
    [UPSELL_1_KEY]: { buyers: 100, revenueMinorUnits: 100 * 19700 },
    [UPSELL_2_KEY]: { buyers: 60, revenueMinorUnits: 60 * 9700 },
  };

  const flowsData = [
    { key: "flow_1" as const, name: "Flow 1", buyers: flow1Buyers, specs: flow1OfferSpecs },
  ];

  return flowsData.map(({ key, name, buyers, specs }) => {
    const flow = OFFER_FLOWS[key];
    let upsellCounter = 0;
    const rows: FlowOfferRowPerformance[] = flow.offers.map((offer) => {
      let role: FlowOfferRowPerformance["role"];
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

      let priceDisplay: string;
      if (isFire) {
        priceDisplay = "$0 trial";
      } else if (offer.role === "upsell") {
        const pp = product ? pricesByProductAndVariant.get(`${product.id}:upsell`) : undefined;
        const amount = pp?.amount ?? product?.price_amount ?? 19700;
        priceDisplay = formatOfferPrice(amount, pp?.currency ?? product?.currency ?? "usd", false);
      } else if (offer.role === "bump") {
        const amount = product?.price_amount ?? 7700;
        priceDisplay = formatOfferPrice(amount, product?.currency ?? "usd", false);
      } else {
        const amount = product?.price_amount ?? 3700;
        priceDisplay = formatOfferPrice(amount, product?.currency ?? "usd", false);
      }

      const stat = specs[offer.productKey] ?? { buyers: 0, revenueMinorUnits: 0 };
      const rowBuyers = stat.buyers;
      const percent = buyers > 0 ? (rowBuyers / buyers) * 100 : 0;
      const revenueMinorUnits = stat.revenueMinorUnits;
      const revenuePerBuyerMinorUnits = buyers > 0 ? revenueMinorUnits / buyers : 0;

      return {
        role,
        productKey: offer.productKey,
        productName,
        percent,
        priceDisplay,
        buyers: rowBuyers,
        revenueMinorUnits,
        revenuePerBuyerMinorUnits,
      };
    });

    const flowRevenueMinorUnits = rows.reduce((sum, r) => sum + r.revenueMinorUnits, 0);
    const flowRevenuePerBuyerMinorUnits = buyers > 0 ? flowRevenueMinorUnits / buyers : 0;

    return {
      flowKey: key,
      flowName: name,
      label: flow.label,
      buyers,
      revenueMinorUnits: flowRevenueMinorUnits,
      revenuePerBuyerMinorUnits: flowRevenuePerBuyerMinorUnits,
      currency: "usd",
      rows,
    };
  });
}

export function getDummyDashboardData(
  period: PeriodKey | PeriodSelection,
  utm?: UtmFilter
): DashboardData {
  const versionMultiplier =
    utm?.salesPage === "main-product:v2"
      ? 0.4
      : utm?.salesPage === "main-product:v1"
        ? 0.6
        : 1.0;

  const dummyAdSpend = Math.round(AD_SPEND * versionMultiplier);
  const prevDummyAdSpend = Math.round(PREV_AD_SPEND * versionMultiplier);
  const oneTimeRevenue = summarizeOneTimeRevenue(CURRENT_SALES, DUMMY_PRODUCTS);
  const previousOneTimeRevenue = summarizeOneTimeRevenue(PREVIOUS_SALES, DUMMY_PRODUCTS);

  const purchased = FRONTEND_BUYERS;
  const previousPurchased = PREVIOUS_FRONTEND_BUYERS;
  const fireAppTrials =
    CURRENT_SALES.find((s) => s.productId === productId(FIRE_APP_PRODUCT_KEY))?.units ?? 0;
  const previousFireAppTrials =
    PREVIOUS_SALES.find((s) => s.productId === productId(FIRE_APP_PRODUCT_KEY))?.units ?? 0;

  const aovMinorUnits = purchased > 0 ? oneTimeRevenue.minorUnits / purchased : null;
  const previousAov =
    previousPurchased > 0 ? previousOneTimeRevenue.minorUnits / previousPurchased : 0;

  const revenuePerVisitorMinorUnits =
    CURRENT_SALES_PAGE_VISITORS > 0
      ? oneTimeRevenue.minorUnits / CURRENT_SALES_PAGE_VISITORS
      : null;
  const previousRevenuePerVisitor =
    PREVIOUS_SALES_PAGE_VISITORS > 0
      ? previousOneTimeRevenue.minorUnits / PREVIOUS_SALES_PAGE_VISITORS
      : 0;

  const days = 30;
  const totalProductMoney = oneTimeRevenue.minorUnits + SUB_COLLECTED;
  const moneyMap = buildMoneyMap(
    DUMMY_PRODUCTS,
    CURRENT_SALES,
    DUMMY_BUMPS,
    DUMMY_UPSELLS,
    totalProductMoney,
    SUB_COLLECTED,
    FRONTEND_BUYERS
  );
  const offerCards = buildOfferPerformanceCards(
    DUMMY_PRODUCTS,
    CURRENT_SALES,
    DUMMY_BUMPS,
    DUMMY_UPSELLS,
    SUB_COLLECTED,
    FRONTEND_BUYERS
  );
  const offerFlows = buildDummyOfferFlows(
    DUMMY_PRODUCTS,
    DUMMY_PRODUCT_PRICES
  );

  const funnel = attachFunnelCost(
    attachFunnelWorth(DUMMY_FUNNEL, oneTimeRevenue.minorUnits),
    dummyAdSpend
  );
  // Pin exact mockup cents (floating division of 10560/stage can drift).
  funnel.stages.forEach((stage, i) => {
    stage.costPerPersonMinorUnits = Math.round((FUNNEL_COSTS[i] ?? 0) * versionMultiplier);
  });

  const adSpendComparison = computeComparison(dummyAdSpend, prevDummyAdSpend, days);
  const cac = Math.round(CAC * versionMultiplier);
  const prevCac = Math.round(PREV_CAC * versionMultiplier);
  const cacComparison =
    cac !== null && prevCac !== null ? computeComparison(cac, prevCac, days) : null;
  if (cacComparison) cacComparison.invertGood = true;

  const profit = Math.round(PROFIT * versionMultiplier);
  const prevProfit = Math.round(PREV_PROFIT * versionMultiplier);

  const byAdAccountRows: MoneyBreakdownRow[] = DUMMY_BY_AD_ACCOUNT.rows.map((row) => {
    if (!row.isAdRow) return row;
    const spend = Math.round((row.adSpendMinorUnits ?? 0) * versionMultiplier);
    const rev = Math.round(row.revenueMinorUnits * versionMultiplier);
    const prof = rev - spend;
    return {
      ...row,
      adSpendMinorUnits: spend,
      profitMinorUnits: prof,
      costPerVisitorMinorUnits: row.visitors > 0 ? Math.round(spend / row.visitors) : null,
      cacMinorUnits: row.newCustomers > 0 ? Math.round(spend / row.newCustomers) : null,
    };
  });
  const byAdAccount: MoneyBreakdownResult = { rows: byAdAccountRows };

  return {
    mode: "dummy",
    periodText: periodLabel(period),
    facets: {
      adAccounts: [{ accountId: "act_one", displayName: "Ad account 1" }],
      sources: [NONE_SOURCE_LABEL, "facebook", "google"],
      campaigns: [
        { id: "cold-broad", name: "Cold — Broad" },
        { id: "cold-interests", name: "Cold — Interests" },
        { id: "retargeting", name: "Retargeting" },
      ],
      adsets: [
        { id: "broad-25-55-us", name: "Broad 25–55 US" },
        { id: "interests-creators", name: "Interests — Creators" },
        { id: "site-visitors-7d", name: "Site visitors 7d" },
      ],
      ads: [
        { id: "video-1", name: "Video 1 — UGC" },
        { id: "video-2", name: "Video 2 — talking head" },
        { id: "video-3", name: "Video 3 — split screen" },
      ],
      salesPages: listAllSalesPageVersionOptions(),
    },
    oneTimeRevenue,
    oneTimeRevenueComparison: computeComparison(
      oneTimeRevenue.minorUnits,
      previousOneTimeRevenue.minorUnits,
      days
    ),
    kpis: {
      purchasedCount: purchased,
      aovMinorUnits,
      aovComparison:
        aovMinorUnits !== null ? computeComparison(aovMinorUnits, previousAov, days) : null,
      revenuePerVisitorMinorUnits,
      revenuePerVisitorComparison:
        revenuePerVisitorMinorUnits !== null
          ? computeComparison(revenuePerVisitorMinorUnits, previousRevenuePerVisitor, days)
          : null,
      salesPageVisitors: CURRENT_SALES_PAGE_VISITORS,
      salesPageVisitorsComparison: computeComparison(
        CURRENT_SALES_PAGE_VISITORS,
        PREVIOUS_SALES_PAGE_VISITORS,
        days
      ),
      newCustomersCount: CURRENT_NEW_CUSTOMERS,
      newCustomersComparison: computeComparison(
        CURRENT_NEW_CUSTOMERS,
        PREVIOUS_NEW_CUSTOMERS,
        days
      ),
      fireAppTrialsCount: fireAppTrials,
      fireAppTrialsComparison: computeComparison(fireAppTrials, previousFireAppTrials, days),
      fireAppTrialsStartedMinorUnits: fireAppTrials * FIRE_PRICE,
      fireAppTrialsTakeRatePercent:
        DUMMY_BUMPS.find((bump) => bump.name === FIRE_APP_PRODUCT_KEY)?.takeRate ?? null,
      subscriptionCollectedMinorUnits: SUB_COLLECTED,
      subscriptionCollectedComparison: computeComparison(SUB_COLLECTED, PREV_SUB_COLLECTED, days),
      adSpendMinorUnits: dummyAdSpend,
      adSpendComparison,
      adSpendAvailable: true,
      profitMinorUnits: profit,
      profitComparison: computeComparison(profit, prevProfit, days),
      profitMarginPercent: PROFIT_MARGIN,
      cacMinorUnits: cac,
      cacComparison,
      newCustomersFromAds: FROM_ADS,
      newCustomersNotFromAds: NOT_FROM_ADS,
      costPerPaidVisitorMinorUnits: Math.round(dummyAdSpend / PAID_VISITORS),
      costPerVisitorBlendedMinorUnits: Math.round(240 * versionMultiplier),
      revenuePerCustomer30dMinorUnits: 13100,
    },
    subscriptions: DUMMY_SUBSCRIPTIONS,
    mrrComparison: computeComparison(CURRENT_MRR, PREVIOUS_MRR, days),
    funnel,
    byAdAccount,
    byTrafficSource: DUMMY_BY_TRAFFIC_SOURCE,
    adSpendAvailable: true,
    moneyMap,
    offerCards,
    offerFlows,
    bumps: DUMMY_BUMPS,
    upsells: DUMMY_UPSELLS,
    recentOrders: buildDummyRecentOrders(),
    trends: DUMMY_TRENDS,
    customerValue: DUMMY_CUSTOMER_VALUE,
  };
}
