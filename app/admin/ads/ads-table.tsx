"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ADS_COLUMN_DEFS,
  ADS_CONDITION_METRICS,
  AD_SPEND_UNLOCK_LABEL,
  COLUMNS_PANEL_INTRO,
  DEFAULT_VISIBLE_COLS,
  matchesCondition,
  rowMetricValue,
  TABLE_INFO,
  type AdsColumnDef,
  type AdsColumnKey,
  type AdsConditionFilter,
  type AdsConditionOp,
  type AdsDashboardData,
  type AdsLevel,
  type AdsPeriodComparison,
  type AdsRow,
} from "@/lib/admin/ads-shared";
import InfoTooltip from "../info-tooltip";

function formatMoney(minorUnits: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(minorUnits / 100);
}

function formatCompactMoney(minorUnits: number) {
  const amount = minorUnits / 100;
  if (Math.abs(amount) < 1000) return formatMoney(minorUnits);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(amount);
}

function formatSignedCompactMoney(minorUnits: number) {
  const formatted = formatCompactMoney(Math.abs(minorUnits));
  if (minorUnits > 0) return `+${formatted}`;
  if (minorUnits < 0) return `−${formatted}`;
  return formatted;
}

function formatRoas(value: number | null) {
  if (value === null) return "—";
  return `${value.toFixed(2)}×`;
}

function formatCount(value: number) {
  return value.toLocaleString("en-US");
}

function formatRate(value: number | null) {
  if (value === null) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

function formatRatio(value: number | null) {
  if (value === null) return "—";
  return value.toFixed(2);
}

function MiniChip({ comparison }: { comparison: AdsPeriodComparison }) {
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
    <span
      className={`mt-1 inline-block rounded-md px-1.5 py-px text-[11.5px] font-extrabold tabular-nums ${chipClass}`}
    >
      <span aria-hidden="true">{symbol}</span> {amount}%
    </span>
  );
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const w = 64;
  const h = 20;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * (w - 4) + 2;
      const y = h - 2 - ((v - min) / span) * (h - 4);
      return `${x},${y}`;
    })
    .join(" ");
  const rising = values[values.length - 1]! >= values[0]!;
  const stroke = rising ? "#15803d" : "#b91c1c";

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="ml-auto block h-5 w-16" aria-hidden>
      <polyline points={points} fill="none" stroke={stroke} strokeWidth="2" />
    </svg>
  );
}

function levelLabel(level: AdsLevel): string {
  if (level === "campaigns") return "Campaign";
  if (level === "adsets") return "Ad set";
  return "Ad";
}

function levelPlural(level: AdsLevel): string {
  if (level === "campaigns") return "campaigns";
  if (level === "adsets") return "ad sets";
  return "ads";
}

function nameHeader(level: AdsLevel): string {
  return levelLabel(level);
}

const MONEY_KEYS = new Set([
  "spend",
  "cac",
  "revenue",
  "profit",
  "cpm",
  "cpc",
  "costPerVisitor",
  "costPerRegistrant",
  "aov",
  "revenuePerVisitor",
  "revPerCustomer30d",
  "revPerCustomer60d",
  "revPerCustomer90d",
  "lifetimeValue",
]);

const SPEND_DEPENDENT = new Set<AdsColumnKey>([
  "spend",
  "cac",
  "profit",
  "roas",
  "cpm",
  "cpc",
  "costPerVisitor",
  "costPerRegistrant",
  "profitTrend",
  "ltvCac",
]);

function weightClass(weight: AdsColumnDef["weight"]): string {
  if (weight === 800) return "font-extrabold";
  if (weight === 700) return "font-bold";
  if (weight === 600) return "font-semibold";
  return "font-normal";
}

function colorClass(def: AdsColumnDef, profitAmount?: number): string {
  switch (def.colorRole) {
    case "money-out":
      return "text-money-out";
    case "money-in":
      return "text-money-in";
    case "profit":
      return (profitAmount ?? 0) >= 0 ? "text-money-in" : "text-money-out";
    case "count":
    case "rate":
    case "ink-strong":
    case "name":
      return "text-count-neutral";
    case "delivery":
    case "sparkline":
      return "text-ink";
    default: {
      const _exhaustive: never = def.colorRole;
      return _exhaustive;
    }
  }
}

function cellValueForFormat(row: AdsRow, def: AdsColumnDef): number | null | string {
  switch (def.numberFormat) {
    case "text":
      return row.name;
    case "delivery":
      return row.delivery;
    case "count":
      if (def.key === "impressions") return row.impressions ?? null;
      if (def.key === "metaClicks") return row.metaClicks;
      if (def.key === "clickedBuy") return row.clickedBuy ?? null;
      if (def.key === "registered") return row.registered ?? null;
      if (def.key === "newCustomers") return row.newCustomers;
      return null;
    case "visitorsWithMeta":
      return row.visitors;
    case "money":
    case "moneyCompact":
    case "moneySignedCompact": {
      const v = rowMetricValue(row, def.key);
      return v;
    }
    case "rate": {
      if (def.key === "ctr") return row.ctr ?? null;
      if (def.key === "arrivalRate") return row.arrivalRate ?? null;
      if (def.key === "clickedBuyRate") return row.clickedBuyRate ?? null;
      if (def.key === "registeredRate") return row.registeredRate ?? null;
      if (def.key === "purchaseRate") return row.purchaseRate ?? null;
      return null;
    }
    case "decimal1":
      return row.frequency ?? null;
    case "roas":
      return row.roas;
    case "ratio":
      return row.ltvCac ?? null;
    case "sparkline":
      return null;
    default: {
      const _exhaustive: never = def.numberFormat;
      return _exhaustive;
    }
  }
}

/** Format registry renderer — every column must go through its AdsColumnDef. */
function cellDisplay(row: AdsRow, def: AdsColumnDef, adSpendAvailable: boolean): ReactNode {
  if (!adSpendAvailable && SPEND_DEPENDENT.has(def.key)) {
    return <span className="whitespace-nowrap text-muted">{AD_SPEND_UNLOCK_LABEL}</span>;
  }

  const weight = weightClass(def.weight);
  const base = `tabular-nums whitespace-nowrap ${weight}`;

  if (def.numberFormat === "text") {
    return (
      <span
        title={row.name}
        className={`line-clamp-2 min-w-[8rem] max-w-[14rem] overflow-hidden text-[15.5px] min-[1320px]:min-w-[10rem] ${weight} text-count-neutral`}
      >
        {row.name}
      </span>
    );
  }

  if (def.numberFormat === "delivery") {
    if (row.delivery === "ACTIVE") {
      return <span className={`whitespace-nowrap ${weight} text-ink`}>● Active</span>;
    }
    if (row.delivery === "PAUSED") {
      return <span className={`whitespace-nowrap ${weight} text-muted`}>○ Paused</span>;
    }
    return <span className="whitespace-nowrap text-muted">—</span>;
  }

  if (def.numberFormat === "sparkline") {
    return <Sparkline values={row.profitTrend7d} />;
  }

  if (def.numberFormat === "visitorsWithMeta") {
    return (
      <span className={`${base} text-[15.5px] text-count-neutral`}>
        <span className="block">{formatCount(row.visitors)}</span>
        <span className="mt-0.5 ml-auto block max-w-[5.5rem] whitespace-normal text-[12.5px] font-medium leading-tight text-muted min-[1320px]:max-w-none min-[1320px]:whitespace-nowrap">
          Meta reports {formatCount(row.metaClicks)} clicks
        </span>
      </span>
    );
  }

  const raw = cellValueForFormat(row, def);
  let text: string;
  if (raw === null || raw === undefined) {
    text = "—";
  } else if (def.numberFormat === "count" && typeof raw === "number") {
    text = formatCount(raw);
  } else if (def.numberFormat === "money" && typeof raw === "number") {
    text = formatMoney(raw);
  } else if (def.numberFormat === "moneyCompact" && typeof raw === "number") {
    text = formatCompactMoney(raw);
  } else if (def.numberFormat === "moneySignedCompact" && typeof raw === "number") {
    text = formatSignedCompactMoney(raw);
  } else if (def.numberFormat === "rate" && typeof raw === "number") {
    text = formatRate(raw);
  } else if (def.numberFormat === "decimal1" && typeof raw === "number") {
    text = raw.toFixed(1);
  } else if (def.numberFormat === "roas" && typeof raw === "number") {
    text = formatRoas(raw);
  } else if (def.numberFormat === "ratio" && typeof raw === "number") {
    text = formatRatio(raw);
  } else {
    text = "—";
  }

  const color = colorClass(
    def,
    def.colorRole === "profit" ? row.profitMinorUnits : undefined
  );
  const size =
    def.weight >= 800 || def.colorRole === "profit" || def.colorRole === "ink-strong"
      ? "text-lg"
      : "text-[15.5px]";

  if (def.key === "profit") {
    return (
      <span className="inline-flex flex-col items-end">
        <span className={`${base} ${size} ${color}`}>{text}</span>
        {row.profitComparison && <MiniChip comparison={row.profitComparison} />}
      </span>
    );
  }

  return <span className={`${base} ${size} ${color}`}>{text}</span>;
}

function csvValue(row: AdsRow, key: AdsColumnKey): string {
  const v = rowMetricValue(row, key);
  if (key === "name") return row.name;
  if (key === "delivery") return row.delivery ?? "";
  if (key === "profitTrend") return row.profitTrend7d.join("|");
  if (v === null) return "";
  return String(v);
}

export default function AdsTable({
  data,
  visibleCols,
  sort,
  dir,
  search,
  conditions,
  page,
  pageSize,
}: {
  data: AdsDashboardData;
  visibleCols: AdsColumnKey[];
  sort: string;
  dir: "asc" | "desc";
  search: string;
  conditions: AdsConditionFilter[];
  page: number;
  pageSize: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [colsOpen, setColsOpen] = useState(false);
  const [addFilterOpen, setAddFilterOpen] = useState(false);
  const [draftMetric, setDraftMetric] = useState<string>("profit");
  const [draftOp, setDraftOp] = useState<AdsConditionOp>("lt");
  const [draftValue, setDraftValue] = useState("0");
  const colsPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!colsOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setColsOpen(false);
    }
    function onPointer(event: MouseEvent) {
      const root = colsPopoverRef.current;
      if (root && !root.contains(event.target as Node)) setColsOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
    };
  }, [colsOpen]);

  const level = data.selection.level;
  const cols = useMemo(() => {
    const keys: AdsColumnKey[] = ["name", ...visibleCols.filter((k) => k !== "name")];
    return ADS_COLUMN_DEFS.filter((d) => keys.includes(d.key));
  }, [visibleCols]);

  function pushParams(mutate: (params: URLSearchParams) => void) {
    const params = new URLSearchParams(searchParams.toString());
    mutate(params);
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  function setLevel(next: AdsLevel) {
    pushParams((params) => {
      params.set("level", next);
      params.delete("page");
    });
  }

  function setSort(key: AdsColumnKey) {
    if (key === "profitTrend" || key === "name") {
      // name is sortable; profitTrend is not
    }
    const def = ADS_COLUMN_DEFS.find((c) => c.key === key);
    if (!def?.sortable) return;
    pushParams((params) => {
      if (sort === key) {
        params.set("dir", dir === "desc" ? "asc" : "desc");
      } else {
        params.set("sort", key);
        params.set("dir", "desc");
      }
      params.delete("page");
    });
  }

  function setSearch(value: string) {
    pushParams((params) => {
      if (!value) params.delete("q");
      else params.set("q", value);
      params.delete("page");
    });
  }

  function toggleCol(key: AdsColumnKey) {
    if (key === "name") return;
    pushParams((params) => {
      const set = new Set(visibleCols);
      if (set.has(key)) set.delete(key);
      else set.add(key);
      const next = ADS_COLUMN_DEFS.map((c) => c.key).filter(
        (k) => k !== "name" && set.has(k)
      );
      if (
        next.length === DEFAULT_VISIBLE_COLS.length &&
        DEFAULT_VISIBLE_COLS.every((k) => next.includes(k))
      ) {
        params.delete("cols");
      } else {
        params.set("cols", next.join(","));
      }
    });
  }

  function addCondition() {
    const value = Number(draftValue);
    if (!Number.isFinite(value)) return;
    // Money metrics in the draft are entered as dollars → store minor units
    // except roas/visitors/newCustomers.
    let stored = value;
    if (MONEY_KEYS.has(draftMetric) || draftMetric === "cac" || draftMetric === "spend" || draftMetric === "revenue" || draftMetric === "profit") {
      stored = Math.round(value * 100);
    }
    const next = [...conditions, { metric: draftMetric, op: draftOp, value: stored }];
    pushParams((params) => {
      params.set(
        "cf",
        next.map((c) => `${c.metric}:${c.op}:${c.value}`).join(",")
      );
      params.delete("page");
    });
    setAddFilterOpen(false);
  }

  function removeCondition(index: number) {
    pushParams((params) => {
      const next = conditions.filter((_, i) => i !== index);
      if (next.length === 0) params.delete("cf");
      else params.set("cf", next.map((c) => `${c.metric}:${c.op}:${c.value}`).join(","));
      params.delete("page");
    });
  }

  function drillRow(row: AdsRow) {
    if (level === "ads") {
      pushParams((params) => {
        if (row.adName) params.set("ad", row.adName);
        if (row.campaignName) params.set("campaign", row.campaignName);
        if (row.adsetName) params.set("adset", row.adsetName);
        if (row.accountId) params.set("adAccount", row.accountId);
        params.delete("view");
      });
      return;
    }
    pushParams((params) => {
      params.delete("view");
      if (row.accountId) params.set("adAccount", row.accountId);
      if (level === "campaigns") {
        params.set("campaign", row.campaignName || row.name);
        params.delete("adset");
        params.delete("ad");
        params.set("level", "adsets");
      } else if (level === "adsets") {
        if (row.campaignName) params.set("campaign", row.campaignName);
        params.set("adset", row.adsetName || row.name);
        params.delete("ad");
        params.set("level", "ads");
      }
      params.delete("page");
    });
  }

  function exportCsv() {
    const headers = cols.map((c) => c.label);
    const lines = [
      headers.join(","),
      ...filteredSorted.map((row) =>
        cols
          .map((c) => {
            const raw = csvValue(row, c.key);
            return `"${raw.replace(/"/g, '""')}"`;
          })
          .join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ads-${level}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const filteredSorted = useMemo(() => {
    let rows = [...data.rows];
    const q = search.trim().toLowerCase();
    if (q) rows = rows.filter((r) => r.name.toLowerCase().includes(q));
    for (const cond of conditions) {
      rows = rows.filter((r) => matchesCondition(r, cond));
    }
    const sortKey = sort as AdsColumnKey;
    rows.sort((a, b) => {
      if (sortKey === "name") {
        const cmp = a.name.localeCompare(b.name);
        return dir === "asc" ? cmp : -cmp;
      }
      const av = rowMetricValue(a, sortKey);
      const bv = rowMetricValue(b, sortKey);
      const an = av ?? (dir === "asc" ? Infinity : -Infinity);
      const bn = bv ?? (dir === "asc" ? Infinity : -Infinity);
      return dir === "asc" ? an - bn : bn - an;
    });
    return rows;
  }, [data.rows, search, conditions, sort, dir]);

  const totalCount = filteredSorted.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  const pageRows = filteredSorted.slice(start, start + pageSize);
  const rangeStart = totalCount === 0 ? 0 : start + 1;
  const rangeEnd = Math.min(start + pageSize, totalCount);

  const btnClass =
    "min-h-[38px] cursor-pointer whitespace-nowrap rounded-[10px] border border-border bg-surface px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

  type AdsColumnDefGroup = "meta" | "funnel" | "periodMoney" | "ltv";
  const groups: { id: AdsColumnDefGroup; title: string }[] = [
    { id: "meta", title: "From Meta's reporting" },
    { id: "funnel", title: "Traffic & funnel — first-party, counts and rates" },
    { id: "periodMoney", title: "Money — this period (follows the Period filter)" },
    {
      id: "ltv",
      title: "Money — per customer acquired (their own first N days; ignores the Period filter)",
    },
  ];

  function conditionLabel(c: AdsConditionFilter): string {
    const def = ADS_COLUMN_DEFS.find((d) => d.key === c.metric);
    const name = def?.label ?? c.metric;
    const opMap: Record<AdsConditionOp, string> = {
      gt: ">",
      lt: "<",
      gte: "≥",
      lte: "≤",
      eq: "=",
    };
    let display = String(c.value);
    if (
      c.metric === "spend" ||
      c.metric === "revenue" ||
      c.metric === "profit" ||
      c.metric === "cac"
    ) {
      display = formatMoney(c.value);
    }
    return `${name} ${opMap[c.op]} ${display}`;
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3.5">
        <div
          role="tablist"
          aria-label="Table level"
          className="inline-flex overflow-hidden rounded-full border border-border text-sm font-semibold"
        >
          {(
            [
              ["campaigns", "Campaigns"],
              ["adsets", "Ad sets"],
              ["ads", "Ads"],
            ] as const
          ).map(([value, label]) => {
            const active = level === value;
            return (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setLevel(value)}
                className={`min-h-9 cursor-pointer px-[18px] py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  active ? "bg-ink text-page" : "bg-transparent text-muted hover:text-ink"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`🔍 Search ${levelPlural(level)}…`}
            className="min-h-[38px] min-w-[220px] rounded-[10px] border border-border bg-surface px-3.5 py-2 text-sm text-ink placeholder:text-muted focus:outline focus:outline-2 focus:outline-accent"
          />
          <button type="button" className={btnClass} onClick={() => setAddFilterOpen((v) => !v)}>
            ＋ Add filter
          </button>
          <div className="relative" ref={colsPopoverRef}>
            <button
              type="button"
              className={btnClass}
              aria-expanded={colsOpen}
              aria-haspopup="dialog"
              onClick={() => setColsOpen((v) => !v)}
            >
              ⚙ Columns
            </button>
            {colsOpen && (
              <div
                role="dialog"
                aria-label="Columns"
                className="absolute right-0 top-full z-40 mt-2 w-[min(36rem,calc(100vw-2rem))] max-h-[min(70vh,32rem)] overflow-y-auto rounded-[14px] border border-border bg-surface px-5 py-[18px] tabular-nums"
              >
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div className="text-[15px] font-bold text-ink">
                    ⚙ Columns{" "}
                    <span className="text-[13.5px] font-medium text-muted">
                      {COLUMNS_PANEL_INTRO}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Close columns"
                    onClick={() => setColsOpen(false)}
                    className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border border-border text-base font-semibold text-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    ✕
                  </button>
                </div>
                {groups.map((group) => (
                  <div key={group.id}>
                    <div className="mb-2 mt-2.5 text-[13px] font-bold uppercase tracking-wide text-muted">
                      {group.title}
                    </div>
                    <div>
                      {ADS_COLUMN_DEFS.filter(
                        (c) => c.group === group.id && c.key !== "name"
                      ).map((col) => {
                        const on = visibleCols.includes(col.key);
                        return (
                          <button
                            key={col.key}
                            type="button"
                            onClick={() => toggleCol(col.key)}
                            className={`mb-2 mr-1.5 inline-block cursor-pointer rounded-lg border border-border px-[11px] py-1.5 text-[13.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                              on ? "font-semibold text-ink" : "text-muted hover:text-ink"
                            }`}
                          >
                            {on ? "✓ " : ""}
                            {col.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <button type="button" className={btnClass} onClick={exportCsv}>
            Export CSV
          </button>
          <InfoTooltip text={TABLE_INFO} />
        </div>
      </div>

      {conditions.length > 0 && (
        <div className="mb-3.5 flex flex-wrap gap-2">
          {conditions.map((c, i) => (
            <button
              key={`${c.metric}-${i}`}
              type="button"
              onClick={() => removeCondition(i)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border px-3.5 py-1.5 text-[13.5px] font-semibold text-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {conditionLabel(c)} <span aria-hidden>×</span>
            </button>
          ))}
        </div>
      )}

      {addFilterOpen && (
        <div className="mb-3.5 flex flex-wrap items-end gap-2 rounded-[14px] border border-border bg-surface p-4">
          <label className="flex flex-col gap-1 text-[13px] text-muted">
            Metric
            <select
              value={draftMetric}
              onChange={(e) => setDraftMetric(e.target.value)}
              className="min-h-[38px] rounded-[10px] border border-border bg-page px-3 text-sm text-ink"
            >
              {ADS_CONDITION_METRICS.map((m) => (
                <option key={m} value={m}>
                  {ADS_COLUMN_DEFS.find((d) => d.key === m)?.label ?? m}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[13px] text-muted">
            Operator
            <select
              value={draftOp}
              onChange={(e) => setDraftOp(e.target.value as AdsConditionOp)}
              className="min-h-[38px] rounded-[10px] border border-border bg-page px-3 text-sm text-ink"
            >
              <option value="gt">&gt;</option>
              <option value="lt">&lt;</option>
              <option value="gte">≥</option>
              <option value="lte">≤</option>
              <option value="eq">=</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[13px] text-muted">
            Value
            <input
              type="number"
              value={draftValue}
              onChange={(e) => setDraftValue(e.target.value)}
              className="min-h-[38px] w-28 rounded-[10px] border border-border bg-page px-3 text-sm text-ink"
            />
          </label>
          <button type="button" className={btnClass} onClick={addCondition}>
            Apply
          </button>
        </div>
      )}

      <div className="overflow-hidden rounded-[14px] border border-border bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse tabular-nums">
            <thead>
              <tr>
                {cols.map((col) => {
                  const isSorted = sort === col.key;
                  const align = col.align === "right" ? "text-right" : "text-left";
                  return (
                    <th
                      key={col.key}
                      className={`border-b border-border px-2 py-2.5 text-sm font-semibold min-[1320px]:whitespace-nowrap min-[1320px]:px-3.5 ${align} ${
                        isSorted ? "text-ink" : "text-muted"
                      } ${col.key === "name" ? "min-w-[8rem] min-[1320px]:min-w-[10rem]" : ""}`}
                    >
                      {col.sortable ? (
                        <button
                          type="button"
                          onClick={() => setSort(col.key)}
                          className="inline-flex cursor-pointer items-center gap-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          {col.key === "name"
                            ? nameHeader(level)
                            : col.key === "revenue"
                              ? "Revenue"
                              : col.key === "delivery"
                                ? "Delivery"
                                : col.label}
                          <span className="text-[11px] font-semibold text-muted">
                            {isSorted ? (dir === "desc" ? "▼" : "▲") : "↕"}
                          </span>
                        </button>
                      ) : (
                        <span>{col.label}</span>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={cols.length}
                    className="px-3.5 py-8 text-center text-base text-muted"
                  >
                    {!data.adSpendAvailable
                      ? AD_SPEND_UNLOCK_LABEL
                      : "No rows match this selection."}
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => drillRow(row)}
                    className="cursor-pointer transition-colors hover:bg-surface-2"
                  >
                    {cols.map((col) => (
                      <td
                        key={col.key}
                        className={`border-b border-border px-2 py-4 align-middle min-[1320px]:px-3.5 ${
                          col.align === "right" ? "text-right" : "text-left"
                        } ${col.key === "name" ? "" : "whitespace-nowrap"}`}
                      >
                        {cellDisplay(row, col, data.adSpendAvailable)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
              {pageRows.length > 0 && (
                <tr className="bg-surface">
                  {cols.map((col) => (
                    <td
                      key={col.key}
                      className={`border-t border-border px-2 py-4 align-middle min-[1320px]:px-3.5 ${
                        col.align === "right" ? "text-right" : "text-left"
                      } ${col.key === "name" ? "" : "whitespace-nowrap"}`}
                    >
                      {col.key === "profitTrend"
                        ? null
                        : col.key === "delivery"
                          ? null
                          : cellDisplay(
                              { ...data.totals, name: data.totals.name },
                              col,
                              data.adSpendAvailable
                            )}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between gap-3.5 border-t border-border px-[18px] py-3.5 text-[13.5px] text-muted">
          <span>
            {rangeStart}–{rangeEnd} of {totalCount} {levelPlural(level)}
          </span>
          <label className="inline-flex items-center gap-2">
            <select
              value={pageSize}
              onChange={(e) =>
                pushParams((params) => {
                  params.set("pageSize", e.target.value);
                  params.delete("page");
                })
              }
              className="min-h-9 cursor-pointer rounded-[10px] border border-border bg-surface px-2 text-sm text-ink"
            >
              {[25, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n} per page
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </div>
  );
}
