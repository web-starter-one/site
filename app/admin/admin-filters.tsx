"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { PeriodSelection } from "@/lib/admin/period";
import PeriodControl from "./period-control";
import InfoTooltip from "./info-tooltip";
import DashboardRefreshButton from "./dashboard-refresh-button";

const ALL_VALUE = "all";

const DIMENSION_KEYS = [
  "source",
  "adAccount",
  "campaign",
  "adset",
  "ad",
  "salesPage",
] as const;

export type FacetOptionItem =
  | string
  | { id: string; name: string }
  | { value: string; label: string };

function normalizeFacetOptions(
  options?: FacetOptionItem[]
): { value: string; label: string }[] {
  if (!options) return [];
  return options.map((opt) => {
    if (typeof opt === "string") return { value: opt, label: opt };
    const value = "id" in opt ? opt.id : opt.value;
    const label = ("name" in opt ? opt.name : opt.label) || value;
    return { value, label };
  });
}

export default function AdminFilters({
  period,
  source,
  adAccount,
  campaign,
  adset,
  ad,
  salesPage,
  sourceOptions,
  sourceFieldLabel = "Source",
  campaignOptions,
  adsetOptions,
  adOptions,
  salesPageOptions,
  showRefresh = false,
}: {
  period: PeriodSelection;
  source?: string | null;
  adAccount: string | null;
  campaign: string | null;
  adset: string | null;
  ad: string | null;
  salesPage: string | null;
  sourceOptions?: string[];
  sourceFieldLabel?: string;
  adAccountOptions: { accountId: string; displayName: string }[];
  campaignOptions: FacetOptionItem[];
  adsetOptions: FacetOptionItem[];
  adOptions: FacetOptionItem[];
  salesPageOptions: FacetOptionItem[];
  showRefresh?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function updateParam(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (!value || value === ALL_VALUE) {
      params.delete(key);
    } else {
      params.set(key, value);
    }
    if (key === "adAccount") {
      params.delete("campaign");
      params.delete("adset");
      params.delete("ad");
    } else if (key === "campaign") {
      params.delete("adset");
      params.delete("ad");
    } else if (key === "adset") {
      params.delete("ad");
    }
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  function clearDimensionFilters() {
    const params = new URLSearchParams(searchParams.toString());
    for (const key of DIMENSION_KEYS) {
      params.delete(key);
    }
    // Drop legacy UTM query keys if a shared link still carries them.
    params.delete("source");
    params.delete("medium");
    params.delete("term");
    params.delete("content");
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  const hasDimensionFilter = Boolean(
    source || adAccount || campaign || adset || ad || salesPage
  );

  // Fixed 132px so the widest filter row (/admin/ads: 7 selects + Clear + ⓘ)
  // stays one line inside max-w-[1240px]; long values clip, open lists stay full-width.
  const selectClassName =
    "h-[38px] w-[132px] max-w-[132px] shrink-0 overflow-hidden text-ellipsis whitespace-nowrap rounded-[10px] border border-border bg-surface px-[11px] py-2 text-sm text-ink focus:outline focus:outline-2 focus:outline-accent";

  function Field({
    label,
    paramKey,
    value,
    options,
    tooltip,
  }: {
    label: string;
    paramKey: string;
    value: string | null;
    options: { value: string; label: string }[];
    tooltip?: string;
  }) {
    return (
      <label className="flex flex-col gap-1 text-[13px] text-muted">
        <span className="inline-flex items-center gap-1">
          {label}
          {tooltip && <InfoTooltip text={tooltip} />}
        </span>
        <select
          value={value ?? ALL_VALUE}
          onChange={(event) => updateParam(paramKey, event.target.value)}
          className={selectClassName}
        >
          <option value={ALL_VALUE}>All</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <div className="flex flex-wrap items-end gap-3">
      {showRefresh && <DashboardRefreshButton />}
      <PeriodControl period={period} />

      {sourceOptions !== undefined && (
        <Field
          label={sourceFieldLabel}
          paramKey="source"
          value={source ?? null}
          options={sourceOptions.map((v) => ({ value: v, label: v }))}
        />
      )}
      <Field
        label="Campaign"
        paramKey="campaign"
        value={campaign}
        options={normalizeFacetOptions(campaignOptions)}
      />
      <Field
        label="Ad set"
        paramKey="adset"
        value={adset}
        options={normalizeFacetOptions(adsetOptions)}
      />
      <Field
        label="Ad"
        paramKey="ad"
        value={ad}
        options={normalizeFacetOptions(adOptions)}
      />
      <Field
        label="Sales page"
        paramKey="salesPage"
        value={salesPage}
        options={normalizeFacetOptions(salesPageOptions)}
        tooltip="Ad spend is split between versions in proportion to the ad's visitors who saw each version."
      />

      <div className="flex items-end gap-2.5 pb-px">
        <button
          type="button"
          onClick={clearDimensionFilters}
          disabled={!hasDimensionFilter}
          className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-border px-3 py-2 text-[13.5px] font-semibold text-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted"
        >
          ✕ Clear filters
        </button>
        <span className="mb-2 inline-flex">
          <InfoTooltip text="These dropdowns define what every section on this page shows — they all move together. Clear filters resets the dropdowns to All; Period stays." />
        </span>
      </div>
    </div>
  );
}
