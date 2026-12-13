import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  hasAdSpendInPeriod,
  listAdAccountFacets,
  sumAdSpendMinorUnits,
} from "./ad-cost";
import {
  listDashboardFacets,
  periodBounds,
  periodLabel,
  resolveCampaignIdsForAccount,
  type PeriodKey,
  type PeriodSelection,
  type UtmFilter,
} from "./metrics";
import type { AdminDataMode } from "./data-mode";
import { runWithIncludeTest, includeTestRows } from "./include-test-server";
import { getAttributedRevenueRows } from "./revenue-query";
import {
  salesActionDefs,
  type ActionDef,
  type EventReportData,
  type EventReportFacets,
  type EventReportRow,
  type VslMilestoneSource,
} from "./events-shared";
import { listAllSalesPageVersionOptions } from "@/lib/sales-pages/versions";
import { TEMPLATE_UPSELLS } from "@/lib/sales/template-upsells";
import {
  fetchEventsChecks,
  fetchEventsCustomerMap,
  fetchEventsReportAggregate,
  fetchEventsReportBuyerActions,
  fetchEventsReportFacets,
  type EventsReportRpcArgs,
} from "./events-report-db";

export type {
  EventReportData,
  EventReportFacets,
  EventReportRow,
  EventReportSortKey,
} from "./events-shared";
export {
  EVENT_GROUP_LABEL,
  EVENT_GROUP_ORDER,
  normalizeEventSort,
  normalizeEventSortDir,
  salesActionDefs,
} from "./events-shared";


function rateFor(people: number, visitorCount: number): number | null {
  if (visitorCount <= 0) return null;
  return people / visitorCount;
}

function revenuePerPerson(
  revenueMinorUnits: number,
  people: number
): number | null {
  if (people <= 0) return null;
  return revenueMinorUnits / people;
}

function costForRow(
  people: number,
  visitorCount: number,
  adSpendAvailable: boolean,
  adSpendMinorUnits: number
): { costPerPersonMinorUnits: number | null; costTotalMinorUnits: number | null } {
  if (!adSpendAvailable) {
    return { costPerPersonMinorUnits: null, costTotalMinorUnits: null };
  }
  const costPerPersonMinorUnits =
    people > 0 ? adSpendMinorUnits / people : null;
  const costTotalMinorUnits =
    visitorCount > 0
      ? Math.round(adSpendMinorUnits * Math.min(1, people / visitorCount))
      : 0;
  return { costPerPersonMinorUnits, costTotalMinorUnits };
}

function buildRow(
  def: ActionDef,
  order: number,
  people: number,
  visitorCount: number,
  revenueMinorUnits: number,
  adSpendAvailable: boolean,
  adSpendMinorUnits: number
): EventReportRow {
  const { costPerPersonMinorUnits, costTotalMinorUnits } = costForRow(
    people,
    visitorCount,
    adSpendAvailable,
    adSpendMinorUnits
  );
  return {
    id: def.id,
    label: def.label,
    group: def.group,
    order,
    people,
    rate: rateFor(people, visitorCount),
    costPerPersonMinorUnits,
    costTotalMinorUnits,
    revenueMinorUnits,
    revenuePerPersonMinorUnits: revenuePerPerson(revenueMinorUnits, people),
    ...(def.info ? { info: def.info } : {}),
  };
}

function dummyFacets(): EventReportFacets {
  return {
    adAccounts: [
      { accountId: "act_one", displayName: "Ad account 1" },
      { accountId: "act_two", displayName: "Ad account 2" },
    ],
    campaigns: [
      { id: "spring-launch", name: "Spring Launch" },
      { id: "retargeting-q3", name: "Retargeting Q3" },
    ],
    adsets: [
      { id: "ad-a", name: "Ad A" },
      { id: "ad-b", name: "Ad B" },
      { id: "lookalike-1%", name: "Lookalike 1%" },
    ],
    ads: [
      { id: "video-1", name: "Video 1" },
      { id: "video-2", name: "Video 2" },
      { id: "video-3", name: "Video 3" },
    ],
    salesPages: listAllSalesPageVersionOptions(),
    sources: ["facebook", "google"],
  };
}

// Matches dummy-data.ts: 60,000 sales-page visitors, 2,200 buyers, $46,230
// one-time, $10,560 ad spend.
const DUMMY_VISITORS = 60_000;
const DUMMY_BUYERS = 2_200;
const DUMMY_ONE_TIME_REVENUE = 2_200 * 535 + 550 * 2_700 + 300 * 3_700 + 230 * 3_700;
const DUMMY_AD_SPEND = 1_056_000;

function dummyRevenue(buyersAmongPeople: number): number {
  return Math.round((DUMMY_ONE_TIME_REVENUE * buyersAmongPeople) / DUMMY_BUYERS);
}

// people + buyers-who-purchased, keyed by ActionDef.id. Funnel-shaped so
// video percents fall as the cut plays, and buyers never exceed people.
const DUMMY_STATS: Record<string, { people: number; buyers: number }> = {
  visited: { people: 60_000, buyers: 2_200 },
  not_unmuted: { people: 36_000, buyers: 220 },
  unmuted: { people: 24_000, buyers: 1_980 },
  vsl_milestone_1: { people: 20_000, buyers: 1_870 },
  vsl_milestone_2: { people: 18_400, buyers: 1_780 },
  vsl_milestone_3: { people: 17_000, buyers: 1_700 },
  vsl_milestone_4: { people: 15_800, buyers: 1_620 },
  vsl_milestone_5: { people: 14_600, buyers: 1_540 },
  vsl_milestone_6: { people: 13_400, buyers: 1_460 },
  vsl_milestone_7: { people: 12_200, buyers: 1_380 },
  vsl_milestone_8: { people: 11_200, buyers: 1_300 },
  vsl_milestone_9: { people: 10_200, buyers: 1_220 },
  vsl_milestone_10: { people: 9_200, buyers: 1_140 },
  vsl_milestone_25: { people: 6_400, buyers: 900 },
  vsl_milestone_50: { people: 4_200, buyers: 720 },
  vsl_milestone_75: { people: 2_200, buyers: 540 },
  vsl_milestone_95: { people: 1_200, buyers: 440 },
  completed: { people: 900, buyers: 400 },
  vsl_muted_milestone_1: { people: 30_000, buyers: 180 },
  vsl_muted_milestone_2: { people: 27_000, buyers: 160 },
  vsl_muted_milestone_3: { people: 24_000, buyers: 140 },
  vsl_muted_milestone_4: { people: 21_000, buyers: 120 },
  vsl_muted_milestone_5: { people: 18_000, buyers: 100 },
  vsl_muted_milestone_6: { people: 15_000, buyers: 80 },
  vsl_muted_milestone_7: { people: 12_000, buyers: 70 },
  vsl_muted_milestone_8: { people: 10_000, buyers: 60 },
  vsl_muted_milestone_9: { people: 8_000, buyers: 50 },
  vsl_muted_milestone_10: { people: 6_000, buyers: 40 },
  vsl_muted_milestone_25: { people: 3_000, buyers: 20 },
  vsl_muted_milestone_50: { people: 1_500, buyers: 10 },
  vsl_muted_milestone_75: { people: 800, buyers: 5 },
  vsl_muted_milestone_95: { people: 400, buyers: 2 },
  section_top: { people: 60_000, buyers: 2_200 },
  section_story: { people: 28_000, buyers: 2_100 },
  section_offer: { people: 16_000, buyers: 2_050 },
  section_bonuses: { people: 12_000, buyers: 1_900 },
  section_guarantee: { people: 9_600, buyers: 1_700 },
  section_final_cta: { people: 8_000, buyers: 1_500 },
  comments_opened: { people: 4_800, buyers: 400 },
  comments_scrolled: { people: 2_400, buyers: 220 },
  comments_sorted: { people: 900, buyers: 80 },
  comment_input_focused: { people: 1_600, buyers: 150 },
  comment_posted: { people: 420, buyers: 40 },
  comment_reaction: { people: 1_800, buyers: 180 },
  buy_offer_card: { people: 4_200, buyers: 1_600 },
  buy_final_cta: { people: 1_600, buyers: 520 },
  buy_sticky_bar: { people: 2_400, buyers: 880 },
  registered: { people: 3_400, buyers: 2_200 },
  purchased: { people: 2_200, buyers: 2_200 },
  order_k7m2qx_not_unmuted: { people: 1_400, buyers: 250 },
  order_k7m2qx_unmuted: { people: 800, buyers: 300 },
  order_k7m2qx_vsl_milestone_1: { people: 750, buyers: 290 },
  order_k7m2qx_vsl_milestone_2: { people: 700, buyers: 280 },
  order_k7m2qx_vsl_milestone_3: { people: 650, buyers: 270 },
  order_k7m2qx_vsl_milestone_4: { people: 600, buyers: 260 },
  order_k7m2qx_vsl_milestone_5: { people: 550, buyers: 250 },
  order_k7m2qx_vsl_milestone_6: { people: 500, buyers: 240 },
  order_k7m2qx_vsl_milestone_7: { people: 450, buyers: 230 },
  order_k7m2qx_vsl_milestone_8: { people: 400, buyers: 220 },
  order_k7m2qx_vsl_milestone_9: { people: 350, buyers: 210 },
  order_k7m2qx_vsl_milestone_10: { people: 300, buyers: 200 },
  order_k7m2qx_vsl_milestone_25: { people: 200, buyers: 150 },
  order_k7m2qx_vsl_milestone_50: { people: 120, buyers: 100 },
  order_k7m2qx_vsl_milestone_75: { people: 70, buyers: 60 },
  order_k7m2qx_vsl_milestone_95: { people: 40, buyers: 35 },
  order_k7m2qx_completed: { people: 30, buyers: 25 },
  order_k7m2qx_vsl_muted_milestone_1: { people: 1_200, buyers: 200 },
  order_k7m2qx_vsl_muted_milestone_2: { people: 1_100, buyers: 180 },
  order_k7m2qx_vsl_muted_milestone_3: { people: 1_000, buyers: 160 },
  order_k7m2qx_vsl_muted_milestone_4: { people: 900, buyers: 140 },
  order_k7m2qx_vsl_muted_milestone_5: { people: 800, buyers: 120 },
  order_k7m2qx_vsl_muted_milestone_6: { people: 700, buyers: 100 },
  order_k7m2qx_vsl_muted_milestone_7: { people: 600, buyers: 80 },
  order_k7m2qx_vsl_muted_milestone_8: { people: 500, buyers: 70 },
  order_k7m2qx_vsl_muted_milestone_9: { people: 400, buyers: 60 },
  order_k7m2qx_vsl_muted_milestone_10: { people: 300, buyers: 50 },
  order_k7m2qx_vsl_muted_milestone_25: { people: 150, buyers: 25 },
  order_k7m2qx_vsl_muted_milestone_50: { people: 80, buyers: 15 },
  order_k7m2qx_vsl_muted_milestone_75: { people: 40, buyers: 8 },
  order_k7m2qx_vsl_muted_milestone_95: { people: 20, buyers: 4 },
  order_n4wp8c_not_unmuted: { people: 1_500, buyers: 100 },
  order_n4wp8c_unmuted: { people: 600, buyers: 130 },
  order_n4wp8c_vsl_milestone_1: { people: 550, buyers: 125 },
  order_n4wp8c_vsl_milestone_2: { people: 500, buyers: 120 },
  order_n4wp8c_vsl_milestone_3: { people: 450, buyers: 115 },
  order_n4wp8c_vsl_milestone_4: { people: 400, buyers: 110 },
  order_n4wp8c_vsl_milestone_5: { people: 350, buyers: 105 },
  order_n4wp8c_vsl_milestone_6: { people: 300, buyers: 100 },
  order_n4wp8c_vsl_milestone_7: { people: 260, buyers: 90 },
  order_n4wp8c_vsl_milestone_8: { people: 220, buyers: 80 },
  order_n4wp8c_vsl_milestone_9: { people: 180, buyers: 70 },
  order_n4wp8c_vsl_milestone_10: { people: 150, buyers: 60 },
  order_n4wp8c_vsl_milestone_25: { people: 100, buyers: 45 },
  order_n4wp8c_vsl_milestone_50: { people: 60, buyers: 30 },
  order_n4wp8c_vsl_milestone_75: { people: 35, buyers: 20 },
  order_n4wp8c_vsl_milestone_95: { people: 20, buyers: 12 },
  order_n4wp8c_completed: { people: 15, buyers: 10 },
  order_n4wp8c_vsl_muted_milestone_1: { people: 1_000, buyers: 70 },
  order_n4wp8c_vsl_muted_milestone_2: { people: 900, buyers: 60 },
  order_n4wp8c_vsl_muted_milestone_3: { people: 800, buyers: 50 },
  order_n4wp8c_vsl_muted_milestone_4: { people: 700, buyers: 40 },
  order_n4wp8c_vsl_muted_milestone_5: { people: 600, buyers: 35 },
  order_n4wp8c_vsl_muted_milestone_6: { people: 500, buyers: 30 },
  order_n4wp8c_vsl_muted_milestone_7: { people: 400, buyers: 25 },
  order_n4wp8c_vsl_muted_milestone_8: { people: 300, buyers: 20 },
  order_n4wp8c_vsl_muted_milestone_9: { people: 200, buyers: 15 },
  order_n4wp8c_vsl_muted_milestone_10: { people: 150, buyers: 10 },
  order_n4wp8c_vsl_muted_milestone_25: { people: 80, buyers: 6 },
  order_n4wp8c_vsl_muted_milestone_50: { people: 40, buyers: 3 },
  order_n4wp8c_vsl_muted_milestone_75: { people: 20, buyers: 2 },
  order_n4wp8c_vsl_muted_milestone_95: { people: 10, buyers: 1 },
};

function eventsFilterSummary(
  utm: UtmFilter,
  adAccounts: { accountId: string; displayName: string }[] = []
): string {
  const parts: string[] = [];
  if (utm.source) parts.push(`Source ${utm.source}`);
  if (utm.adAccount) {
    const name = adAccounts.find((a) => a.accountId === utm.adAccount)?.displayName;
    parts.push(`Ad account ${name || utm.adAccount}`);
  }
  if (utm.campaign) parts.push(`Campaign ${utm.campaign}`);
  if (utm.content) parts.push(`Ad set ${utm.content}`);
  if (utm.term) parts.push(`Ad ${utm.term}`);
  if (utm.salesPage) parts.push(`Sales page ${utm.salesPage}`);
  return parts.length ? parts.join(", ") : "None";
}

function getDummyEventsReport(
  period: PeriodKey | PeriodSelection,
  utm: UtmFilter
): EventReportData {
  const defs = salesActionDefs();
  return {
    mode: "dummy",
    periodText: periodLabel(period),
    facets: dummyFacets(),
    visitorCount: DUMMY_VISITORS,
    currency: "usd",
    adSpendAvailable: true,
    filterSummary: eventsFilterSummary(utm),
    checks: {
      metaConfirmed: DUMMY_BUYERS,
      metaTotal: DUMMY_BUYERS,
      metaUnconfirmedCheckoutAt: [],
      pixelFired: 48_000,
      pixelVisited: DUMMY_VISITORS,
      pixelMeasuredSince: "2026-09-16T13:10:00.000Z",
      pageErrorCount: 0,
      pageErrorIgnored: 0,
      pageErrors: [],
    },
    rows: defs.map((def, order) => {
      const stat =
        DUMMY_STATS[def.id] ??
        DUMMY_STATS[def.id.replace(/_[^_]+$/, "")] ??
        { people: 0, buyers: 0 };
      const denominator = def.group.startsWith("order_")
        ? 2_200
        : DUMMY_VISITORS;
      return buildRow(
        def,
        order,
        stat.people,
        denominator,
        dummyRevenue(stat.buyers),
        true,
        DUMMY_AD_SPEND
      );
    }),
  };
}

async function durationByEmbedId(
  admin: SupabaseClient,
  embedIds: string[]
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (embedIds.length === 0) return map;
  const { data, error } = await admin
    .from("vsl_embed_durations")
    .select("embed_id, duration_seconds")
    .in("embed_id", embedIds);
  if (error) {
    console.error(
      "Admin events: failed to load vsl_embed_durations:",
      error.message
    );
    return map;
  }
  for (const row of data ?? []) {
    const id = (row as { embed_id?: unknown }).embed_id;
    const durationRaw = (row as { duration_seconds?: unknown }).duration_seconds;
    if (typeof id !== "string") continue;
    const duration =
      typeof durationRaw === "number"
        ? durationRaw
        : typeof durationRaw === "string"
          ? Number(durationRaw)
          : NaN;
    if (Number.isFinite(duration) && duration > 0) {
      map.set(id, duration);
    }
  }
  return map;
}

function emptyRows(
  defs: ActionDef[],
  adSpendAvailable: boolean,
  adSpendMinorUnits: number
): EventReportRow[] {
  return defs.map((def, order) =>
    buildRow(def, order, 0, 0, 0, adSpendAvailable, adSpendMinorUnits)
  );
}

function peopleCount(counts: Record<string, number>, id: string): number {
  return counts[id] ?? 0;
}

function sumRevenueForVisitors(
  visitorIds: string[] | undefined,
  revenueByVisitor: Map<string, number>
): number {
  if (!visitorIds || visitorIds.length === 0) return 0;
  const seen = new Set<string>();
  let total = 0;
  for (const visitorId of visitorIds) {
    if (seen.has(visitorId)) continue;
    seen.add(visitorId);
    total += revenueByVisitor.get(visitorId) ?? 0;
  }
  return total;
}

async function milestoneSourcesFromEmbeds(
  admin: SupabaseClient,
  embedIds: (string | null)[]
): Promise<VslMilestoneSource[]> {
  if (embedIds.length === 0) {
    return [{ embedId: null, durationSeconds: null }];
  }
  const named = embedIds.filter((id): id is string => id !== null);
  const recorded = await durationByEmbedId(admin, named);
  return embedIds.map((embedId) => ({
    embedId,
    durationSeconds: embedId ? (recorded.get(embedId) ?? null) : null,
  }));
}

export async function getLiveEventsReport(
  period: PeriodKey | PeriodSelection,
  utm: UtmFilter
): Promise<EventReportData> {
  const admin = createAdminClient();
  const { since, until } = periodBounds(period);

  const [reportFacets, campaignIds, adSpendAvailable, adSpendMinorUnits] =
    await Promise.all([
      listDashboardFacets(admin, { period, utm }),
      resolveCampaignIdsForAccount(admin, utm.adAccount),
      hasAdSpendInPeriod(admin, since, until ?? undefined),
      sumAdSpendMinorUnits(admin, since, until ?? undefined, {
        campaign: utm.campaign,
        content: utm.content,
        term: utm.term,
        adAccount: utm.adAccount,
        salesPage: utm.salesPage,
        includeTest: includeTestRows(),
      }),
    ]);

  const rpcArgs: EventsReportRpcArgs = {
    since,
    until: until ?? null,
    utm,
    campaignIds,
  };

  if (campaignIds !== null && campaignIds.length === 0) {
    const checks = await fetchEventsChecks(admin, rpcArgs);
    return {
      mode: "live",
      periodText: periodLabel(period),
      facets: reportFacets,
      visitorCount: 0,
      currency: "usd",
      adSpendAvailable,
      rows: emptyRows(salesActionDefs(), adSpendAvailable, adSpendMinorUnits),
      checks,
      filterSummary: eventsFilterSummary(utm, reportFacets.adAccounts),
    };
  }

  const [aggregate, checks] = await Promise.all([
    fetchEventsReportAggregate(admin, rpcArgs),
    fetchEventsChecks(admin, rpcArgs),
  ]);
  const orderEmbedIds = Object.values(TEMPLATE_UPSELLS).map(
    (offer) => offer.videoEmbedId
  );
  const [milestoneSources, orderDurations] = await Promise.all([
    milestoneSourcesFromEmbeds(admin, aggregate.salesEmbeds),
    durationByEmbedId(admin, orderEmbedIds),
  ]);
  const defs = salesActionDefs(milestoneSources, orderDurations);

  const revenueRows = await getAttributedRevenueRows(admin, {
    period,
    utm,
    productType: "one_time",
  });

  const visitorByCustomerId: Record<string, string> = { ...aggregate.customers };
  const missingCustomerIds = [
    ...new Set(
      revenueRows
        .map((r) => r.customerId)
        .filter((cid) => cid && !visitorByCustomerId[cid])
    ),
  ];
  const extraCustomers = await fetchEventsCustomerMap(admin, missingCustomerIds);
  Object.assign(visitorByCustomerId, extraCustomers);

  const purchased = new Set<string>();
  const revenueByVisitor = new Map<string, number>();
  for (const r of revenueRows) {
    const visitorId =
      (r.stripeCheckoutSessionId && aggregate.sessions[r.stripeCheckoutSessionId]) ||
      (r.customerId && visitorByCustomerId[r.customerId]) ||
      r.customerId;
    if (typeof visitorId === "string" && visitorId.length > 0) {
      purchased.add(visitorId);
      revenueByVisitor.set(
        visitorId,
        (revenueByVisitor.get(visitorId) ?? 0) + r.amount
      );
    }
  }

  const buyerActions = await fetchEventsReportBuyerActions(
    admin,
    rpcArgs,
    [...purchased]
  );

  const visitorCount = peopleCount(aggregate.counts, "visited");
  const rows = defs.map((def, order) => {
    const people =
      def.id === "purchased" ? purchased.size : peopleCount(aggregate.counts, def.id);
    let denominator = visitorCount;
    if (def.group.startsWith("order_")) {
      const token = def.group.replace("order_", "");
      denominator = peopleCount(aggregate.counts, `order_${token}_viewed`);
    }
    const revenueMinorUnits =
      def.id === "purchased"
        ? [...revenueByVisitor.values()].reduce((sum, amount) => sum + amount, 0)
        : sumRevenueForVisitors(buyerActions[def.id], revenueByVisitor);
    return buildRow(
      def,
      order,
      people,
      denominator,
      revenueMinorUnits,
      adSpendAvailable,
      adSpendMinorUnits
    );
  });

  return {
    mode: "live",
    periodText: periodLabel(period),
    facets: reportFacets,
    visitorCount,
    currency: "usd",
    adSpendAvailable,
    rows,
    checks,
    filterSummary: eventsFilterSummary(utm, reportFacets.adAccounts),
  };
}

export async function getEventsReport(
  mode: AdminDataMode,
  period: PeriodKey | PeriodSelection,
  utm: UtmFilter,
  includeTest = false
): Promise<EventReportData> {
  if (mode === "dummy") return getDummyEventsReport(period, utm);
  return runWithIncludeTest(includeTest, () =>
    getLiveEventsReport(period, utm)
  );
}
