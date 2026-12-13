// Deliberately its own tiny module with zero imports — the period picker
// (app/admin/period-control.tsx) is a Client Component, and anything it
// imports gets bundled for the browser. lib/admin/metrics.ts pulls in
// lib/stripe/server.ts (which reads STRIPE_SECRET_KEY at module scope), so
// the filters component must never import from metrics.ts directly, or
// that server-only module ends up evaluated in the browser too.
//
// Day boundaries are America/New_York (US Eastern). DST is the IANA
// zone's job — never a fixed offset. Events still store UTC; only reporting
// converts. ad_spend.date is Meta's day-grain string and is matched as that
// calendar date with no timezone rewrite.

export const ADMIN_TIME_ZONE = "America/New_York";
export const ADMIN_TIME_ZONE_LABEL = "US Eastern";

export type PeriodKey =
  | "today"
  | "yesterday"
  | "7d"
  | "14d"
  | "30d"
  | "90d"
  | "all"
  | "custom";

export type PeriodSelection = {
  key: PeriodKey;
  from: string | null;
  to: string | null;
};

export type PeriodWindow = {
  start: Date;
  end: Date;
  days: number;
};

export type ReportingWeekBucket = {
  start: Date;
  end: Date;
  weekLabel: string;
};

export const PERIOD_OPTIONS: { value: PeriodKey; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "Last 7 days" },
  { value: "14d", label: "Last 14 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "all", label: "All time" },
  { value: "custom", label: "Custom range…" },
];

const NAMED_KEYS = new Set<PeriodKey>([
  "today",
  "yesterday",
  "7d",
  "14d",
  "30d",
  "90d",
  "all",
  "custom",
]);

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const REPORTING_FORMAT = new Intl.DateTimeFormat("en-US", {
  timeZone: ADMIN_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

export function zonedDateParts(date: Date): ZonedParts {
  const parts = REPORTING_FORMAT.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function isoFromParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${pad2(month)}-${pad2(day)}`;
}

export function parseIsoDate(value: string | undefined | null): string | null {
  if (!value || !ISO_DATE.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return value;
}

/** YYYY-MM-DD of `date` in the admin reporting zone. */
export function zonedDateStamp(now = new Date()): string {
  const z = zonedDateParts(now);
  return isoFromParts(z.year, z.month, z.day);
}

/** @deprecated Use zonedDateStamp — kept so older call sites keep compiling. */
export function utcTodayStamp(now = new Date()): string {
  return zonedDateStamp(now);
}

/**
 * Instant when the admin reporting zone is `isoDate` at the given
 * wall-clock time. Iterates off the zone offset so DST is never a
 * hardcoded −7/−8.
 */
export function zonedDateTimeToUtc(
  isoDate: string,
  hour = 0,
  minute = 0,
  second = 0
): Date {
  const stamp = parseIsoDate(isoDate) ?? isoDate;
  const [year, month, day] = stamp.split("-").map(Number);
  // PST is UTC−8; the loop corrects PDT and any other offset.
  let guess = Date.UTC(year, month - 1, day, hour + 8, minute, second);
  for (let i = 0; i < 4; i++) {
    const z = zonedDateParts(new Date(guess));
    const got = Date.UTC(z.year, z.month - 1, z.day, z.hour, z.minute, z.second);
    const wanted = Date.UTC(year, month - 1, day, hour, minute, second);
    const next = guess - (got - wanted);
    if (next === guess) break;
    guess = next;
  }
  return new Date(guess);
}

export function zonedDayStart(isoDate: string): Date {
  return zonedDateTimeToUtc(isoDate, 0, 0, 0);
}

/** @deprecated Use zonedDayStart. */
export function utcDayStart(isoDate: string): Date {
  return zonedDayStart(isoDate);
}

/** Gregorian calendar arithmetic on a YYYY-MM-DD stamp (DST-safe). */
export function addCalendarDays(isoDate: string, days: number): string {
  const stamp = parseIsoDate(isoDate) ?? isoDate;
  const [year, month, day] = stamp.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

/** @deprecated Use addCalendarDays. */
export function addUtcDays(isoDate: string, days: number): string {
  return addCalendarDays(isoDate, days);
}

function calendarDaysInclusive(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return Math.max(
    1,
    Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000) + 1
  );
}

export function asPeriodSelection(
  period: PeriodKey | PeriodSelection
): PeriodSelection {
  if (typeof period === "object") return period;
  return { key: period, from: null, to: null };
}

export function parsePeriodSelection(params: {
  period?: string;
  from?: string;
  to?: string;
}): PeriodSelection {
  const key = params.period;
  if (key === "custom") {
    const from = parseIsoDate(params.from);
    const to = parseIsoDate(params.to);
    if (from && to) {
      return from <= to
        ? { key: "custom", from, to }
        : { key: "custom", from: to, to: from };
    }
    return { key: "30d", from: null, to: null };
  }
  if (key && NAMED_KEYS.has(key as PeriodKey) && key !== "custom") {
    return { key: key as PeriodKey, from: null, to: null };
  }
  return { key: "30d", from: null, to: null };
}

export function normalizePeriod(value: string | undefined): PeriodKey {
  return parsePeriodSelection({ period: value }).key;
}

function lastNDaysStart(n: number, today: string): Date {
  return zonedDayStart(addCalendarDays(today, -(n - 1)));
}

export function periodBounds(period: PeriodKey | PeriodSelection): {
  since: Date | null;
  until: Date | null;
} {
  const sel = asPeriodSelection(period);
  const today = zonedDateStamp();

  switch (sel.key) {
    case "all":
      return { since: null, until: null };
    case "today":
      return { since: zonedDayStart(today), until: null };
    case "yesterday":
      return {
        since: zonedDayStart(addCalendarDays(today, -1)),
        until: zonedDayStart(today),
      };
    case "7d":
      return { since: lastNDaysStart(7, today), until: null };
    case "14d":
      return { since: lastNDaysStart(14, today), until: null };
    case "30d":
      return { since: lastNDaysStart(30, today), until: null };
    case "90d":
      return { since: lastNDaysStart(90, today), until: null };
    case "custom": {
      if (!sel.from || !sel.to) return { since: null, until: null };
      return {
        since: zonedDayStart(sel.from),
        until: zonedDayStart(addCalendarDays(sel.to, 1)),
      };
    }
  }
}

export function periodStart(period: PeriodKey | PeriodSelection): Date | null {
  return periodBounds(period).since;
}

export function periodUntil(period: PeriodKey | PeriodSelection): Date | null {
  return periodBounds(period).until;
}

export function previousPeriodWindow(
  period: PeriodKey | PeriodSelection
): PeriodWindow | null {
  const sel = asPeriodSelection(period);
  if (sel.key === "all") return null;

  const today = zonedDateStamp();

  if (sel.key === "today") {
    const yesterday = addCalendarDays(today, -1);
    return {
      start: zonedDayStart(yesterday),
      end: zonedDayStart(today),
      days: 1,
    };
  }

  if (sel.key === "yesterday") {
    const yesterday = addCalendarDays(today, -1);
    const dayBefore = addCalendarDays(today, -2);
    return {
      start: zonedDayStart(dayBefore),
      end: zonedDayStart(yesterday),
      days: 1,
    };
  }

  if (sel.key === "custom") {
    if (!sel.from || !sel.to) return null;
    const days = calendarDaysInclusive(sel.from, sel.to);
    const prevFrom = addCalendarDays(sel.from, -days);
    return {
      start: zonedDayStart(prevFrom),
      end: zonedDayStart(sel.from),
      days,
    };
  }

  const n =
    sel.key === "7d" ? 7 : sel.key === "14d" ? 14 : sel.key === "90d" ? 90 : 30;
  const currentStart = addCalendarDays(today, -(n - 1));
  const prevStart = addCalendarDays(currentStart, -n);
  return {
    start: zonedDayStart(prevStart),
    end: zonedDayStart(currentStart),
    days: n,
  };
}

/**
 * Last `weeks` blocks of 7 reporting-zone calendar days, current block
 * ending at the start of tomorrow in that zone (so today is included).
 */
export function reportingWeekBuckets(
  weeks: number,
  now = new Date()
): ReportingWeekBucket[] {
  const today = zonedDateStamp(now);
  const buckets: ReportingWeekBucket[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const endStamp = addCalendarDays(today, 1 - i * 7);
    const startStamp = addCalendarDays(today, 1 - (i + 1) * 7);
    buckets.push({
      start: zonedDayStart(startStamp),
      end: zonedDayStart(endStamp),
      weekLabel: formatChartDayLabel(startStamp),
    });
  }
  return buckets;
}

function formatDay(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

function formatDayShort(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]}`;
}

export function formatChartDayLabel(isoDate: string): string {
  const [, month, day] = isoDate.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}`;
}

export function formatCustomRangeLabel(from: string, to: string): string {
  const fromYear = from.slice(0, 4);
  const toYear = to.slice(0, 4);
  if (fromYear !== toYear) {
    return `${formatDay(from)} – ${formatDay(to)}`;
  }
  if (from === to) return formatDayShort(from);
  return `${formatDayShort(from)} – ${formatDayShort(to)}`;
}

export function periodControlLabel(sel: PeriodSelection): string {
  if (sel.key === "custom" && sel.from && sel.to) {
    return formatCustomRangeLabel(sel.from, sel.to);
  }
  return PERIOD_OPTIONS.find((option) => option.value === sel.key)?.label ?? "Last 30 days";
}

export function periodLabel(period: PeriodKey | PeriodSelection): string {
  const sel = asPeriodSelection(period);
  switch (sel.key) {
    case "today":
      return "today";
    case "yesterday":
      return "yesterday";
    case "7d":
      return "the last 7 days";
    case "14d":
      return "the last 14 days";
    case "30d":
      return "the last 30 days";
    case "90d":
      return "the last 90 days";
    case "all":
      return "all time";
    case "custom":
      if (sel.from && sel.to) return formatCustomRangeLabel(sel.from, sel.to);
      return "the selected dates";
  }
}
