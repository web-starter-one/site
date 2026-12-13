"use client";

import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from "recharts";
import {
  buildRevenuePerCheckoutSeries,
  resolveSeriesWindowEndMs,
  type SeriesEventPurchase,
  type SeriesEventView,
  type SeriesGranularity,
} from "@/lib/split-tests/revenue-series";
import { ARM_COLORS, CHART_NEUTRAL, armColor } from "./arm-colors";

const MIN_POINTS_FOR_CHART = 3;
const CHART_HEIGHT = 380;
const TICK_SIZE = 14;

const GRANULARITY_OPTIONS: { value: SeriesGranularity; label: string }[] = [
  { value: "hour", label: "Hourly" },
  { value: "six_hours", label: "6 hours" },
  { value: "day", label: "Daily" },
];

function formatMoney2(minorUnits: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minorUnits / 100);
}

type ChartRow = { dayLabel: string } & Record<string, string | number | null>;

function ChartTooltip({
  active,
  payload,
  armKeys,
  armLabels,
}: TooltipContentProps & {
  armKeys: string[];
  armLabels: Record<string, string>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as ChartRow | undefined;
  if (!row) return null;

  return (
    <div
      className="rounded-lg px-3 py-2 text-sm"
      style={{
        backgroundColor: CHART_NEUTRAL.tooltipBg,
        border: `1px solid ${CHART_NEUTRAL.tooltipBorder}`,
        color: CHART_NEUTRAL.tooltipText,
      }}
    >
      <p className="font-medium">{row.dayLabel}</p>
      <ul className="mt-1 flex flex-col gap-0.5">
        {armKeys.map((key, i) => {
          const raw = row[key];
          if (raw == null || typeof raw !== "number") return null;
          return (
            <li key={key} className="tabular-nums flex items-center gap-2">
              <span
                className="inline-block h-2.5 w-2.5 flex-shrink-0 rounded-full"
                style={{ backgroundColor: armColor(i) }}
                aria-hidden="true"
              />
              {armLabels[key] ?? key}: {formatMoney2(raw)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function RevenuePerPersonChart({
  seriesSource,
  arms,
  mode,
}: {
  seriesSource: {
    views: SeriesEventView[];
    purchases: SeriesEventPurchase[];
  };
  arms: { armKey: string; armLabel: string; isControl?: boolean }[];
  mode: "live" | "dummy";
}) {
  const [granularity, setGranularity] = useState<SeriesGranularity>("day");
  const armKeys = arms.map((a) => a.armKey);
  const armLabels = Object.fromEntries(
    arms.map((a) => [
      a.armKey,
      a.isControl ? `${a.armLabel} · control` : a.armLabel,
    ])
  );

  const series = useMemo(() => {
    const keys = arms.map((a) => a.armKey);
    const nowMs = resolveSeriesWindowEndMs(
      seriesSource.views,
      seriesSource.purchases,
      mode
    );
    return buildRevenuePerCheckoutSeries(
      keys,
      seriesSource.views,
      seriesSource.purchases,
      { granularity, nowMs }
    );
  }, [arms, seriesSource, granularity, mode]);

  const data: ChartRow[] = series.map((p) => {
    const row: ChartRow = { dayLabel: p.dayLabel };
    for (const key of armKeys) {
      row[key] = p.byArm[key] ?? null;
    }
    return row;
  });
  const gated = data.length < MIN_POINTS_FOR_CHART;

  return (
    <div className="rounded-[14px] border border-border bg-surface p-6 sm:p-7">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <ul
          className="flex flex-wrap gap-x-6 gap-y-2 text-[15px] font-semibold text-ink"
          aria-label="Chart legend"
        >
          {arms.map((arm, i) => (
            <li key={arm.armKey} className="flex items-center gap-2">
              <span
                className="inline-block h-2.5 w-2.5 flex-shrink-0 rounded-full"
                style={{ backgroundColor: armColor(i) }}
                aria-hidden="true"
              />
              {arm.isControl ? `${arm.armLabel} · control` : arm.armLabel}
            </li>
          ))}
        </ul>
        <div
          role="radiogroup"
          aria-label="Chart time increment"
          className="inline-flex self-start rounded-full border border-border bg-page p-0.5 sm:self-auto"
        >
          {GRANULARITY_OPTIONS.map((opt) => {
            const isActive = granularity === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={isActive}
                onClick={() => setGranularity(opt.value)}
                className={`min-h-8 cursor-pointer rounded-full px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  isActive
                    ? "bg-ink/10 text-ink"
                    : "text-muted hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
      {gated ? (
        <div
          className="flex items-center justify-center rounded-lg border border-dashed border-border"
          style={{ height: CHART_HEIGHT }}
        >
          <p className="max-w-[220px] text-center text-sm text-muted">
            Unlocks as data accumulates
          </p>
        </div>
      ) : (
        <div style={{ height: CHART_HEIGHT }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={data}
              margin={{ top: 8, right: 8, bottom: 0, left: 8 }}
            >
              <CartesianGrid
                stroke="rgba(17,24,39,0.08)"
                vertical={false}
              />
              <XAxis
                dataKey="dayLabel"
                stroke={CHART_NEUTRAL.axis}
                tick={{ fill: "#6b7280", fontSize: TICK_SIZE }}
                tickLine={false}
                interval="preserveStartEnd"
                minTickGap={
                  granularity === "hour"
                    ? 28
                    : granularity === "six_hours"
                      ? 22
                      : 18
                }
              />
              <YAxis
                stroke={CHART_NEUTRAL.axis}
                tick={{ fill: "#6b7280", fontSize: TICK_SIZE }}
                tickLine={false}
                axisLine={false}
                width={56}
                domain={[0, "auto"]}
                tickFormatter={(value: number) => formatMoney2(value)}
              />
              <Tooltip
                content={(props) => (
                  <ChartTooltip
                    {...props}
                    armKeys={armKeys}
                    armLabels={armLabels}
                  />
                )}
                cursor={{ stroke: CHART_NEUTRAL.axis }}
              />
              {armKeys.map((key, index) => (
                <Line
                  key={key}
                  type="monotone"
                  dataKey={key}
                  name={key}
                  stroke={armColor(index)}
                  strokeWidth={3}
                  connectNulls={false}
                  dot={{
                    r: 2.5,
                    fill: ARM_COLORS[index % ARM_COLORS.length],
                    strokeWidth: 0,
                  }}
                  activeDot={{ r: 5 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
