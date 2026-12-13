"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ADMIN_TIME_ZONE_LABEL,
  PERIOD_OPTIONS,
  formatCustomRangeLabel,
  zonedDateStamp,
  type PeriodSelection,
} from "@/lib/admin/period";
import InfoTooltip from "./info-tooltip";

const CUSTOM_PICK = "custom-pick";

export default function PeriodControl({
  period,
  extraOptions = [],
}: {
  period: PeriodSelection | { key: string; from: string | null; to: string | null };
  extraOptions?: { value: string; label: string }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const pickerId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState(period.from ?? zonedDateStamp());
  const [draftTo, setDraftTo] = useState(period.to ?? zonedDateStamp());

  useEffect(() => {
    if (!open) return;
    setDraftFrom(period.from ?? zonedDateStamp());
    setDraftTo(period.to ?? zonedDateStamp());
  }, [open, period.from, period.to]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function writeParams(next: { period: string; from?: string | null; to?: string | null }) {
    const params = new URLSearchParams(searchParams.toString());
    if (next.period === "30d") {
      params.delete("period");
    } else {
      params.set("period", next.period);
    }
    if (next.period === "custom" && next.from && next.to) {
      params.set("from", next.from);
      params.set("to", next.to);
    } else {
      params.delete("from");
      params.delete("to");
    }
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  function applyNamed(value: string) {
    setOpen(false);
    writeParams({ period: value });
  }

  function applyCustom() {
    if (!draftFrom || !draftTo) return;
    const from = draftFrom <= draftTo ? draftFrom : draftTo;
    const to = draftFrom <= draftTo ? draftTo : draftFrom;
    setOpen(false);
    writeParams({ period: "custom", from, to });
  }

  const isCustom = period.key === "custom" && period.from && period.to;
  const selectValue = open ? CUSTOM_PICK : period.key;
  const selectClassName =
    "h-[38px] w-[132px] max-w-[132px] shrink-0 overflow-hidden text-ellipsis whitespace-nowrap rounded-[10px] border border-border bg-surface px-[11px] py-2 text-sm text-ink focus:outline focus:outline-2 focus:outline-accent";
  const dateClassName =
    "h-[38px] rounded-[10px] border border-border bg-surface px-[11px] py-2 text-sm text-ink focus:outline focus:outline-2 focus:outline-accent";

  return (
    <div ref={rootRef} className="relative flex flex-col gap-1 text-[13px] text-muted">
      <span className="inline-flex items-center gap-1">
        Period
        <InfoTooltip text={`Days are ${ADMIN_TIME_ZONE_LABEL}.`} />
      </span>
      <select
        aria-controls={open ? pickerId : undefined}
        value={selectValue}
        onChange={(event) => {
          const value = event.target.value;
          if (value === CUSTOM_PICK || value === "custom") {
            setOpen(true);
            return;
          }
          applyNamed(value);
        }}
        className={selectClassName}
        title={
          isCustom
            ? formatCustomRangeLabel(period.from!, period.to!)
            : extraOptions.find((o) => o.value === period.key)?.label
        }
      >
        {extraOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
        {PERIOD_OPTIONS.filter((option) => option.value !== "custom").map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
        {isCustom ? (
          <option value="custom">{formatCustomRangeLabel(period.from!, period.to!)}</option>
        ) : null}
        <option value={CUSTOM_PICK}>Custom range…</option>
      </select>

      {open ? (
        <div
          id={pickerId}
          role="dialog"
          aria-label="Custom date range"
          className="absolute left-0 top-[calc(100%+8px)] z-20 flex w-[min(20rem,calc(100vw-2rem))] flex-col gap-3 rounded-[12px] border border-border bg-surface p-4"
        >
          <label className="flex flex-col gap-1 text-[13px] text-muted">
            Start
            <input
              type="date"
              value={draftFrom}
              max={draftTo}
              onChange={(event) => setDraftFrom(event.target.value)}
              className={dateClassName}
            />
          </label>
          <label className="flex flex-col gap-1 text-[13px] text-muted">
            End
            <input
              type="date"
              value={draftTo}
              min={draftFrom}
              onChange={(event) => setDraftTo(event.target.value)}
              className={dateClassName}
            />
          </label>
          <button
            type="button"
            onClick={applyCustom}
            className="inline-flex min-h-[38px] cursor-pointer items-center justify-center rounded-[10px] bg-accent px-3 py-2 text-[13.5px] font-semibold text-accent-ink hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Apply
          </button>
        </div>
      ) : null}
    </div>
  );
}
