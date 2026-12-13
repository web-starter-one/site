/**
 * Cumulative $ per person series for the split-test chart.
 * Client-safe (no Supabase) so Live and Dummy share one builder.
 *
 * Increment sets both bucket size and visible window:
 *   Hourly    → 1h buckets, most recent 72 hours
 *   6 hours   → 6h buckets, most recent 14 days
 *   Daily     → 1d buckets, whole test
 * Windows clamp to the test's actual length.
 *
 * Day / hour buckets are America/Los_Angeles wall-clock, same as the
 * rest of admin reporting.
 */

import {
  ADMIN_TIME_ZONE,
  parseIsoDate,
  zonedDateParts,
  zonedDateStamp,
  zonedDateTimeToUtc,
  zonedDayStart,
} from "@/lib/admin/period";

export type SeriesGranularity = "hour" | "six_hours" | "day";

export type RevenuePerCheckoutPoint = {
  /** Bucket key. */
  day: string;
  dayLabel: string;
  /** Per-arm cumulative $ per person (minor units), or null before the plot floor. */
  byArm: Record<string, number | null>;
};

export type SeriesEventView = { armKey: string; created_at: string };
export type SeriesEventPurchase = {
  armKey: string;
  amount: number;
  created_at: string;
};

export type BuildSeriesOptions = {
  granularity?: SeriesGranularity;
  /**
   * Upper bound of the visible window (ms since epoch).
   * Live: Date.now(). Dummy: end of the roster.
   */
  nowMs?: number;
  /** Cumulative people before an arm's line starts plotting. Default 10. */
  plotFloorPeople?: number;
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Visible lookback per increment; null = whole test. */
const WINDOW_MS: Record<SeriesGranularity, number | null> = {
  hour: 72 * HOUR_MS,
  six_hours: 14 * DAY_MS,
  day: null,
};

const DEFAULT_PLOT_FLOOR = 10;

export function resolveSeriesWindowEndMs(
  views: SeriesEventView[],
  purchases: SeriesEventPurchase[],
  mode: "live" | "dummy"
): number {
  if (mode === "live") return Date.now();
  let max = 0;
  for (const e of views) {
    const t = Date.parse(e.created_at);
    if (Number.isFinite(t) && t > max) max = t;
  }
  for (const e of purchases) {
    const t = Date.parse(e.created_at);
    if (Number.isFinite(t) && t > max) max = t;
  }
  return max > 0 ? max : Date.now();
}

function bucketKey(
  isoOrDate: string | Date,
  granularity: SeriesGranularity
): string | null {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (!Number.isFinite(d.getTime())) return null;
  const z = zonedDateParts(d);
  const date = zonedDateStamp(d);
  if (granularity === "hour") {
    return `${date}T${String(z.hour).padStart(2, "0")}`;
  }
  if (granularity === "six_hours") {
    const block = Math.floor(z.hour / 6) * 6;
    return `${date}T${String(block).padStart(2, "0")}`;
  }
  return date;
}

function bucketStartMs(
  key: string,
  granularity: SeriesGranularity
): number | null {
  if (granularity === "day") {
    if (!parseIsoDate(key)) return null;
    return zonedDayStart(key).getTime();
  }
  const [date, hourStr] = key.split("T");
  const hour = Number(hourStr);
  if (!parseIsoDate(date) || !Number.isFinite(hour)) return null;
  return zonedDateTimeToUtc(date, hour).getTime();
}

function bucketLabel(key: string, granularity: SeriesGranularity): string {
  if (granularity === "hour" || granularity === "six_hours") {
    const start = bucketStartMs(key, granularity);
    if (start == null) return key;
    return new Date(start).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      hour12: true,
      timeZone: ADMIN_TIME_ZONE,
    });
  }
  const start = bucketStartMs(key, "day");
  if (start == null) return key;
  return new Date(start).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: ADMIN_TIME_ZONE,
  });
}

function earliestEventMs(
  views: SeriesEventView[],
  purchases: SeriesEventPurchase[]
): number | null {
  let min = Infinity;
  for (const e of views) {
    const t = Date.parse(e.created_at);
    if (Number.isFinite(t) && t < min) min = t;
  }
  for (const e of purchases) {
    const t = Date.parse(e.created_at);
    if (Number.isFinite(t) && t < min) min = t;
  }
  return Number.isFinite(min) ? min : null;
}

export function buildRevenuePerCheckoutSeries(
  armKeys: string[],
  views: SeriesEventView[],
  purchases: SeriesEventPurchase[],
  options: SeriesGranularity | BuildSeriesOptions = "day"
): RevenuePerCheckoutPoint[] {
  const opts: BuildSeriesOptions =
    typeof options === "string" ? { granularity: options } : options;
  const granularity = opts.granularity ?? "day";
  const plotFloor = opts.plotFloorPeople ?? DEFAULT_PLOT_FLOOR;
  const nowMs = opts.nowMs ?? Date.now();

  const testStart = earliestEventMs(views, purchases);
  if (testStart == null) return [];

  const windowMs = WINDOW_MS[granularity];
  const visibleStart =
    windowMs == null ? testStart : Math.max(testStart, nowMs - windowMs);

  const bucketSet = new Set<string>();
  for (const c of views) {
    const t = Date.parse(c.created_at);
    if (!Number.isFinite(t) || t > nowMs) continue;
    const k = bucketKey(c.created_at, granularity);
    if (k) bucketSet.add(k);
  }
  for (const p of purchases) {
    const t = Date.parse(p.created_at);
    if (!Number.isFinite(t) || t > nowMs) continue;
    const k = bucketKey(p.created_at, granularity);
    if (k) bucketSet.add(k);
  }
  const buckets = [...bucketSet].sort();
  if (buckets.length === 0) return [];

  const viewsByBucket = new Map<string, Map<string, number>>();
  const revenueByBucket = new Map<string, Map<string, number>>();
  for (const b of buckets) {
    viewsByBucket.set(b, new Map(armKeys.map((k) => [k, 0])));
    revenueByBucket.set(b, new Map(armKeys.map((k) => [k, 0])));
  }
  for (const c of views) {
    const t = Date.parse(c.created_at);
    if (!Number.isFinite(t) || t > nowMs) continue;
    const k = bucketKey(c.created_at, granularity);
    if (!k || !viewsByBucket.has(k)) continue;
    const m = viewsByBucket.get(k)!;
    m.set(c.armKey, (m.get(c.armKey) ?? 0) + 1);
  }
  for (const p of purchases) {
    const t = Date.parse(p.created_at);
    if (!Number.isFinite(t) || t > nowMs) continue;
    const k = bucketKey(p.created_at, granularity);
    if (!k || !revenueByBucket.has(k)) continue;
    const m = revenueByBucket.get(k)!;
    m.set(p.armKey, (m.get(p.armKey) ?? 0) + p.amount);
  }

  const cumViews = new Map(armKeys.map((k) => [k, 0]));
  const cumRevenue = new Map(armKeys.map((k) => [k, 0]));
  const points: RevenuePerCheckoutPoint[] = [];

  for (const bucket of buckets) {
    for (const armKey of armKeys) {
      cumViews.set(
        armKey,
        (cumViews.get(armKey) ?? 0) +
          (viewsByBucket.get(bucket)?.get(armKey) ?? 0)
      );
      cumRevenue.set(
        armKey,
        (cumRevenue.get(armKey) ?? 0) +
          (revenueByBucket.get(bucket)?.get(armKey) ?? 0)
      );
    }

    const start = bucketStartMs(bucket, granularity);
    if (start == null || start < visibleStart || start > nowMs) continue;

    const byArm: Record<string, number | null> = {};
    let anyPlotted = false;
    for (const armKey of armKeys) {
      const c = cumViews.get(armKey) ?? 0;
      const r = cumRevenue.get(armKey) ?? 0;
      if (c < plotFloor) {
        byArm[armKey] = null;
      } else {
        byArm[armKey] = r / c;
        anyPlotted = true;
      }
    }
    // Skip buckets where no arm has cleared the floor yet — keeps the
    // y-axis from scaling to empty/null-only early points.
    if (!anyPlotted) continue;

    points.push({
      day: bucket,
      dayLabel: bucketLabel(bucket, granularity),
      byArm,
    });
  }
  return points;
}
