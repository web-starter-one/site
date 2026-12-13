import {
  BUMP_PRODUCT_KEY,
  FIRE_APP_PRODUCT_KEY,
} from "@/lib/checkout/config";
import { UPSELL_SEQUENCE } from "@/lib/upsell/config";
import {
  aggregatePeopleToArmReports,
  type PersonOfferFlags,
  type SplitTestPersonRecord,
} from "@/lib/split-tests/from-people";
import {
  splitReportPeriodLabel,
  type SplitReportPeriodSelection,
} from "@/lib/split-tests/period";
import { computeSrm, type SplitTestReport } from "@/lib/split-tests/report";
import type { SplitTestRow } from "@/lib/split-tests/types";

const UPSELL_1 = UPSELL_SEQUENCE[0]?.key ?? "upsell-1";
const UPSELL_2 = UPSELL_SEQUENCE[1]?.key ?? "upsell-2";

/** Real offer prices (minor units). */
const FRONTEND_MINOR = 3700; // $37 Main Product
const FRONTEND_TEST_MINOR = 9700; // $97, the price the sample test tries
const SHORTCUT_MINOR = 7700; // $77 Order Bump
const METHOD_MINOR = 19700; // $197 Upsell 1
const PLAYBOOK_MINOR = 9700; // $97 Upsell 2

/**
 * KIT-012 (J39, J40): the sample test shown on Dummy when the site has no
 * test of its own. A price test on the one sample offer flow.
 */
export const DUMMY_SAMPLE_TEST: SplitTestRow = {
  id: "dummy-sample-test",
  key: "sample-test",
  name: "Demo price test",
  description:
    "Tests two prices for the Demo Main Product. Everything else is the same.",
  status: "disabled",
  arms: [
    { key: "price-37", label: "$37" },
    { key: "price-97", label: "$97" },
  ],
  created_at: "2026-08-08T00:00:00.000Z",
};

type BuyerRecipe = {
  fire: boolean;
  shortcut: boolean;
  method: boolean;
  playbook: boolean;
  firstTime: boolean;
};

function buyerRevenue(r: BuyerRecipe, frontendMinor: number): number {
  return (
    frontendMinor +
    (r.shortcut ? SHORTCUT_MINOR : 0) +
    (r.method ? METHOD_MINOR : 0) +
    (r.playbook ? PLAYBOOK_MINOR : 0)
  );
}

function offersFor(
  r: BuyerRecipe | null,
  shown: { fire: boolean; shortcut: boolean; method: boolean; playbook: boolean }
): PersonOfferFlags[] {
  const accepted = r ?? {
    fire: false,
    shortcut: false,
    method: false,
    playbook: false,
    firstTime: false,
  };
  return [
    {
      key: "fire",
      name: FIRE_APP_PRODUCT_KEY,
      shown: shown.fire || accepted.fire,
      accepted: accepted.fire,
      revenueMinorUnits: 0,
    },
    {
      key: "bump",
      name: BUMP_PRODUCT_KEY,
      shown: shown.shortcut || accepted.shortcut,
      accepted: accepted.shortcut,
      revenueMinorUnits: accepted.shortcut ? SHORTCUT_MINOR : 0,
    },
    {
      key: "upsell1",
      name: UPSELL_1,
      shown: shown.method || accepted.method,
      accepted: accepted.method,
      revenueMinorUnits: accepted.method ? METHOD_MINOR : 0,
    },
    {
      key: "upsell2",
      name: UPSELL_2,
      shown: shown.playbook || accepted.playbook,
      accepted: accepted.playbook,
      revenueMinorUnits: accepted.playbook ? PLAYBOOK_MINOR : 0,
    },
  ];
}

/**
 * Deterministic assignment timestamps from 2026-06-01 through 2026-07-20.
 * Spreads across the full window with intra-day minutes so Hourly buckets
 * are real; armSalt offsets the two arms so they interleave within a day.
 */
function assignedAtForIndex(
  index: number,
  count: number,
  armSalt: number
): string {
  const startMs = Date.UTC(2026, 5, 1, 0, 0, 0);
  const endMs = Date.UTC(2026, 6, 20, 23, 59, 0);
  const span = endMs - startMs;
  const base =
    count <= 1 ? startMs : startMs + Math.floor((index * span) / (count - 1));
  // Keep both arms on the same calendar hour near the start (and usually
  // thereafter): 0–39 minutes of jitter, plus a 20-minute arm offset.
  const saltMs = (((index * 53) % 40) + armSalt * 20) * 60 * 1000;
  return new Date(Math.min(endMs, base + saltMs)).toISOString();
}

/** Evenly spaced unique slot indices in 0..peopleCount-1. */
function evenSlots(peopleCount: number, n: number): number[] {
  if (n <= 0) return [];
  if (n >= peopleCount) {
    return Array.from({ length: peopleCount }, (_, i) => i);
  }
  return Array.from({ length: n }, (_, i) => Math.floor((i * peopleCount) / n));
}

/**
 * Build N buyer recipes: first `fireN` get Fire trial, first `shortcutN`
 * get Shortcut, etc. Overlaps are intentional (same person can take several).
 */
function makeBuyerRecipes(
  buyerCount: number,
  fireN: number,
  shortcutN: number,
  methodN: number,
  playbookN: number,
  firstTimeN: number
): BuyerRecipe[] {
  const out: BuyerRecipe[] = [];
  for (let i = 0; i < buyerCount; i++) {
    out.push({
      fire: i < fireN,
      shortcut: i < shortcutN,
      method: i < methodN,
      playbook: i < playbookN,
      firstTime: i < firstTimeN,
    });
  }
  return out;
}

/**
 * Pad `shown` flags among people who did not accept, until targets met.
 * Walks indices deterministically (no randomness).
 */
function padShown(
  people: SplitTestPersonRecord[],
  targets: { fire: number; bump: number; upsell1: number; upsell2: number }
): void {
  const keys = ["fire", "bump", "upsell1", "upsell2"] as const;
  for (const key of keys) {
    const target = targets[key === "bump" ? "bump" : key];
    let shown = people.filter((p) =>
      p.offers.some((o) => o.key === key && o.shown)
    ).length;
    for (let i = 0; i < people.length && shown < target; i++) {
      const o = people[i].offers.find((x) => x.key === key);
      if (!o || o.shown) continue;
      o.shown = true;
      shown += 1;
    }
  }
}

function buildArmPeople(input: {
  armKey: string;
  peopleCount: number;
  /** Buyer slot indices within 0..peopleCount-1 (controls chart timing). */
  buyerSlots: number[];
  recipes: BuyerRecipe[];
  /** What this version charges for the Main Product (minor units). */
  frontendMinor: number;
  armSalt: number;
  shownTargets: {
    fire: number;
    bump: number;
    upsell1: number;
    upsell2: number;
  };
}): SplitTestPersonRecord[] {
  const {
    armKey,
    peopleCount,
    buyerSlots,
    recipes,
    frontendMinor,
    armSalt,
    shownTargets,
  } = input;
  if (buyerSlots.length !== recipes.length) {
    throw new Error("dummy: buyerSlots length must match recipes");
  }
  const buyerBySlot = new Map<number, BuyerRecipe>();
  for (let i = 0; i < buyerSlots.length; i++) {
    buyerBySlot.set(buyerSlots[i], recipes[i]);
  }

  const people: SplitTestPersonRecord[] = [];
  for (let i = 0; i < peopleCount; i++) {
    const recipe = buyerBySlot.get(i) ?? null;
    const isBuyer = recipe != null;
    people.push({
      armKey,
      assignedAt: assignedAtForIndex(i, peopleCount, armSalt),
      isBuyer,
      isFirstTimeCustomer: recipe?.firstTime ?? false,
      revenueMinorUnits: recipe ? buyerRevenue(recipe, frontendMinor) : 0,
      offers: offersFor(recipe, {
        fire: false,
        shortcut: false,
        method: false,
        playbook: false,
      }),
    });
  }
  padShown(people, shownTargets);
  return people;
}

/**
 * Fixed per-person dummy universe — identical every load.
 *
 * 5,000 people see each price (J40, owner: $37 against $97).
 *   $37: 200 buyers (4%), 60 Order Bump, 50 Upsell 1, 30 Upsell 2
 *        -> $24,780, $4.96 per person
 *   $97: 100 buyers (2%), 30 Order Bump, 25 Upsell 1, 15 Upsell 2
 *        -> $18,390, $3.68 per person
 * Same take rates as the dashboard's sample month (30%, 25%, 15%), so the
 * $37 figures match it ($4.96 per visitor, $123.90 per order).
 * Each offer counts as shown to every buyer. No monthly plan in the sample.
 */
function buildDummyPeople(test: SplitTestRow): SplitTestPersonRecord[] {
  const controlKey = test.arms[0]?.key ?? "price-37";
  const variantKey = test.arms[1]?.key ?? "price-97";

  // Buyers spaced evenly through each arm so both cumulative lines exist
  // from day one, wobble early, cross, then settle — not front-/back-loaded.
  const controlBuyerSlots = evenSlots(5000, 200);
  const controlRecipes = makeBuyerRecipes(200, 0, 60, 50, 30, 180);

  const variantBuyerSlots = evenSlots(5000, 100);
  const variantRecipes = makeBuyerRecipes(100, 0, 30, 25, 15, 90);

  const control = buildArmPeople({
    armKey: controlKey,
    peopleCount: 5000,
    buyerSlots: controlBuyerSlots,
    recipes: controlRecipes,
    frontendMinor: FRONTEND_MINOR,
    armSalt: 0,
    shownTargets: { fire: 0, bump: 200, upsell1: 200, upsell2: 200 },
  });
  const variant = buildArmPeople({
    armKey: variantKey,
    peopleCount: 5000,
    buyerSlots: variantBuyerSlots,
    recipes: variantRecipes,
    frontendMinor: FRONTEND_TEST_MINOR,
    armSalt: 1,
    shownTargets: { fire: 0, bump: 100, upsell1: 100, upsell2: 100 },
  });

  return [...control, ...variant];
}

export function getDummySplitTestReport(
  test: SplitTestRow,
  period: SplitReportPeriodSelection
): SplitTestReport {
  const people = buildDummyPeople(test);
  const { armReports, revenuePerCheckoutSeries, seriesSource } =
    aggregatePeopleToArmReports(test.arms, people, "usd");
  const srm = computeSrm(
    armReports.map((a) => ({
      armKey: a.armKey,
      visitorsAssigned: a.funnel.viewedCheckout,
    }))
  );

  return {
    test,
    period: period.key,
    periodText: splitReportPeriodLabel(period),
    sinceIso: "2026-06-01T00:00:00.000Z",
    sinceStartIsAssignmentProxy: period.key === "since_start",
    hasAnyData: true,
    arms: armReports,
    srm,
    notes: [
      "split_tests has no enabled_at column. “Since test start” uses the earliest split_test_assignments.assigned_at for this test as a proxy for when the test began collecting data.",
    ],
    revenuePerCheckoutSeries,
    seriesSource,
  };
}

export function getDummySplitTests(realTests: SplitTestRow[]): SplitTestRow[] {
  return realTests.length > 0 ? realTests : [DUMMY_SAMPLE_TEST];
}

export function getDummyAllSplitTestReports(
  tests: SplitTestRow[],
  period: SplitReportPeriodSelection
): SplitTestReport[] {
  return tests.map((t) => getDummySplitTestReport(t, period));
}
