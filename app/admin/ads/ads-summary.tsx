import {
  AD_SPEND_UNLOCK_LABEL,
  SUMMARY_INFO,
  type AdsDashboardData,
  type AdsPeriodComparison,
} from "@/lib/admin/ads-shared";
import InfoTooltip from "../info-tooltip";
import FitFigure from "../fit-figure";

function formatMoney(minorUnits: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(minorUnits / 100);
}

function formatRoas(value: number | null) {
  if (value === null) return "—";
  return `${value.toFixed(2)}×`;
}

function ComparisonChip({ comparison }: { comparison: AdsPeriodComparison }) {
  const amount = Math.round(Math.abs(comparison.changePercent));
  const symbol =
    comparison.direction === "up" ? "▲" : comparison.direction === "down" ? "▼" : "–";

  const isGood =
    comparison.direction === "flat"
      ? null
      : comparison.invertGood
        ? comparison.direction === "down"
        : comparison.direction === "up";

  const chipClass =
    isGood === true
      ? "text-money-in bg-[rgba(74,222,128,0.12)]"
      : isGood === false
        ? "text-money-out bg-[rgba(248,113,113,0.14)]"
        : "text-muted bg-transparent";

  return (
    <div className="flex items-center justify-center gap-2 text-[13px] text-muted">
      <span
        className={`inline-block rounded-[7px] px-2 py-0.5 text-[13.5px] font-extrabold tabular-nums ${chipClass}`}
      >
        <span aria-hidden="true">{symbol}</span> {amount}%
      </span>
      <span>vs {comparison.previousLabel}</span>
    </div>
  );
}

function SummaryCard({
  label,
  info,
  value,
  valueClassName,
  comparison,
  unlock,
}: {
  label: string;
  info: string;
  value: string;
  valueClassName: string;
  comparison: AdsPeriodComparison | null;
  unlock?: boolean;
}) {
  return (
    <div className="rounded-[14px] border border-border bg-surface px-3.5 py-5 text-center">
      <div className="inline-flex items-center gap-1.5 text-sm text-muted">
        <span>{label}</span>
        <InfoTooltip text={info} />
      </div>
      {unlock ? (
        <p className="mt-2 text-sm font-medium leading-snug text-muted">{AD_SPEND_UNLOCK_LABEL}</p>
      ) : (
        <FitFigure
          text={value}
          maxPx={28}
          className={`mt-1.5 font-extrabold tracking-tight tabular-nums ${valueClassName}`}
        />
      )}
      {comparison && !unlock && (
        <div className="mt-2">
          <ComparisonChip comparison={comparison} />
        </div>
      )}
    </div>
  );
}

export default function AdsSummary({
  summary,
  adSpendAvailable,
}: {
  summary: AdsDashboardData["summary"];
  adSpendAvailable: boolean;
}) {
  const profit = summary.profit.value ?? 0;
  const unlock = !adSpendAvailable;

  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
      <SummaryCard
        label="Ad spend"
        info={SUMMARY_INFO.spend}
        value={summary.spend.value !== null ? formatMoney(summary.spend.value) : "—"}
        valueClassName="text-money-out"
        comparison={summary.spend.comparison}
        unlock={unlock}
      />
      <SummaryCard
        label="Revenue"
        info={SUMMARY_INFO.revenue}
        value={summary.revenue.value !== null ? formatMoney(summary.revenue.value) : "—"}
        valueClassName="text-money-in"
        comparison={summary.revenue.comparison}
        unlock={unlock}
      />
      <SummaryCard
        label="Profit"
        info={SUMMARY_INFO.profit}
        value={
          summary.profit.value !== null
            ? formatMoney(summary.profit.value)
            : "—"
        }
        valueClassName={profit >= 0 ? "text-money-in" : "text-money-out"}
        comparison={summary.profit.comparison}
        unlock={unlock}
      />
      <SummaryCard
        label="ROAS"
        info={SUMMARY_INFO.roas}
        value={formatRoas(summary.roas.value)}
        valueClassName="text-count-neutral"
        comparison={summary.roas.comparison}
        unlock={unlock}
      />
      <SummaryCard
        label="CAC"
        info={SUMMARY_INFO.cac}
        value={summary.cac.value !== null ? formatMoney(summary.cac.value) : "—"}
        valueClassName="text-money-out"
        comparison={summary.cac.comparison}
        unlock={unlock}
      />
    </div>
  );
}
