/**
 * Sales Page Versions Configuration
 *
 * Configures all sales pages and their distinct versions/variants.
 * Stamp format: "<page key>:<version key>" (e.g. "main-product:v1").
 * Historical /milk-foaming-secret traffic is the same page, v1.
 */

export type SalesPageVersion = {
  key: string;
  label: string;
  previewCode: string;
  stamp: string;
};

export type SalesPage = {
  key: string;
  path: string;
  activeVersion: string;
  versions: Record<string, SalesPageVersion>;
};

export const ACTIVE_SALES_PAGE_KEY = "main-product";
// KIT-019 (J46): version 1, the light one, is the version visitors get.
export const ACTIVE_SALES_PAGE_VERSION_KEY = "v1";
export const DEFAULT_SALES_PAGE_VERSION_STAMP = `${ACTIVE_SALES_PAGE_KEY}:${ACTIVE_SALES_PAGE_VERSION_KEY}`;

/** Paths that count as a sales-page view (current home + pre-move legacy URL). */
export const SALES_PAGE_PATHS: readonly string[] = ["/"];

export const SALES_PAGES: Record<string, SalesPage> = {
  "main-product": {
    key: "main-product",
    path: "/",
    activeVersion: "v1",
    versions: {
      v1: {
        key: "v1",
        label: "Sales Page V1",
        previewCode: "m7x2q",
        stamp: "main-product:v1",
      },
      v2: {
        key: "v2",
        label: "Sales Page V2",
        previewCode: "k9p4w",
        stamp: "main-product:v2",
      },
    },
  },
};

export type ActiveSalesPageVersionHistoryEntry = {
  startDate: string; // ISO calendar date 'YYYY-MM-DD'
  pageKey: string;
  versionKey: string;
  stamp: string;
};

/**
 * Historical record of which sales page version was active on each date.
 * Used for ad spend attribution when an ad has spend on a day but no stamped visitors.
 */
export const ACTIVE_SALES_PAGE_VERSION_HISTORY: ActiveSalesPageVersionHistoryEntry[] = [
  {
    startDate: "2020-01-01",
    pageKey: "main-product",
    versionKey: "v1",
    stamp: "main-product:v1",
  },
];

export function getActiveSalesPageVersionForDate(date: string | Date): string {
  const d = typeof date === "string" ? date.slice(0, 10) : date.toISOString().slice(0, 10);
  let matched = ACTIVE_SALES_PAGE_VERSION_HISTORY[0].stamp;
  for (const entry of ACTIVE_SALES_PAGE_VERSION_HISTORY) {
    if (entry.startDate <= d) {
      matched = entry.stamp;
    }
  }
  return matched;
}

export function getSalesPage(pageKey: string = ACTIVE_SALES_PAGE_KEY): SalesPage | null {
  return SALES_PAGES[pageKey] ?? null;
}

export function getActiveSalesPageVersion(pageKey: string = ACTIVE_SALES_PAGE_KEY): SalesPageVersion {
  const page = getSalesPage(pageKey);
  if (!page) {
    return {
      key: "v1",
      label: "Sales Page V1",
      previewCode: "m7x2q",
      stamp: DEFAULT_SALES_PAGE_VERSION_STAMP,
    };
  }
  return page.versions[page.activeVersion] ?? page.versions.v1;
}

export function getSalesPageVersion(
  pageKey: string,
  versionKey: string
): SalesPageVersion | null {
  const page = getSalesPage(pageKey);
  if (!page) return null;
  return page.versions[versionKey] ?? null;
}

export function getSalesPageVersionByStamp(stamp: string | null | undefined): SalesPageVersion | null {
  if (!stamp) return null;
  const [pageKey, versionKey] = stamp.split(":");
  if (!pageKey || !versionKey) return null;
  return getSalesPageVersion(pageKey, versionKey);
}

export function getSalesPageVersionByPreviewCode(code: string | null | undefined): SalesPageVersion | null {
  if (!code) return null;
  const normalized = code.trim().toLowerCase();
  for (const page of Object.values(SALES_PAGES)) {
    for (const version of Object.values(page.versions)) {
      if (version.previewCode.toLowerCase() === normalized) {
        return version;
      }
    }
  }
  return null;
}

export function listAllSalesPageVersionOptions(): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = [];
  for (const page of Object.values(SALES_PAGES)) {
    for (const version of Object.values(page.versions)) {
      options.push({
        value: version.stamp,
        label: version.label,
      });
    }
  }
  return options;
}

export function formatSalesPageVersionLabel(stamp: string | null | undefined): string {
  if (!stamp) return "All";
  const version = getSalesPageVersionByStamp(stamp);
  return version?.label ?? stamp;
}
