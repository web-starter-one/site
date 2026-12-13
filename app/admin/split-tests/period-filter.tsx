"use client";

import PeriodControl from "@/app/admin/period-control";
import {
  SPLIT_REPORT_EXTRA_OPTIONS,
  type SplitReportPeriodSelection,
} from "@/lib/split-tests/period";

export default function SplitTestPeriodFilter({
  period,
}: {
  period: SplitReportPeriodSelection;
}) {
  return (
    <PeriodControl
      period={period}
      extraOptions={[...SPLIT_REPORT_EXTRA_OPTIONS]}
    />
  );
}
