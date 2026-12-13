/**
 * Aggregate per-person split-test records into ArmReport[] + series source.
 * Live and Dummy both feed this so every derived number shares one path.
 */

import type { ArmOfferMetrics, ArmReport } from "@/lib/split-tests/report";
import type {
  RevenuePerCheckoutPoint,
  SeriesEventPurchase,
  SeriesEventView,
} from "@/lib/split-tests/revenue-series";
import { buildRevenuePerCheckoutSeries } from "@/lib/split-tests/revenue-series";
import type { SplitTestArm } from "@/lib/split-tests/types";

export type PersonOfferFlags = {
  key: string;
  name: string;
  shown: boolean;
  accepted: boolean;
  /** Product revenue attributed to this person (0 for free trial). */
  revenueMinorUnits: number;
};

/** One assigned person in one arm. */
export type SplitTestPersonRecord = {
  armKey: string;
  assignedAt: string;
  /** True when they completed checkout payment (buyer). */
  isBuyer: boolean;
  isFirstTimeCustomer: boolean;
  /** Whole-order attributed revenue (0 if non-buyer). */
  revenueMinorUnits: number;
  offers: PersonOfferFlags[];
};

function pct(numer: number, denom: number): number | null {
  if (denom <= 0) return null;
  return (numer / denom) * 100;
}

export type SeriesSource = {
  views: SeriesEventView[];
  purchases: SeriesEventPurchase[];
};

export function aggregatePeopleToArmReports(
  arms: SplitTestArm[],
  people: SplitTestPersonRecord[],
  currency = "usd"
): {
  armReports: ArmReport[];
  seriesSource: SeriesSource;
  /** Daily series kept for any non-chart consumer; chart rebuckets from source. */
  revenuePerCheckoutSeries: RevenuePerCheckoutPoint[];
} {
  const totalViewed = people.length;
  const byArm = new Map<string, SplitTestPersonRecord[]>();
  for (const arm of arms) byArm.set(arm.key, []);
  for (const p of people) {
    if (!byArm.has(p.armKey)) byArm.set(p.armKey, []);
    byArm.get(p.armKey)!.push(p);
  }

  const armReports: ArmReport[] = arms.map((arm) => {
    const rows = byArm.get(arm.key) ?? [];
    const viewedCheckout = rows.length;
    const buyers = rows.filter((r) => r.isBuyer);
    const purchased = buyers.length;
    const revenueMinorUnits = rows.reduce((s, r) => s + r.revenueMinorUnits, 0);
    let personRevenueSumSqMinorUnits = 0;
    let buyerRevenueSumSqMinorUnits = 0;
    for (const r of rows) {
      personRevenueSumSqMinorUnits += r.revenueMinorUnits * r.revenueMinorUnits;
      if (r.isBuyer) {
        buyerRevenueSumSqMinorUnits +=
          r.revenueMinorUnits * r.revenueMinorUnits;
      }
    }
    const firstTimeCustomers = rows.filter(
      (r) => r.isBuyer && r.isFirstTimeCustomer
    ).length;
    const purchaseRate = pct(purchased, viewedCheckout);

    const offerKeys =
      rows[0]?.offers.map((o) => ({ key: o.key, name: o.name })) ?? [];
    const offers: ArmOfferMetrics[] = offerKeys.map((def) => {
      let shown = 0;
      let accepted = 0;
      let offerRev = 0;
      for (const r of rows) {
        const o = r.offers.find((x) => x.key === def.key);
        if (!o) continue;
        if (o.shown) shown += 1;
        if (o.accepted) accepted += 1;
        offerRev += o.revenueMinorUnits;
      }
      return {
        key: def.key,
        name: def.name,
        shown,
        accepted,
        takeRate: pct(accepted, shown),
        revenueMinorUnits: offerRev,
      };
    });

    return {
      armKey: arm.key,
      armLabel: arm.label,
      expectedShare: 1 / Math.max(arms.length, 1),
      actualShare: pct(viewedCheckout, totalViewed),
      funnel: {
        viewedCheckout,
        purchased,
        purchaseRate,
        firstTimeCustomers,
      },
      money: {
        revenueMinorUnits,
        currency,
        aovMinorUnits: purchased > 0 ? revenueMinorUnits / purchased : null,
        revenuePerCheckoutMinorUnits:
          viewedCheckout > 0 ? revenueMinorUnits / viewedCheckout : null,
        revenuePerVisitorMinorUnits:
          viewedCheckout > 0 ? revenueMinorUnits / viewedCheckout : null,
        purchaseRate,
        personRevenueSumSqMinorUnits,
        buyerRevenueSumSqMinorUnits,
        offers,
      },
    };
  });

  const seriesSource: SeriesSource = {
    views: people.map((p) => ({
      armKey: p.armKey,
      created_at: p.assignedAt,
    })),
    purchases: people
      .filter((p) => p.isBuyer && p.revenueMinorUnits > 0)
      .map((p) => ({
        armKey: p.armKey,
        amount: p.revenueMinorUnits,
        created_at: p.assignedAt,
      })),
  };

  const revenuePerCheckoutSeries = buildRevenuePerCheckoutSeries(
    arms.map((a) => a.key),
    seriesSource.views,
    seriesSource.purchases,
    { granularity: "day" }
  );

  return { armReports, seriesSource, revenuePerCheckoutSeries };
}
