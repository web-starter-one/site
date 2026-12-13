import type { ReactNode } from "react";
import type {
  CustomerValueMetrics,
  FunnelResult,
  MoneyBreakdownResult,
  MoneyBreakdownRow,
  OfferFlowPerformance,
  OfferPerformanceCard,
  OneTimeRevenue,
  PeriodComparison,
  SubscriptionEconomics,
  TopKpiData,
} from "@/lib/admin/metrics";
import { AD_SPEND_UNLOCK_LABEL, formatOfferPercent } from "@/lib/admin/metrics";
import { ARM_COLORS } from "./split-tests/arm-colors";
import InfoTooltip from "./info-tooltip";
import FitFigure, { widestFigure } from "./fit-figure";
import { REGISTERED_STAGE_INFO } from "@/lib/admin/events-shared";
import ProductImage from "@/app/members/product-image";
import { productImageSrc } from "@/lib/members/dashboard-catalog";
import { OfferFlowsHeaderValue } from "./offer-flows-header-value";

/** Funnel graphic only — documented color-standard exception (rule 9). */
const FUNNEL_POOL = ARM_COLORS[1]; // yellow visitor pool
const FUNNEL_LEVEL = ARM_COLORS[0]; // blue true-scale levels
const FUNNEL_WON = "#16A34A"; // green Purchased

function formatMoney(minorUnits: number, currency = "usd") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: (currency || "usd").toUpperCase(),
  }).format(minorUnits / 100);
}

function formatCompactMoney(minorUnits: number, currency = "usd") {
  const amount = minorUnits / 100;
  if (Math.abs(amount) < 1000) return formatMoney(minorUnits, currency);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: (currency || "usd").toUpperCase(),
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(amount);
}

function formatSignedCompactMoney(minorUnits: number, currency = "usd") {
  const formatted = formatCompactMoney(Math.abs(minorUnits), currency);
  if (minorUnits > 0) return `+${formatted}`;
  if (minorUnits < 0) return `−${formatted}`;
  return formatted;
}

function formatPercent(value: number | null, maxDigits = 1) {
  if (value === null) return "—";
  const rounded = Number(value.toFixed(maxDigits));
  return `${rounded}%`;
}

function formatCount(value: number) {
  return value.toLocaleString("en-US");
}

function formatCompactDollars(minorUnits: number, currency = "usd") {
  const formatted = formatMoney(Math.abs(minorUnits), currency).replace(/\.00$/, "");
  if (minorUnits > 0) return `+${formatted}`;
  if (minorUnits < 0) return `−${formatted}`;
  return formatted;
}

type ValueTone = "money-in" | "money-out" | "count" | "profit";

function valueToneClass(tone: ValueTone, profitAmount?: number | null): string {
  if (tone === "money-in") return "text-money-in";
  if (tone === "money-out") return "text-money-out";
  if (tone === "profit") {
    return profitAmount !== null &&
      profitAmount !== undefined &&
      profitAmount >= 0
      ? "text-money-in"
      : "text-money-out";
  }
  return "text-count-neutral";
}

function ComparisonChip({ comparison }: { comparison: PeriodComparison }) {
  const amount = comparison.asPoints
    ? Number(Math.abs(comparison.changePercent).toFixed(1))
    : Math.round(Math.abs(comparison.changePercent));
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

function SectionHeading({
  title,
  info,
  extra,
}: {
  title: string;
  info?: string;
  extra?: ReactNode;
}) {
  return (
    <div className="mb-1 flex items-center justify-between gap-4">
      <div className="flex items-center gap-2.5">
        <h2 className="text-xl font-semibold leading-tight text-ink sm:text-2xl">{title}</h2>
        {info && <InfoTooltip text={info} />}
      </div>
      {extra}
    </div>
  );
}

function KpiCard({
  label,
  info,
  value,
  valueTone = "count",
  profitAmount,
  comparison,
  subline,
  unlockLabel,
}: {
  label: string;
  info: string;
  value?: ReactNode;
  valueTone?: ValueTone;
  /** Used when valueTone is "profit" to pick green vs red. */
  profitAmount?: number | null;
  comparison?: PeriodComparison | null;
  subline?: ReactNode;
  unlockLabel?: string | null;
}) {
  return (
    <div className="rounded-[14px] border border-border bg-surface px-3.5 py-5 text-center">
      <div className="inline-flex items-center gap-1.5 text-sm text-muted">
        <span>{label}</span>
        <InfoTooltip text={info} />
      </div>
      {unlockLabel ? (
        <p className="mt-2 text-sm font-medium leading-snug text-muted">{unlockLabel}</p>
      ) : typeof value === "string" ? (
        <FitFigure
          text={value}
          maxPx={28}
          className={`mt-1.5 font-extrabold tracking-tight tabular-nums ${valueToneClass(
            valueTone,
            profitAmount
          )}`}
        />
      ) : (
        <p
          className={`mt-1.5 text-[28px] font-extrabold tracking-tight tabular-nums ${valueToneClass(
            valueTone,
            profitAmount
          )}`}
        >
          {value}
        </p>
      )}
      {comparison && !unlockLabel && (
        <div className="mt-2">
          <ComparisonChip comparison={comparison} />
        </div>
      )}
      {subline && (
        <div className="mt-1.5 text-[12.5px] leading-normal text-muted">{subline}</div>
      )}
    </div>
  );
}

function EmptyState({ text = "No data in this period yet." }: { text?: string }) {
  return (
    <div className="rounded-[14px] border border-border bg-surface p-6">
      <p className="text-center text-base text-muted">{text}</p>
    </div>
  );
}

/** 1 ÷ monthly churn rate, whole months — only when the % is unlocked and > 0. */
function averageSubscriberLifespanMonths(ratePercent: number | null): number | null {
  if (ratePercent === null || ratePercent <= 0) return null;
  return Math.round(100 / ratePercent);
}

const CHURN_INFO_FIRE =
  "Paying subscribers lost in the period as a share of those paying at its start. Payment failures are the recoverable part — the card retries and dunning can win them back. The % unlocks after a full month of paying life; the counts are always real.";

function OverviewKpiCard({
  label,
  info,
  value,
  valueTone = "count",
  signedAmount,
  sizeAs,
}: {
  label: string;
  info: string;
  value: string | null;
  valueTone?: ValueTone;
  signedAmount?: number | null;
  /** The widest figure of the Overview, so all twelve get one size. */
  sizeAs?: string;
}) {
  const display = value ?? "—";
  const toneClass =
    value === null ? "text-ink" : valueToneClass(valueTone, signedAmount);

  return (
    <div className="h-full rounded-[14px] border border-border bg-surface px-6 py-[22px] text-left">
      <div className="mb-2.5 flex items-center gap-1.5 whitespace-nowrap font-sans text-[17px] font-normal text-ink lg:text-[16px] xl:text-[17px]">
        <span>{label}</span>
        <InfoTooltip text={info} />
      </div>
      <FitFigure
        text={display}
        maxPx={40}
        sizeAs={sizeAs}
        className={`admin-overview-value ${toneClass}`}
      />
    </div>
  );
}

function perUnit(amount: number | null, count: number): number | null {
  if (amount === null || count <= 0) return null;
  return amount / count;
}

// ----------------------------------------------------------------------------
// Overview — three rows of four KPI cards
// ----------------------------------------------------------------------------

export function TopKpiRowSection({
  oneTime,
  kpis,
}: {
  oneTime: OneTimeRevenue;
  kpis: TopKpiData;
}) {
  const currency = oneTime.currency;
  const revenue = oneTime.minorUnits;
  const spend =
    kpis.adSpendAvailable && kpis.adSpendMinorUnits !== null ? kpis.adSpendMinorUnits : null;
  const profit = spend === null ? null : revenue - spend;
  const roiPercent =
    spend === null || spend === 0 || profit === null ? null : (profit / spend) * 100;
  const buyers = kpis.newCustomersCount;
  const visitors = kpis.salesPageVisitors;
  const revenuePerBuyer = perUnit(revenue, buyers);
  const costPerBuyer = perUnit(spend, buyers);
  const profitPerBuyer = perUnit(profit, buyers);
  const revenuePerVisitor = perUnit(revenue, visitors);
  const costPerVisitor = perUnit(spend, visitors);
  const profitPerVisitor = perUnit(profit, visitors);
  // KIT-015: all twelve figures share the size at which the widest one fits.
  const sizeAs = widestFigure([
    formatMoney(revenue, currency),
    spend === null ? null : formatMoney(spend, currency),
    profit === null ? null : formatMoney(profit, currency),
    roiPercent === null ? null : formatPercent(roiPercent, 1),
    formatCount(buyers),
    formatCount(visitors),
  ]);

  return (
    <section>
      <SectionHeading
        title="Overview"
        info="Headline numbers for the selected period and traffic filters."
      />
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 items-stretch gap-3 sm:gap-4 lg:grid-cols-4">
          <OverviewKpiCard
            sizeAs={sizeAs}
            label="Revenue"
            info="One-time product revenue in the period, not including subscription collections."
            value={formatMoney(revenue, currency)}
            valueTone="money-in"
          />
          <OverviewKpiCard
            sizeAs={sizeAs}
            label="Ad Spend"
            info="Meta ad spend in the period."
            value={spend === null ? null : formatMoney(spend, currency)}
            valueTone="count"
          />
          <OverviewKpiCard
            sizeAs={sizeAs}
            label="Profit"
            info="One-time revenue minus ad spend."
            value={profit === null ? null : formatMoney(profit, currency)}
            valueTone="profit"
            signedAmount={profit}
          />
          <OverviewKpiCard
            sizeAs={sizeAs}
            label="ROI"
            info="Profit divided by ad spend, as a percent."
            value={roiPercent === null ? null : formatPercent(roiPercent, 1)}
            valueTone="profit"
            signedAmount={roiPercent}
          />
        </div>
        <div className="grid grid-cols-2 items-stretch gap-3 sm:gap-4 lg:grid-cols-4">
          <OverviewKpiCard
            sizeAs={sizeAs}
            label="AOV"
            info="Average Order Value: revenue divided by buyers."
            value={revenuePerBuyer === null ? null : formatMoney(revenuePerBuyer, currency)}
            valueTone="count"
          />
          <OverviewKpiCard
            sizeAs={sizeAs}
            label="CAC"
            info="Customer Acquisition Cost: ad spend divided by buyers."
            value={costPerBuyer === null ? null : formatMoney(costPerBuyer, currency)}
            valueTone="count"
          />
          <OverviewKpiCard
            sizeAs={sizeAs}
            label="Profit Per Buyer"
            info="Profit divided by buyers."
            value={profitPerBuyer === null ? null : formatMoney(profitPerBuyer, currency)}
            valueTone="profit"
            signedAmount={profitPerBuyer}
          />
          <OverviewKpiCard
            sizeAs={sizeAs}
            label="Buyers"
            info="People whose first succeeded purchase fell in the period."
            value={formatCount(buyers)}
            valueTone="count"
          />
        </div>
        <div className="grid grid-cols-2 items-stretch gap-3 sm:gap-4 lg:grid-cols-4">
          <OverviewKpiCard
            sizeAs={sizeAs}
            label="EPC"
            info="Earnings Per Click: revenue divided by visitors."
            value={revenuePerVisitor === null ? null : formatMoney(revenuePerVisitor, currency)}
            valueTone="count"
          />
          <OverviewKpiCard
            sizeAs={sizeAs}
            label="CPC"
            info="Cost Per Click: ad spend divided by visitors."
            value={costPerVisitor === null ? null : formatMoney(costPerVisitor, currency)}
            valueTone="count"
          />
          <OverviewKpiCard
            sizeAs={sizeAs}
            label="Profit Per Visitor"
            info="Profit divided by sales-page visitors."
            value={profitPerVisitor === null ? null : formatMoney(profitPerVisitor, currency)}
            valueTone="profit"
            signedAmount={profitPerVisitor}
          />
          <OverviewKpiCard
            sizeAs={sizeAs}
            label="Visitors"
            info="People who viewed the sales page in the period."
            value={formatCount(visitors)}
            valueTone="count"
          />
        </div>
      </div>
    </section>
  );
}

// ----------------------------------------------------------------------------
// Funnel — two-zone viz (yellow pool + true-scale levels + ramp connectors)
// ----------------------------------------------------------------------------

const STAGE_INFO: Record<string, string> = {
  sales_page: "Everyone who viewed the sales page in the period.",
  checkout_gate: "Visitors who clicked to buy and reached the sign-in step.",
  payment_step: REGISTERED_STAGE_INFO,
  purchased: "People who completed a purchase.",
};

const LEVEL_MAX_WIDTH_PCT = 55;
// One tenth above the old ~9% true-scale floor — not ten percentage points.
const LEVEL_MIN_WIDTH_PCT = 10;

function funnelLevelWidthPct(visitors: number, levelMax: number): number {
  return Math.max(
    (visitors / Math.max(levelMax, 1)) * LEVEL_MAX_WIDTH_PCT,
    LEVEL_MIN_WIDTH_PCT
  );
}

function centeredRampClip(topWidthPct: number, bottomWidthPct: number): string {
  const topPad = (100 - topWidthPct) / 2;
  const bottomPad = (100 - bottomWidthPct) / 2;
  return `polygon(${topPad}% 0, ${100 - topPad}% 0, ${100 - bottomPad}% 100%, ${bottomPad}% 100%)`;
}

function DownArrow() {
  return (
    <svg width="12" height="14" viewBox="0 0 12 14" fill="none" aria-hidden="true">
      <path
        d="M6 1.5v11M1.8 8.4 6 12.6l4.2-4.2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function FunnelSection({ funnel }: { funnel: FunnelResult }) {
  const hasData = funnel.stages.some((stage) => stage.visitors > 0);
  const levelMax = Math.max(...funnel.stages.slice(1).map((s) => s.visitors), 1);

  return (
    <section>
      <SectionHeading
        title="Funnel"
        info="Closed funnel over the selected period — each stage only counts people who completed every earlier stage. The percentage between steps is the share of the step above who continue to the next step. The top band is the visitor pool, not a funnel level, and is not drawn to the funnel's scale; the three funnel levels below it are drawn to true scale against each other."
      />
      {!hasData ? (
        <EmptyState />
      ) : (
        <div className="rounded-[14px] border border-border bg-surface px-3.5 py-5 sm:px-7 sm:py-6">
          {funnel.stages.map((stage, index) => {
            const isPool = index === 0;
            const isWon = index === funnel.stages.length - 1;
            const widthPct = isPool
              ? 100
              : funnelLevelWidthPct(stage.visitors, levelMax);
            const nextStage = funnel.stages[index + 1];
            const nextWidthPct =
              nextStage === undefined
                ? widthPct
                : funnelLevelWidthPct(nextStage.visitors, levelMax);
            const countColor = isPool ? FUNNEL_POOL : isWon ? FUNNEL_WON : FUNNEL_LEVEL;
            const bandColor = isPool ? FUNNEL_POOL : isWon ? FUNNEL_WON : FUNNEL_LEVEL;

            return (
              <div key={stage.key}>
                <div className="grid items-center gap-x-4 gap-y-2 md:grid-cols-[200px_1fr_230px] md:gap-x-[26px]">
                  <div className="flex items-center justify-start gap-2 text-left text-base font-semibold text-ink md:justify-end md:text-right">
                    <span>{stage.label}</span>
                    <InfoTooltip text={STAGE_INFO[stage.key] ?? ""} />
                  </div>
                  <div className="w-full">
                    <div
                      className="mx-auto h-11 rounded-[3px] md:h-[54px]"
                      style={{ width: `${widthPct}%`, backgroundColor: bandColor }}
                    />
                  </div>
                  <div className="flex flex-wrap items-baseline justify-center gap-x-3 gap-y-0.5 text-center md:block md:text-left">
                    <div
                      className="text-[19px] font-extrabold leading-tight tabular-nums md:text-[23px]"
                      style={{ color: countColor }}
                    >
                      {formatCount(stage.visitors)}
                    </div>
                    <div className="text-[13.5px] text-muted">
                      {stage.percentOfFirst !== null
                        ? `${formatPercent(stage.percentOfFirst, 1)} of visitors`
                        : "—"}
                    </div>
                  </div>
                </div>

                {index < funnel.conversions.length && (
                  <div className="grid md:grid-cols-[200px_1fr_230px] md:gap-x-[26px]">
                    <div className="relative col-start-1 h-10 overflow-visible md:col-start-2 md:h-[46px]">
                      <div
                        className="absolute inset-0"
                        style={{
                          backgroundColor: "rgba(37,99,235,0.10)",
                          clipPath: centeredRampClip(widthPct, nextWidthPct),
                        }}
                      />
                      <span className="absolute left-1/2 top-1/2 z-[1] flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 overflow-visible whitespace-nowrap text-[12.5px] font-bold text-ink md:text-sm">
                        {formatPercent(funnel.conversions[index], 1)} <DownArrow />
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

// ----------------------------------------------------------------------------
// Money breakdown tables — By ad account / By traffic source
// ----------------------------------------------------------------------------

function MoneyBreakdownTable({
  nameHeader,
  rows,
  currency,
  adSpendAvailable,
}: {
  nameHeader: string;
  rows: MoneyBreakdownRow[];
  currency: string;
  adSpendAvailable: boolean;
}) {
  return (
    <div className="max-w-full min-w-0 overflow-hidden rounded-[14px] border border-border bg-surface">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[880px] border-collapse text-left">
        <thead>
          <tr>
            <th className="whitespace-nowrap border-b border-border px-2.5 py-2.5 text-sm font-semibold text-muted">
              {nameHeader}
            </th>
            {(
              [
                "Visitors",
                "New customers",
                "Overall conv.",
                "Ad spend",
                "Revenue",
                "Profit",
                "$ per visitor",
                "CAC",
              ] as const
            ).map((label) => (
              <th
                key={label}
                className="whitespace-nowrap border-b border-border px-2.5 py-2.5 text-right text-sm font-semibold text-muted"
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const costUnlock = !adSpendAvailable && row.isAdRow;
            return (
              <tr key={row.key} className="border-b border-border last:border-b-0">
                <td
                  className={`whitespace-nowrap px-2.5 py-4 text-base font-semibold ${
                    row.muted ? "text-muted" : "text-ink"
                  }`}
                >
                  {row.label}
                </td>
                <td className="whitespace-nowrap px-2.5 py-4 text-right text-[15.5px] tabular-nums text-ink">
                  {formatCount(row.visitors)}
                </td>
                <td className="whitespace-nowrap px-2.5 py-4 text-right text-[15.5px] tabular-nums text-ink">
                  {formatCount(row.newCustomers)}
                </td>
                <td className="whitespace-nowrap px-2.5 py-4 text-right text-[17px] font-extrabold tabular-nums text-count-neutral">
                  {formatPercent(row.overallConversion, 1)}
                </td>
                <td
                  className={`whitespace-nowrap px-2.5 py-4 text-right text-[15.5px] tabular-nums ${
                    costUnlock
                      ? "text-muted"
                      : row.adSpendMinorUnits !== null
                        ? "font-bold text-money-out"
                        : "text-ink"
                  }`}
                >
                  {costUnlock
                    ? AD_SPEND_UNLOCK_LABEL
                    : row.adSpendMinorUnits !== null
                      ? formatCompactMoney(row.adSpendMinorUnits, currency)
                      : "—"}
                </td>
                <td className="whitespace-nowrap px-2.5 py-4 text-right text-[15.5px] tabular-nums text-ink">
                  {formatCompactMoney(row.revenueMinorUnits, currency)}
                </td>
                <td
                  className={`whitespace-nowrap px-2.5 py-4 text-right text-[17px] font-extrabold tabular-nums ${
                    costUnlock
                      ? "text-muted"
                      : row.profitMinorUnits === null
                        ? "text-ink"
                        : row.profitMinorUnits >= 0
                          ? "text-money-in"
                          : "text-money-out"
                  }`}
                >
                  {costUnlock
                    ? AD_SPEND_UNLOCK_LABEL
                    : row.profitMinorUnits !== null
                      ? formatSignedCompactMoney(row.profitMinorUnits, currency)
                      : "—"}
                </td>
                <td className="whitespace-nowrap px-2.5 py-4 text-right">
                  <span className="text-xl font-extrabold tabular-nums text-money-in">
                    {row.earningsPerVisitorMinorUnits !== null
                      ? formatCompactMoney(row.earningsPerVisitorMinorUnits, currency)
                      : "—"}
                  </span>
                  {row.costPerVisitorMinorUnits !== null && (
                    <span className="mt-0.5 block text-[12.5px] font-semibold text-money-out">
                      cost {formatCompactMoney(row.costPerVisitorMinorUnits, currency)}
                    </span>
                  )}
                </td>
                <td
                  className={`whitespace-nowrap px-2.5 py-4 text-right text-[17px] font-extrabold tabular-nums ${
                    costUnlock
                      ? "text-muted"
                      : row.cacMinorUnits !== null
                        ? "text-money-out"
                        : "text-ink"
                  }`}
                >
                  {costUnlock
                    ? AD_SPEND_UNLOCK_LABEL
                    : row.cacMinorUnits !== null
                      ? formatMoney(row.cacMinorUnits, currency)
                      : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </div>
  );
}

export function ByAdAccountSection({
  result,
  currency,
  adSpendAvailable,
}: {
  result: MoneyBreakdownResult;
  currency: string;
  adSpendAvailable: boolean;
}) {
  return (
    <section>
      <SectionHeading
        title="By ad account"
        info="Each Meta ad account's spend beside what its traffic earned and the profit it left behind. This is the account breakdown, so it ignores the Ad account filter above. Accounts show the names you assign, never account IDs. Visitors with no Meta campaign ID sit in the Not-from-ads row; spend and cost never apply to them."
      />
      {result.rows.length === 0 ? (
        <EmptyState />
      ) : (
        <MoneyBreakdownTable
          nameHeader="Ad account"
          rows={result.rows}
          currency={currency}
          adSpendAvailable={adSpendAvailable}
        />
      )}
    </section>
  );
}

export function ByTrafficSourceSection({
  result,
  currency,
  adSpendAvailable,
}: {
  result: MoneyBreakdownResult;
  currency: string;
  adSpendAvailable: boolean;
}) {
  return (
    <section>
      <SectionHeading
        title="By traffic source"
        info="Organic and ads side by side, using the source tracked on each visitor's first visit. Stage-by-stage counts live in the funnel above; this table answers the money question per source."
      />
      {result.rows.length === 0 ? (
        <EmptyState />
      ) : (
        <MoneyBreakdownTable
          nameHeader="Source"
          rows={result.rows}
          currency={currency}
          adSpendAvailable={adSpendAvailable}
        />
      )}
    </section>
  );
}

// ----------------------------------------------------------------------------
// Bump & upsell performance
// ----------------------------------------------------------------------------

export function BumpPerformanceSection({
  cards,
}: {
  cards: OfferPerformanceCard[];
}) {
  return (
    <section>
      <SectionHeading
        title="Bump & Upsell Performance"
        info="How often each bump and upsell is taken by front-end buyers in the period: take-rate is distinct takers ÷ distinct front-end buyers, under the same filters. Revenue is that product's money in the period (Monthly Plan: subscription collections). Per Buyer is that revenue divided by front-end buyers."
      />
      {cards.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 min-[1200px]:grid-cols-2">
          {cards.map((card) => {
            const stats = [
              {
                label: card.unitsHeading,
                value: formatCount(card.units),
                tone: "text-ink",
              },
              {
                label: "Take rate",
                value: formatPercent(card.takeRate, 1),
                tone: "text-ink",
              },
              {
                label: "Revenue",
                value: formatMoney(card.revenueMinorUnits, card.currency),
                tone: "text-money-in",
              },
              {
                label: "Per Buyer",
                value:
                  card.perBuyerMinorUnits === null
                    ? "—"
                    : formatMoney(card.perBuyerMinorUnits, card.currency),
                tone: "text-money-in",
              },
            ];
            return (
              <div
                key={card.productKey}
                className="@container flex flex-col overflow-hidden rounded-[14px] border border-border bg-surface"
              >
                <div className="flex h-[129.25px] shrink-0 items-start gap-3 px-6 py-6">
                  <ProductImage
                    src={productImageSrc(card.productKey, card.imageUrl)}
                    alt={card.productName}
                    className="h-16 w-16 shrink-0 rounded-[12px] bg-surface-2"
                    sizes="64px"
                    fit="contain"
                  />
                  <div className="min-w-0">
                    <span className="inline-block rounded-full border border-border px-2.5 py-0.5 text-[12.5px] font-semibold text-muted">
                      {card.role}
                    </span>
                    <p className="mt-1.5 text-[20px] font-semibold leading-snug text-ink">
                      {card.productName}
                    </p>
                    {card.subtitle ? (
                      <p className="mt-0.5 text-sm text-muted">{card.subtitle}</p>
                    ) : null}
                  </div>
                </div>
                <div className="h-px w-full bg-border" role="presentation" />
                <div className="grid grid-cols-2 @[435px]:grid-cols-[110px_110px_minmax(0,1fr)_minmax(0,1fr)]">
                  {stats.map((stat, index) => (
                    <div
                      key={stat.label}
                      className={`flex min-w-0 flex-col items-center py-5 text-center ${
                        index % 2 === 1 ? "border-l border-border" : ""
                      } ${
                        index === 2 ? "@[435px]:border-l @[435px]:border-border" : ""
                      } ${
                        index >= 2
                          ? "border-t border-border @[435px]:border-t-0"
                          : ""
                      }`}
                    >
                      <p className="text-sm text-muted">{stat.label}</p>
                      <p
                        className={`mt-1 whitespace-nowrap text-[24px] font-bold leading-none tabular-nums ${stat.tone}`}
                      >
                        {stat.value}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

// ----------------------------------------------------------------------------
// Offer Flows
// ----------------------------------------------------------------------------

const ROLE_CHIP_CLASSES: Record<string, string> = {
  "Main Offer": "border-[#b45309] text-[#b45309] bg-[#b45309]/10",
  "Bump": "border-[#7e22ce] text-[#7e22ce] bg-[#7e22ce]/10",
  "Upsell 1": "border-[#0369a1] text-[#0369a1] bg-[#0369a1]/10",
  "Upsell 2": "border-[#0369a1] text-[#0369a1] bg-[#0369a1]/10",
};

export function OfferFlowsCards({
  flows,
}: {
  flows: OfferFlowPerformance[];
}) {
  if (flows.length === 0) {
    return <EmptyState />;
  }

  return (
    <div className="flex flex-col gap-4">
      {flows.map((flow) => (
        <div
          key={flow.flowKey}
          className="overflow-hidden rounded-[14px] border border-border bg-surface"
        >
          <div className="overflow-x-auto">
            <div className="min-w-[860px]">
              {/* Card Header */}
              <div className="grid grid-cols-[104px_minmax(140px,254px)_minmax(140px,250px)_minmax(8px,1fr)_70px_1px_76px_1px_125px_1px_145px] items-stretch px-6 py-0.5">
                <div className="col-span-4 flex items-center gap-3 py-3">
                  <h3 className="text-[22px] font-bold text-ink">{flow.flowName}</h3>
                  <span className="rounded-full border border-border px-3 py-1 text-xs font-medium text-muted">
                    {flow.label}
                  </span>
                </div>

                {/* Price */}
                <div className="flex w-full items-center justify-center text-center py-3">
                  <span className="text-xs font-medium text-muted">Price</span>
                </div>

                <div className="my-0.5 w-px shrink-0 self-stretch bg-border" role="presentation" />

                {/* Buyers */}
                <div className="flex w-full items-center justify-center text-center py-3">
                  <span className="text-xs font-medium text-muted">Buyers</span>
                </div>

                <div className="my-0.5 w-px shrink-0 self-stretch bg-border" role="presentation" />

                {/* Revenue */}
                <div className="flex w-[125px] flex-col items-center justify-center text-center py-3">
                  <span className="text-xs font-medium text-muted">Revenue</span>
                  <div className="mt-1.5 flex w-full items-baseline justify-center">
                    <OfferFlowsHeaderValue
                      value={formatMoney(flow.revenueMinorUnits, flow.currency)}
                    />
                  </div>
                </div>

                <div className="my-0.5 w-px shrink-0 self-stretch bg-border" role="presentation" />

                {/* Revenue Per Buyer */}
                <div className="flex w-[145px] flex-col items-center justify-center text-center py-3">
                  <span className="text-xs font-medium text-muted">Revenue Per Buyer</span>
                  <div className="mt-1.5 flex w-full items-baseline justify-center">
                    <OfferFlowsHeaderValue
                      value={formatMoney(flow.revenuePerBuyerMinorUnits, flow.currency)}
                    />
                  </div>
                </div>
              </div>

              <div className="h-px w-full bg-border" role="presentation" />

              {/* Rows */}
              {flow.rows.map((row, idx) => (
                <div key={row.productKey + row.role}>
                  <div className="grid grid-cols-[104px_minmax(140px,254px)_minmax(140px,250px)_minmax(8px,1fr)_70px_1px_76px_1px_125px_1px_145px] px-6 py-0.5">
                    {/* Column 1: Role chip */}
                    <div className="min-w-0 flex items-center justify-start py-3.5 pr-3">
                      <span
                        className={`inline-flex items-center justify-center rounded-full border px-3 py-0.5 text-xs font-semibold ${
                          ROLE_CHIP_CLASSES[row.role] ?? "border-border text-muted"
                        }`}
                      >
                        {row.role}
                      </span>
                    </div>

                    {/* Column 2: Product name */}
                    <div className="min-w-0 flex items-center truncate text-left text-sm font-semibold text-ink py-3.5 pr-4">
                      <span className="truncate">{row.productName}</span>
                    </div>

                    {/* Column 3: Bar & percent */}
                    <div className="min-w-0 flex items-center gap-3 py-3.5">
                      <div className="h-4 min-w-0 flex-1 overflow-hidden rounded-[4px] border border-border bg-surface-2">
                        <div
                          className="h-full rounded-[3px] bg-[#2563eb]"
                          style={{
                            width: `${Math.min(100, Math.max(0, row.percent ?? 0))}%`,
                          }}
                        />
                      </div>
                      <span className="w-[48px] shrink-0 text-left text-sm font-semibold tabular-nums text-ink">
                        {formatOfferPercent(row.percent)}
                      </span>
                    </div>

                    {/* Column 4: Flexible spacer column */}
                    <div />

                    {/* Column 5: Price */}
                    <div className="flex w-full items-center justify-center text-center py-3.5">
                      <span className="text-sm font-medium tabular-nums text-ink">
                        {row.priceDisplay}
                      </span>
                    </div>

                    <div className="my-0.5 w-px shrink-0 self-stretch bg-border" role="presentation" />

                    {/* Column 6: Buyers */}
                    <div className="flex w-full items-center justify-center text-center py-3.5">
                      <span className="text-sm font-medium tabular-nums text-ink">
                        {row.buyers}
                      </span>
                    </div>

                    <div className="my-0.5 w-px shrink-0 self-stretch bg-border" role="presentation" />

                    {/* Column 7: Revenue */}
                    <div className="flex w-[125px] items-center justify-center text-center py-3.5">
                      <span className="text-sm font-medium tabular-nums text-money-in">
                        {formatMoney(row.revenueMinorUnits, flow.currency)}
                      </span>
                    </div>

                    <div className="my-0.5 w-px shrink-0 self-stretch bg-border" role="presentation" />

                    {/* Column 8: Revenue Per Buyer */}
                    <div className="flex w-[145px] items-center justify-center text-center py-3.5">
                      <span className="text-sm font-medium tabular-nums text-money-in">
                        {formatMoney(row.revenuePerBuyerMinorUnits, flow.currency)}
                      </span>
                    </div>
                  </div>
                  {idx < flow.rows.length - 1 && (
                    <div className="h-px w-full bg-border" role="presentation" />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function OfferFlowsSection({
  flows,
}: {
  flows: OfferFlowPerformance[];
}) {
  return (
    <section>
      <SectionHeading
        title="Offer Flows"
        info="Performance by offer flow: take-rate is distinct takers ÷ distinct flow buyers with a succeeded front-end purchase in the period. Revenue is that product's money from the flow's checkouts (Monthly Plan: subscription collections). Revenue Per Buyer is revenue divided by flow buyers."
      />
      <OfferFlowsCards flows={flows} />
    </section>
  );
}

// ----------------------------------------------------------------------------
// Fire App subscriptions
// ----------------------------------------------------------------------------

function customerValueWindowInfo(days: 30 | 60 | 90) {
  return `Average revenue each customer produced in their own first ${days} days after their first purchase — one-time and subscription payments — across every customer who's reached ${days} days, compared with what an ad-acquired customer cost this period (CAC). The filters above don't apply.`;
}

const CUSTOMER_VALUE_LIFETIME_INFO =
  "The main number is the observed average total revenue per customer across everyone past 90 days — every dollar they've spent so far. The lifespan line is a projection per paying subscriber (1 ÷ churn). Only a minority of customers become paying subscribers, so the observed value climbs toward the mature blend as the base ages — a young base reading low is expected, not broken. The filters above don't apply.";

export function FireAppSubscriptionsSection({
  stats,
  customerValue,
  cacMinorUnits,
  adSpendAvailable,
  monthlyPlan = true,
}: {
  stats: SubscriptionEconomics;
  customerValue: CustomerValueMetrics;
  cacMinorUnits: number | null;
  adSpendAvailable: boolean;
  /** KIT-011: false leaves the subscription cards out and keeps customer value. */
  monthlyPlan?: boolean;
}) {
  const trial = stats.trialToPaid;
  const churn = stats.churn;
  const change = stats.mrrChange;
  const lifespanMonths = monthlyPlan && churn.rateUnlocked
    ? averageSubscriberLifespanMonths(churn.ratePercent)
    : null;

  const rateLabel =
    stats.trialToPaid.ratePercent !== null
      ? ` (${formatPercent(stats.trialToPaid.ratePercent, 0)})`
      : "";
  const projectedInfo = `Current MRR plus trials in progress, weighted by the current trial → paid rate${rateLabel}. Until that rate exists, the projection assumes every trial converts and says so here.`;

  const ltvCacRatio =
    adSpendAvailable &&
    cacMinorUnits !== null &&
    cacMinorUnits > 0 &&
    customerValue.lifetimeAverageMinorUnits !== null
      ? customerValue.lifetimeAverageMinorUnits / cacMinorUnits
      : null;

  return (
    <section>
      <SectionHeading
        title={monthlyPlan ? "Subscriptions" : "Customer value"}
        info={
          monthlyPlan
            ? "The subscription business end to end: the trial pipeline, conversion, loss, and exactly what moved MRR. Counts are live from Stripe; the trial, churn, and MRR change figures cover the selected period; the Revenue / customer and Lifetime value figures follow each customer's own clock and ignore the filters."
            : undefined
        }
      />
      {monthlyPlan && stats.error ? (
        <EmptyState text={stats.error} />
      ) : (
        <div className="flex flex-col gap-4">
          {monthlyPlan ? (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <KpiCard
              label="In trial"
              info="Subscriptions currently in their free trial. The dollar line is what they become each month if they convert."
              value={formatCount(stats.inTrialCount)}
              valueTone="count"
              subline={
                <span>
                  <b className="font-bold text-ink">
                    {formatMoney(stats.inTrialPendingMinorUnits, stats.currency)}/mo
                  </b>{" "}
                  pending
                </span>
              }
            />
            <KpiCard
              label="Trial → paid"
              info="Of the trials that ended in the period, the share that converted to a paying subscription. Until the first trials end, this shows an unlocks state instead of a fake number."
              unlockLabel={trial.unlocked ? null : trial.unlockLabel}
              value={trial.ratePercent !== null ? formatPercent(trial.ratePercent, 0) : "—"}
              valueTone="count"
              subline={
                trial.unlocked &&
                trial.wonMinorUnits !== null &&
                trial.convertedCount !== null &&
                trial.endedCount !== null ? (
                  <span>
                    <b className="font-bold text-ink">
                      +{formatMoney(trial.wonMinorUnits, stats.currency)}/mo
                    </b>{" "}
                    won · {formatCount(trial.convertedCount)} of {formatCount(trial.endedCount)}{" "}
                    trials
                  </span>
                ) : undefined
              }
            />
            <KpiCard
              label="Active paying"
              info="Subscriptions currently paying each month. The split is Monthly Plan vs Monthly Plan Pro, counted from each subscription's live Stripe price — real from day one."
              value={formatCount(stats.activePayingCount)}
              valueTone="count"
              subline={
                stats.activePayingCount > 0 ? (
                  <span>
                    {formatCount(stats.activeOnProCount)} on Pro ·{" "}
                    {stats.proShareOfPayingPercent !== null
                      ? `${stats.proShareOfPayingPercent.toFixed(1)}%`
                      : "—"}{" "}
                    of paying
                  </span>
                ) : undefined
              }
            />
            <KpiCard
              label="Churn"
              info={CHURN_INFO_FIRE}
              unlockLabel={churn.rateUnlocked ? null : churn.unlockLabel}
              value={churn.ratePercent !== null ? formatPercent(churn.ratePercent, 1) : "—"}
              valueTone="count"
              subline={
                <span>
                  <b className="font-bold text-ink">
                    −{formatMoney(churn.lostMinorUnits, stats.currency)}/mo
                  </b>{" "}
                  lost · {formatCount(churn.cancelledCount)} cancelled ·{" "}
                  {formatCount(churn.failedPaymentCount)} failed payments
                </span>
              }
            />
            <KpiCard
              label="Current MRR"
              info="Monthly recurring revenue from active paying subscriptions right now."
              value={formatMoney(stats.currentMrrMinorUnits, stats.currency)}
              valueTone="money-in"
            />
            <KpiCard
              label="Projected MRR"
              info={projectedInfo}
              value={formatMoney(stats.projectedMrrMinorUnits, stats.currency)}
              valueTone="money-in"
              subline={
                <span>
                  <b className="font-bold text-ink">
                    +{formatMoney(stats.projectedExtraMinorUnits, stats.currency)}/mo
                  </b>{" "}
                  expected from {formatCount(stats.inTrialCount)} trials
                  {stats.projectedAssumesAllConvert ? " (assumes all convert)" : ""}
                </span>
              }
            />
            <KpiCard
              label="ARPU"
              info="Average revenue per paying subscriber: MRR ÷ active paying. The Pro share on Active paying pulls this above the Monthly Plan's price."
              value={
                stats.arpuMinorUnits !== null
                  ? formatMoney(stats.arpuMinorUnits, stats.currency)
                  : "—"
              }
              valueTone="money-in"
            />
            <KpiCard
              label="MRR change"
              info="Exactly what moved MRR in the period: new paying subscribers, plan upgrades, downgrades, and cancellations."
              unlockLabel={change.unlocked ? null : change.unlockLabel}
              value={
                change.netMinorUnits !== null
                  ? formatCompactDollars(change.netMinorUnits, stats.currency)
                  : "—"
              }
              valueTone="profit"
              profitAmount={change.netMinorUnits}
              subline={
                change.unlocked &&
                change.newMinorUnits !== null &&
                change.upgradesMinorUnits !== null &&
                change.downgradesMinorUnits !== null &&
                change.cancelledMinorUnits !== null ? (
                  <span>
                    +{formatMoney(change.newMinorUnits, stats.currency)} new · +
                    {formatMoney(change.upgradesMinorUnits, stats.currency)} upgrades
                    {change.upgradesCount !== null ? ` (${formatCount(change.upgradesCount)})` : ""}
                    <br />−{formatMoney(change.downgradesMinorUnits, stats.currency)} downgrades · −
                    {formatMoney(change.cancelledMinorUnits, stats.currency)} cancelled
                  </span>
                ) : undefined
              }
            />
          </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {customerValue.windows.map((window) => {
              const avg = window.averageMinorUnits;
              const ahead =
                adSpendAvailable &&
                cacMinorUnits !== null &&
                avg !== null
                  ? avg - cacMinorUnits
                  : null;

              return (
                <KpiCard
                  key={window.days}
                  label={`Revenue / customer — ${window.days} days`}
                  info={customerValueWindowInfo(window.days)}
                  unlockLabel={window.unlocked ? null : window.unlockLabel}
                  value={
                    avg !== null ? formatMoney(avg, customerValue.currency) : "—"
                  }
                  valueTone="money-in"
                  subline={
                    !window.unlocked ? undefined : !adSpendAvailable ? (
                      <span className="text-muted">{AD_SPEND_UNLOCK_LABEL}</span>
                    ) : ahead !== null && cacMinorUnits !== null ? (
                      <span>
                        <b
                          className={`font-bold ${
                            ahead >= 0 ? "text-money-in" : "text-money-out"
                          }`}
                        >
                          {ahead >= 0 ? "+" : "−"}
                          {formatMoney(Math.abs(ahead), customerValue.currency)}
                        </b>{" "}
                        vs CAC {formatMoney(cacMinorUnits, customerValue.currency)}
                      </span>
                    ) : undefined
                  }
                />
              );
            })}
            <KpiCard
              label="Lifetime value — 90+ day customers"
              info={CUSTOMER_VALUE_LIFETIME_INFO}
              unlockLabel={
                customerValue.lifetimeUnlocked ? null : customerValue.lifetimeUnlockLabel
              }
              value={
                customerValue.lifetimeAverageMinorUnits !== null
                  ? formatMoney(customerValue.lifetimeAverageMinorUnits, customerValue.currency)
                  : "—"
              }
              valueTone="money-in"
              subline={
                customerValue.lifetimeUnlocked ? (
                  <span className="flex flex-col gap-0.5">
                    {!adSpendAvailable ? (
                      <span className="text-muted">{AD_SPEND_UNLOCK_LABEL}</span>
                    ) : ltvCacRatio !== null ? (
                      <span>
                        LTV : CAC{" "}
                        <b className="font-bold text-ink">
                          {ltvCacRatio.toFixed(1)} : 1
                        </b>{" "}
                        — young base, climbing
                      </span>
                    ) : null}
                    {lifespanMonths !== null ? (
                      <span>≈ {lifespanMonths} months average subscriber lifespan</span>
                    ) : null}
                  </span>
                ) : undefined
              }
            />
          </div>
        </div>
      )}
    </section>
  );
}
