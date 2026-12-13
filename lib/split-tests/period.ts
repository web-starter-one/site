// Client-safe period helpers for /admin/split-tests (no server imports).

import {
  parsePeriodSelection,
  periodBounds,
  periodLabel,
  type PeriodKey,
  type PeriodSelection,
} from "@/lib/admin/period";

export type SplitReportPeriodKey = PeriodKey | "since_start";

export type SplitReportPeriodSelection =
  | PeriodSelection
  | { key: "since_start"; from: null; to: null };

export const SPLIT_REPORT_EXTRA_OPTIONS = [
  { value: "since_start", label: "Since test start" },
] as const;

export function parseSplitReportPeriod(params: {
  period?: string;
  from?: string;
  to?: string;
}): SplitReportPeriodSelection {
  if (params.period === "since_start") {
    return { key: "since_start", from: null, to: null };
  }
  return parsePeriodSelection(params);
}

export function normalizeSplitReportPeriod(
  value: string | undefined
): SplitReportPeriodKey {
  if (value === "since_start") return "since_start";
  return parsePeriodSelection({ period: value }).key;
}

export function splitReportPeriodBounds(
  period: SplitReportPeriodSelection,
  testStart: Date | null
): { since: Date | null; until: Date | null } {
  if (period.key === "since_start") {
    return { since: testStart, until: null };
  }
  return periodBounds(period);
}

export function splitReportPeriodLabel(
  period: SplitReportPeriodSelection
): string {
  if (period.key === "since_start") {
    return "since the test started collecting assignments";
  }
  return periodLabel(period);
}
