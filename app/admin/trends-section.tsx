"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from "recharts";
import type { WeeklyPoint } from "@/lib/admin/metrics";
import InfoTooltip from "./info-tooltip";

// Chart stroke values resolve the meaning-named CSS tokens (recharts SVG
// attributes accept var() in modern browsers; /admin is always dark).
const MONEY_IN = "var(--money-in)";
const COUNT_NEUTRAL = "var(--count-neutral)";
const GRID_LINE = "rgba(17,24,39,0.08)";
const AXIS_LINE = "rgba(17,24,39,0.2)";
const AXIS_TEXT = "#6b7280";
const ZERO_LINE = "rgba(17,24,39,0.3)";
const TOOLTIP_BG = "#ffffff";
const TOOLTIP_BORDER = "#c3c9d4";
const TOOLTIP_TEXT = "#111827";

const MIN_POINTS_FOR_CHART = 3;
const CHART_HEIGHT = 180;

function formatCompactMoney(minorUnits: number) {
  const amount = minorUnits / 100;
  if (Math.abs(amount) < 1000) {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(amount);
}

function formatFullMoney(minorUnits: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    minorUnits / 100
  );
}

function formatCompactCount(value: number) {
  if (value < 1000) return value.toLocaleString("en-US");
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

type ValueKind = "money" | "count";

function ChartTooltip({ active, payload, kind }: TooltipContentProps & { kind: ValueKind }) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload as WeeklyPoint | undefined;
  if (!point) return null;

  return (
    <div
      className="rounded-lg px-3 py-2 text-xs"
      style={{
        backgroundColor: TOOLTIP_BG,
        border: `1px solid ${TOOLTIP_BORDER}`,
        color: TOOLTIP_TEXT,
      }}
    >
      <p className="font-medium">Week of {point.weekLabel}</p>
      <p className="mt-0.5 tabular-nums">
        {kind === "money" ? formatFullMoney(point.value) : point.value.toLocaleString("en-US")}
      </p>
    </div>
  );
}

function GatedPlaceholder({ text }: { text: string }) {
  return (
    <div
      className="flex items-center justify-center rounded-lg border border-dashed border-border-strong"
      style={{ height: CHART_HEIGHT }}
    >
      <p className="max-w-[220px] text-center text-sm text-muted">{text}</p>
    </div>
  );
}

function TrendChart({
  series,
  color,
  kind,
}: {
  series: WeeklyPoint[];
  color: string;
  kind: ValueKind;
}) {
  const minValue = Math.min(0, ...series.map((p) => p.value));
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <LineChart data={series} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
        <CartesianGrid stroke={GRID_LINE} vertical={false} />
        <XAxis
          dataKey="weekLabel"
          stroke={AXIS_LINE}
          tick={{ fill: AXIS_TEXT, fontSize: 13 }}
          tickLine={false}
          interval="preserveStartEnd"
        />
        <YAxis
          stroke={AXIS_LINE}
          tick={{ fill: AXIS_TEXT, fontSize: 13 }}
          tickLine={false}
          axisLine={false}
          width={52}
          domain={[minValue, "auto"]}
          tickFormatter={(value: number) =>
            kind === "money" ? formatCompactMoney(value) : formatCompactCount(value)
          }
        />
        <ReferenceLine y={0} stroke={ZERO_LINE} />
        <Tooltip
          content={(props) => <ChartTooltip {...props} kind={kind} />}
          cursor={{ stroke: AXIS_LINE }}
        />
        <Line
          type="monotone"
          dataKey="value"
          stroke={color}
          strokeWidth={3}
          dot={{ r: 3, fill: color, strokeWidth: 0 }}
          activeDot={{ r: 5 }}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

function ChartCard({
  title,
  info,
  series,
  color,
  kind,
  gateMessage,
  className,
}: {
  title: string;
  info: string;
  series: WeeklyPoint[];
  color: string;
  kind: ValueKind;
  gateMessage?: string;
  className?: string;
}) {
  const gated =
    gateMessage ?? (series.length < MIN_POINTS_FOR_CHART ? "Unlocks as data accumulates" : null);

  return (
    <div
      className={`rounded-[14px] border border-border bg-surface px-6 py-[22px] ${className ?? ""}`}
    >
      <div className="mb-3.5 flex items-center gap-2 text-[15.5px] font-semibold text-ink">
        <span>{title}</span>
        <InfoTooltip text={info} />
      </div>
      {gated ? (
        <GatedPlaceholder text={gated} />
      ) : (
        <TrendChart series={series} color={color} kind={kind} />
      )}
    </div>
  );
}

export default function TrendsSection({
  mrrWeekly,
  newCustomersWeekly,
  profitWeekly,
  cumulativeProfitPerCustomerWeekly,
  costTrackingAvailable,
  showMrr = true,
}: {
  /** KIT-011: false leaves the MRR chart out. */
  showMrr?: boolean;
  mrrWeekly: WeeklyPoint[];
  newCustomersWeekly: WeeklyPoint[];
  profitWeekly: WeeklyPoint[];
  cumulativeProfitPerCustomerWeekly: WeeklyPoint[];
  costTrackingAvailable: boolean;
}) {
  return (
    <section>
      <div className="mb-4">
        <div className="flex items-center gap-2.5">
          <h2 className="text-xl font-semibold leading-tight text-ink sm:text-2xl">Trends</h2>
          <InfoTooltip text="The direction of the business, week by week — weekly points over the last 12 weeks. The Period and other filters don't apply here." />
        </div>
      </div>

      {showMrr ? (
      <ChartCard
        title="MRR over time"
        info="Monthly recurring revenue at the end of each week."
        series={mrrWeekly}
        color={MONEY_IN}
        kind="money"
        className="mb-4"
      />
      ) : null}

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <ChartCard
          title="New customers per week"
          info="People who bought for the first time each week — a member is a buyer."
          series={newCustomersWeekly}
          color={COUNT_NEUTRAL}
          kind="count"
        />
        <ChartCard
          title="Profit per week"
          info="Everything collected that week — one-time plus subscription payments — minus that week's ad spend. Before non-ad costs, same basis as the Profit card above."
          series={profitWeekly}
          color={MONEY_IN}
          kind="money"
          gateMessage={
            costTrackingAvailable
              ? profitWeekly.length < MIN_POINTS_FOR_CHART
                ? "Unlocks as data accumulates"
                : undefined
              : "No ad numbers yet"
          }
        />
      </div>

      <ChartCard
        title="Cumulative profit per customer"
        info="Average cumulative profit per customer, week by week after they buy: the revenue from their own first weeks minus what they cost to acquire (CAC). It starts at first-order revenue minus CAC — above zero here because day-one sales already cover the ad cost — and climbs as subscription payments arrive. If CAC ever exceeds day-one revenue, the curve starts below zero and shows the week it crosses into profit."
        series={cumulativeProfitPerCustomerWeekly}
        color={MONEY_IN}
        kind="money"
        gateMessage={
          costTrackingAvailable
            ? cumulativeProfitPerCustomerWeekly.length < MIN_POINTS_FOR_CHART
              ? "Unlocks as data accumulates"
              : undefined
            : "No ad numbers yet"
        }
      />
    </section>
  );
}
