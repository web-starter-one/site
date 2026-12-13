import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BUMP_PRODUCT_KEY,
  FIRE_APP_PRODUCT_KEY,
} from "@/lib/checkout/config";
import { productKeyFromName } from "@/lib/products/keys";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchPaged } from "@/lib/supabase/paged-query";
import { includeTestRows, reportingFrom } from "@/lib/admin/include-test-server";
import { UPSELL_SEQUENCE } from "@/lib/upsell/config";
import {
  aggregatePeopleToArmReports,
  type SeriesSource,
  type SplitTestPersonRecord,
} from "@/lib/split-tests/from-people";
import {
  splitReportPeriodBounds,
  splitReportPeriodLabel,
  type SplitReportPeriodKey,
  type SplitReportPeriodSelection,
} from "@/lib/split-tests/period";
import type { RevenuePerCheckoutPoint } from "@/lib/split-tests/revenue-series";
import type { SplitTestRow } from "@/lib/split-tests/types";

export type { RevenuePerCheckoutPoint } from "@/lib/split-tests/revenue-series";
export { buildRevenuePerCheckoutSeries } from "@/lib/split-tests/revenue-series";

/**
 * SRM warning: chi-square goodness-of-fit vs equal split, α = 0.05
 * (critical value 3.841 for 1 df). Only evaluated when total n ≥ 20.
 */
const SRM_CHI2_CRITICAL = 3.841;
const SRM_MIN_N = 20;

export type ArmOfferMetrics = {
  key: string;
  name: string;
  /** Distinct visitors who saw the offer. */
  shown: number;
  /** Distinct visitors who added/accepted. */
  accepted: number;
  takeRate: number | null;
  /** Succeeded purchase amounts for this product on this arm's sessions. */
  revenueMinorUnits: number;
};

export type ArmFunnelMetrics = {
  /**
   * Distinct visitor_ids in split_test_assignments for this arm —
   * "Viewed checkout". Same person never counts twice.
   */
  viewedCheckout: number;
  /**
   * Distinct customers with ≥1 succeeded purchase on a session
   * attributed to this arm.
   */
  purchased: number;
  /** purchased ÷ viewedCheckout. */
  purchaseRate: number | null;
  /** First-time purchasers (first-ever succeeded purchase on this arm). */
  firstTimeCustomers: number;
};

export type ArmMoneyMetrics = {
  revenueMinorUnits: number;
  currency: string;
  aovMinorUnits: number | null;
  /** Revenue ÷ viewedCheckout. */
  revenuePerCheckoutMinorUnits: number | null;
  /** Revenue ÷ viewedCheckout (same denom as revenue/checkout). */
  revenuePerVisitorMinorUnits: number | null;
  purchaseRate: number | null;
  /**
   * Σ r_j² over all assigned people (r_j = that person's attributed order
   * total, 0 if they bought nothing). Used for $ per person variance.
   * Live: each distinct purchaser's session-total is one non-zero r_j;
   * the remaining (n − x) assignees contribute 0. Visitor↔customer is not
   * stored on assignments — this is the available mapping.
   */
  personRevenueSumSqMinorUnits: number;
  /**
   * Σ r_j² over buyers only (r_j = buyer order total). Used for AOV variance.
   */
  buyerRevenueSumSqMinorUnits: number;
  offers: ArmOfferMetrics[];
};

export type ArmReport = {
  armKey: string;
  armLabel: string;
  expectedShare: number;
  actualShare: number | null;
  funnel: ArmFunnelMetrics;
  money: ArmMoneyMetrics;
};

export type SplitTestSrm = {
  chiSquare: number | null;
  warn: boolean;
  thresholdLabel: string;
  message: string | null;
};

export type SplitTestReport = {
  test: SplitTestRow;
  period: SplitReportPeriodKey;
  periodText: string;
  sinceIso: string | null;
  sinceStartIsAssignmentProxy: boolean;
  hasAnyData: boolean;
  arms: ArmReport[];
  srm: SplitTestSrm;
  notes: string[];
  /** Daily cumulative series (default). Chart rebuckets from seriesSource. */
  revenuePerCheckoutSeries: RevenuePerCheckoutPoint[];
  /** Assignment / purchase events for Hourly·Daily·Weekly chart bucketing. */
  seriesSource: SeriesSource;
};

function armKeyFromSnapshot(
  raw: unknown,
  testKey: string
): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const v = (raw as Record<string, unknown>)[testKey];
  return typeof v === "string" && v.length > 0 ? v : null;
}

async function loadExcludedCustomerIds(
  admin: SupabaseClient
): Promise<Set<string>> {
  const ids = new Set<string>();
  if (includeTestRows()) return ids;
  try {
    const { data } = await admin
      .from("customers")
      .select("id")
      .or("is_admin.eq.true,is_test.eq.true");
    for (const row of data ?? []) {
      if (typeof row.id === "string") ids.add(row.id);
    }
  } catch {
    /* ignore */
  }
  return ids;
}

async function loadProductIdsByKey(
  admin: SupabaseClient,
  keys: string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (keys.length === 0) return out;
  try {
    const { data } = await admin
      .from("products")
      .select("id, key")
      .in("key", keys);
    for (const row of data ?? []) {
      if (typeof row.id === "string" && typeof row.key === "string") {
        out.set(row.key, row.id);
      }
    }
  } catch {
    /* ignore */
  }
  return out;
}

async function earliestAssignmentAt(
  admin: SupabaseClient,
  testKey: string
): Promise<Date | null> {
  const { data } = await admin
    .from("split_test_assignments")
    .select("assigned_at")
    .eq("test_key", testKey)
    .order("assigned_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!data?.assigned_at) return null;
  const d = new Date(data.assigned_at);
  return Number.isFinite(d.getTime()) ? d : null;
}

/** Exported for Dummy reports so Live and Dummy share one SRM rule. */
export function computeSrm(
  arms: { armKey: string; visitorsAssigned: number }[]
): SplitTestSrm {
  const thresholdLabel = `χ² > ${SRM_CHI2_CRITICAL} (α=0.05, 1+ df), n ≥ ${SRM_MIN_N}`;
  const total = arms.reduce((s, a) => s + a.visitorsAssigned, 0);
  if (total < SRM_MIN_N || arms.length < 2) {
    return {
      chiSquare: null,
      warn: false,
      thresholdLabel,
      message:
        total === 0
          ? null
          : `Sample too small for an SRM check (n=${total}; need ≥ ${SRM_MIN_N}).`,
    };
  }

  const expected = total / arms.length;
  let chi = 0;
  for (const a of arms) {
    chi += ((a.visitorsAssigned - expected) ** 2) / expected;
  }
  const warn = chi > SRM_CHI2_CRITICAL;
  return {
    chiSquare: chi,
    warn,
    thresholdLabel,
    message: warn
      ? `Assignment split looks uneven vs equal split (χ²=${chi.toFixed(2)}; ${thresholdLabel}).`
      : null,
  };
}

type EventRow = {
  visitor_id: string | null;
  event_name: string;
  metadata: Record<string, unknown> | null;
};

async function fetchEventsForVisitors(
  admin: SupabaseClient,
  visitorIds: string[],
  eventNames: string[],
  sinceIso: string | null,
  untilIso: string | null
): Promise<EventRow[]> {
  if (visitorIds.length === 0) return [];
  const out: EventRow[] = [];
  const chunkSize = 200;
  for (let i = 0; i < visitorIds.length; i += chunkSize) {
    const chunk = visitorIds.slice(i, i + chunkSize);
    let q = reportingFrom(admin, "events")
      .select("visitor_id, event_name, metadata")
      .in("visitor_id", chunk)
      .in("event_name", eventNames);
    if (sinceIso) q = q.gte("created_at", sinceIso);
    if (untilIso) q = q.lt("created_at", untilIso);
    const { data } = await fetchPaged(q, { pageSize: 1000, maxRows: 20000 });
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      out.push({
        visitor_id: (row.visitor_id as string | null) ?? null,
        event_name: (row.event_name as string) ?? "",
        metadata:
          row.metadata && typeof row.metadata === "object"
            ? (row.metadata as Record<string, unknown>)
            : null,
      });
    }
  }
  return out;
}

function productKeyFromMeta(
  metadata: Record<string, unknown> | null
): string | null {
  const key = metadata?.product_key;
  if (typeof key === "string") {
    return productKeyFromName(key) ?? key;
  }
  const name = metadata?.product_name;
  if (typeof name === "string") {
    return productKeyFromName(name);
  }
  return null;
}

export async function buildSplitTestReport(
  test: SplitTestRow,
  period: SplitReportPeriodSelection,
  options: { admin?: SupabaseClient } = {}
): Promise<SplitTestReport> {
  const admin = options.admin ?? createAdminClient();
  const notes: string[] = [];

  notes.push(
    "split_tests has no enabled_at column. “Since test start” uses the earliest split_test_assignments.assigned_at for this test as a proxy for when the test began collecting data."
  );

  const testStart =
    period.key === "since_start" ? await earliestAssignmentAt(admin, test.key) : null;
  const { since, until } = splitReportPeriodBounds(period, testStart);
  const sinceStartIsAssignmentProxy = period.key === "since_start";
  const sinceIso = since ? since.toISOString() : null;
  const untilIso = until ? until.toISOString() : null;

  const adminIds = await loadExcludedCustomerIds(admin);

  // --- Assignments = Viewed checkout (distinct visitor_ids) ---
  let assignQuery = admin
    .from("split_test_assignments")
    .select("visitor_id, arm_key, assigned_at")
    .eq("test_key", test.key);
  if (sinceIso) assignQuery = assignQuery.gte("assigned_at", sinceIso);
  if (untilIso) assignQuery = assignQuery.lt("assigned_at", untilIso);
  const { data: assignRows } = await fetchPaged(assignQuery, { pageSize: 1000, maxRows: 50000 });

  const visitorsByArm = new Map<string, Set<string>>();
  const assignmentTimesByArm = new Map<
    string,
    { visitor_id: string; assigned_at: string }[]
  >();
  for (const arm of test.arms) {
    visitorsByArm.set(arm.key, new Set());
    assignmentTimesByArm.set(arm.key, []);
  }
  for (const row of assignRows ?? []) {
    if (typeof row.visitor_id !== "string" || typeof row.arm_key !== "string")
      continue;
    if (!visitorsByArm.has(row.arm_key)) visitorsByArm.set(row.arm_key, new Set());
    const set = visitorsByArm.get(row.arm_key)!;
    if (!set.has(row.visitor_id)) {
      set.add(row.visitor_id);
      if (!assignmentTimesByArm.has(row.arm_key)) {
        assignmentTimesByArm.set(row.arm_key, []);
      }
      assignmentTimesByArm.get(row.arm_key)!.push({
        visitor_id: row.visitor_id,
        assigned_at: row.assigned_at as string,
      });
    }
  }

  // --- Attribution (sessions → arm) for purchase / offer revenue ---
  let attrQuery = reportingFrom(admin, "checkout_attribution")
    .select("id, customer_id, stripe_checkout_session_id, split_test_arms, created_at")
    .not("split_test_arms", "is", null);
  if (sinceIso) attrQuery = attrQuery.gte("created_at", sinceIso);
  if (untilIso) attrQuery = attrQuery.lt("created_at", untilIso);
  const { data: attrRowsRaw } = await fetchPaged(attrQuery, { pageSize: 1000, maxRows: 20000 });

  type AttrRow = {
    customer_id: string;
    session_id: string;
    arm_key: string;
    created_at: string;
  };
  const attrsByArm = new Map<string, AttrRow[]>();
  for (const arm of test.arms) attrsByArm.set(arm.key, []);

  for (const row of attrRowsRaw ?? []) {
    if (typeof row.customer_id !== "string") continue;
    if (adminIds.has(row.customer_id)) continue;
    const armKey = armKeyFromSnapshot(row.split_test_arms, test.key);
    if (!armKey) continue;
    if (typeof row.stripe_checkout_session_id !== "string") continue;
    if (!attrsByArm.has(armKey)) attrsByArm.set(armKey, []);
    attrsByArm.get(armKey)!.push({
      customer_id: row.customer_id,
      session_id: row.stripe_checkout_session_id,
      arm_key: armKey,
      created_at: row.created_at,
    });
  }

  // Drop attrs that turn out admin (re-check)
  for (const [armKey, rows] of attrsByArm) {
    attrsByArm.set(
      armKey,
      rows.filter((r) => !adminIds.has(r.customer_id))
    );
  }

  const allSessionIds = new Set<string>();
  for (const rows of attrsByArm.values()) {
    for (const r of rows) allSessionIds.add(r.session_id);
  }

  type PurchaseRow = {
    customer_id: string;
    session_id: string;
    amount: number;
    currency: string;
    product_id: string;
    created_at: string;
  };
  const purchases: PurchaseRow[] = [];
  if (allSessionIds.size > 0) {
    const sessions = [...allSessionIds];
    for (let i = 0; i < sessions.length; i += 100) {
      const chunk = sessions.slice(i, i + 100);
      const { data } = await reportingFrom(admin, "purchases")
        .select(
          "customer_id, stripe_checkout_session_id, amount, currency, product_id, created_at, status"
        )
        .in("stripe_checkout_session_id", chunk)
        .eq("status", "succeeded");
      for (const p of data ?? []) {
        if (typeof p.customer_id !== "string") continue;
        if (adminIds.has(p.customer_id)) continue;
        if (typeof p.stripe_checkout_session_id !== "string") continue;
        purchases.push({
          customer_id: p.customer_id,
          session_id: p.stripe_checkout_session_id,
          amount: typeof p.amount === "number" ? p.amount : 0,
          currency: typeof p.currency === "string" ? p.currency : "usd",
          product_id: typeof p.product_id === "string" ? p.product_id : "",
          created_at: p.created_at,
        });
      }
    }
  }

  const buyerIds = [...new Set(purchases.map((p) => p.customer_id))];
  const firstPurchaseSession = new Map<string, string>();
  if (buyerIds.length > 0) {
    for (let i = 0; i < buyerIds.length; i += 100) {
      const chunk = buyerIds.slice(i, i + 100);
      const q = reportingFrom(admin, "purchases")
        .select("customer_id, stripe_checkout_session_id, created_at")
        .in("customer_id", chunk)
        .eq("status", "succeeded")
        .order("created_at", { ascending: true });
      const { data } = await fetchPaged(q, { pageSize: 1000, maxRows: 20000 });
      const earliest = new Map<string, { t: number; session: string }>();
      for (const p of (data ?? []) as Record<string, unknown>[]) {
        if (typeof p.customer_id !== "string") continue;
        if (typeof p.stripe_checkout_session_id !== "string") continue;
        if (typeof p.created_at !== "string") continue;
        const t = new Date(p.created_at).getTime();
        if (!Number.isFinite(t)) continue;
        const prev = earliest.get(p.customer_id);
        if (!prev || t < prev.t) {
          earliest.set(p.customer_id, {
            t,
            session: p.stripe_checkout_session_id,
          });
        }
      }
      for (const [cid, v] of earliest) {
        firstPurchaseSession.set(cid, v.session);
      }
    }
  }

  const allVisitorIds = [...visitorsByArm.values()].flatMap((s) => [...s]);
  const events = await fetchEventsForVisitors(
    admin,
    allVisitorIds,
    ["bump_viewed", "bump_added", "upsell_viewed", "upsell_accepted"],
    sinceIso,
    untilIso
  );

  const upsell1Key = UPSELL_SEQUENCE[0]?.key ?? "upsell-1";
  const upsell2Key = UPSELL_SEQUENCE[1]?.key ?? "upsell-2";
  const offerDefs: { key: string; name: string; viewed: string; acted: string }[] =
    [
      {
        key: "fire",
        name: FIRE_APP_PRODUCT_KEY,
        viewed: "bump_viewed",
        acted: "bump_added",
      },
      {
        key: "bump",
        name: BUMP_PRODUCT_KEY,
        viewed: "bump_viewed",
        acted: "bump_added",
      },
      {
        key: "upsell1",
        name: upsell1Key,
        viewed: "upsell_viewed",
        acted: "upsell_accepted",
      },
      {
        key: "upsell2",
        name: upsell2Key,
        viewed: "upsell_viewed",
        acted: "upsell_accepted",
      },
    ];
  const productIdsByKey = await loadProductIdsByKey(
    admin,
    offerDefs.map((o) => o.name)
  );

  // Build per-person records, then aggregate through the same path Dummy uses.
  // Revenue: each distinct purchaser's order total is one non-zero r_j; the
  // remaining (n − x) assignees get 0. Visitor↔customer is not stored on
  // assignments — pairing is by sorted assignment time + sorted buyer totals.
  const people: SplitTestPersonRecord[] = [];
  let currency = "usd";

  for (const arm of test.arms) {
    const times = [...(assignmentTimesByArm.get(arm.key) ?? [])].sort((a, b) =>
      a.assigned_at.localeCompare(b.assigned_at)
    );
    const attrs = attrsByArm.get(arm.key) ?? [];
    const sessionSet = new Set(attrs.map((a) => a.session_id));
    const armPurchases = purchases.filter((p) => sessionSet.has(p.session_id));
    if (armPurchases[0]?.currency) currency = armPurchases[0].currency;

    const revenueByBuyer = new Map<string, number>();
    for (const p of armPurchases) {
      revenueByBuyer.set(
        p.customer_id,
        (revenueByBuyer.get(p.customer_id) ?? 0) + p.amount
      );
    }
    const buyerTotals = [...revenueByBuyer.entries()].sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0]);
    });
    const firstTimeBuyerIds = new Set<string>();
    for (const [cid] of buyerTotals) {
      const firstSession = firstPurchaseSession.get(cid);
      if (firstSession && sessionSet.has(firstSession)) {
        firstTimeBuyerIds.add(cid);
      }
    }

    const visitorSet = visitorsByArm.get(arm.key) ?? new Set();
    // Offer shown/accepted from events (true visitor-level).
    const shownByOffer = new Map<string, Set<string>>();
    const acceptedByOffer = new Map<string, Set<string>>();
    for (const def of offerDefs) {
      shownByOffer.set(def.key, new Set());
      acceptedByOffer.set(def.key, new Set());
    }
    for (const e of events) {
      if (!e.visitor_id || !visitorSet.has(e.visitor_id)) continue;
      const pkey = productKeyFromMeta(e.metadata);
      for (const def of offerDefs) {
        if (pkey !== def.name) continue;
        if (e.event_name === def.viewed) {
          shownByOffer.get(def.key)!.add(e.visitor_id);
        }
        if (e.event_name === def.acted) {
          acceptedByOffer.get(def.key)!.add(e.visitor_id);
        }
      }
    }

    // Product revenue per buyer (for offer rows) — split across person records
    // by matching buyer index; offer revenue on non-buyer slots is 0.
    const offerRevByBuyer = new Map<string, Map<string, number>>();
    for (const [cid] of buyerTotals) {
      offerRevByBuyer.set(cid, new Map());
    }
    for (const p of armPurchases) {
      const m = offerRevByBuyer.get(p.customer_id);
      if (!m) continue;
      for (const def of offerDefs) {
        const productId = productIdsByKey.get(def.name);
        if (!productId || p.product_id !== productId) continue;
        m.set(def.key, (m.get(def.key) ?? 0) + p.amount);
      }
    }

    for (let i = 0; i < times.length; i++) {
      const vid = times[i].visitor_id;
      const buyer = i < buyerTotals.length ? buyerTotals[i] : null;
      const isBuyer = buyer != null;
      const revenueMinorUnits = buyer ? buyer[1] : 0;
      const cid = buyer ? buyer[0] : null;
      const offerRev = cid ? offerRevByBuyer.get(cid) : undefined;

      people.push({
        armKey: arm.key,
        assignedAt: times[i].assigned_at,
        isBuyer,
        isFirstTimeCustomer: cid != null && firstTimeBuyerIds.has(cid),
        revenueMinorUnits,
        offers: offerDefs.map((def) => ({
          key: def.key,
          name: def.name,
          shown: shownByOffer.get(def.key)?.has(vid) ?? false,
          accepted: acceptedByOffer.get(def.key)?.has(vid) ?? false,
          revenueMinorUnits: offerRev?.get(def.key) ?? 0,
        })),
      });
    }
  }

  const { armReports, revenuePerCheckoutSeries, seriesSource } =
    aggregatePeopleToArmReports(test.arms, people, currency);

  const srm = computeSrm(
    armReports.map((a) => ({
      armKey: a.armKey,
      visitorsAssigned: a.funnel.viewedCheckout,
    }))
  );

  const hasAnyData = armReports.some(
    (a) => a.funnel.viewedCheckout > 0 || a.funnel.purchased > 0
  );

  return {
    test,
    period: period.key,
    periodText: splitReportPeriodLabel(period),
    sinceIso,
    sinceStartIsAssignmentProxy,
    hasAnyData,
    arms: armReports,
    srm,
    notes,
    revenuePerCheckoutSeries,
    seriesSource,
  };
}

export async function buildAllSplitTestReports(
  tests: SplitTestRow[],
  period: SplitReportPeriodSelection,
  options: { admin?: SupabaseClient } = {}
): Promise<SplitTestReport[]> {
  const out: SplitTestReport[] = [];
  for (const test of tests) {
    out.push(await buildSplitTestReport(test, period, options));
  }
  return out;
}
