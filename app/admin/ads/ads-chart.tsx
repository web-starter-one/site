"use client";

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from "recharts";
import { AD_SPEND_UNLOCK_LABEL, CHART_INFO } from "@/lib/admin/ads-shared";
import InfoTooltip from "../info-tooltip";

const MONEY_IN = "var(--money-in)";
const MONEY_OUT = "var(--money-out)";
const GRID_LINE = "rgba(17,24,39,0.08)";
const AXIS_LINE = "rgba(17,24,39,0.2)";
const AXIS_TEXT = "#6b7280";
const TOOLTIP_BG = "#ffffff";
const TOOLTIP_BORDER = "#c3c9d4";
const TOOLTIP_TEXT = "#111827";
const CHART_HEIGHT = 235;

function formatAxisMoney(minorUnits: number) {
  const amount = minorUnits / 100;
  if (amount === 0) return "$0.00";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatFullMoney(minorUnits: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(minorUnits / 100);
}

type Point = {
  dateLabel: string;
  spendMinorUnits: number;
  revenueMinorUnits: number;
};

function ChartTooltip({ active, payload }: TooltipContentProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload as Point | undefined;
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
      <p className="font-medium">{point.dateLabel}</p>
      <p className="mt-1 tabular-nums text-money-in">
        Revenue {formatFullMoney(point.revenueMinorUnits)}
      </p>
      <p className="mt-0.5 tabular-nums text-money-out">
        Ad spend {formatFullMoney(point.spendMinorUnits)}
      </p>
    </div>
  );
}

export default function AdsChart({
  series,
  adSpendAvailable,
}: {
  series: Point[];
  adSpendAvailable: boolean;
}) {
  return (
    <div className="rounded-[14px] border border-border bg-surface px-6 py-5">
      <div className="mb-3.5 flex flex-wrap items-center gap-2 text-[15.5px] font-semibold text-ink">
        <span>Spend vs revenue</span>
        <InfoTooltip text={CHART_INFO} />
        <span className="ml-auto flex gap-4 text-[13px] font-semibold text-muted">
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-[3px] w-[18px] rounded-sm bg-money-in" aria-hidden />
            Revenue
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-[3px] w-[18px] rounded-sm bg-money-out" aria-hidden />
            Ad spend
          </span>
        </span>
      </div>

      {!adSpendAvailable ? (
        <div
          className="flex items-center justify-center rounded-lg border border-dashed border-border"
          style={{ height: CHART_HEIGHT }}
        >
          <p className="text-sm text-muted">{AD_SPEND_UNLOCK_LABEL}</p>
        </div>
      ) : series.length === 0 ? (
        <div
          className="flex items-center justify-center rounded-lg border border-dashed border-border"
          style={{ height: CHART_HEIGHT }}
        >
          <p className="text-sm text-muted">No spend in this selection yet.</p>
        </div>
      ) : (
        <div style={{ width: "100%", height: CHART_HEIGHT }}>
          <ResponsiveContainer>
            <LineChart data={series} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
              <CartesianGrid stroke={GRID_LINE} vertical={false} />
              <XAxis
                dataKey="dateLabel"
                tick={{ fill: AXIS_TEXT, fontSize: 13 }}
                axisLine={{ stroke: AXIS_LINE }}
                tickLine={false}
                interval="preserveStartEnd"
                minTickGap={40}
              />
              <YAxis
                tickFormatter={formatAxisMoney}
                tick={{ fill: AXIS_TEXT, fontSize: 13 }}
                axisLine={{ stroke: AXIS_LINE }}
                tickLine={false}
                width={56}
              />
              <Tooltip content={ChartTooltip} />
              <Legend content={() => null} />
              <Line
                type="monotone"
                dataKey="spendMinorUnits"
                name="Ad spend"
                stroke={MONEY_OUT}
                strokeWidth={3}
                dot={false}
                activeDot={{ r: 4, fill: MONEY_OUT }}
              />
              <Line
                type="monotone"
                dataKey="revenueMinorUnits"
                name="Revenue"
                stroke={MONEY_IN}
                strokeWidth={3}
                dot={false}
                activeDot={{ r: 4, fill: MONEY_IN }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
