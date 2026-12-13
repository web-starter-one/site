import type { SupabaseClient } from "@supabase/supabase-js";
import { addCalendarDays, zonedDateStamp } from "@/lib/admin/period";
import { createAdminClient } from "@/lib/supabase/admin";

const GRAPH_VERSION = "v26.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

/** Insights fields confirmed on Ad Account Insights (level=ad). */
const INSIGHTS_FIELDS = [
  "date_start",
  "spend",
  "impressions",
  "clicks",
  "campaign_id",
  "campaign_name",
  "adset_id",
  "adset_name",
  "ad_id",
  "ad_name",
].join(",");

export type AdSpendAccountResult = {
  accountId: string;
  ok: boolean;
  rowsUpserted: number;
  error?: string;
};

export type AdSpendPullResult = {
  ok: boolean;
  configured: boolean;
  windowDays: number | null;
  accounts: AdSpendAccountResult[];
  message?: string;
};

type InsightsRow = {
  date_start?: string;
  spend?: string | number;
  impressions?: string | number;
  clicks?: string | number;
  campaign_id?: string;
  campaign_name?: string;
  adset_id?: string;
  adset_name?: string;
  ad_id?: string;
  ad_name?: string;
};

type GraphListResponse<T> = {
  data?: T[];
  paging?: { next?: string; cursors?: { after?: string } };
  error?: { message?: string; type?: string; code?: number };
};

/**
 * Insights `time_range` is calendar days in the ad account's timezone,
 * not UTC. The since/until stamps here are reporting-zone dates
 * (`ADMIN_TIME_ZONE`) so the pull window lines up with admin "today" /
 * last-N-days. A UTC window would ask Meta for a day that has not
 * started yet in that zone and skip the oldest day of the 7/90-day
 * pull. Graph fields and endpoints are unchanged.
 */
function insightsCalendarWindow(windowDays: number): { since: string; until: string } {
  const until = zonedDateStamp();
  return { since: addCalendarDays(until, -(windowDays - 1)), until };
}

function toActId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return trimmed.startsWith("act_") ? trimmed : `act_${trimmed}`;
}

function parseAccountIds(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  return [
    ...new Set(
      raw
        .split(",")
        .map((part) => toActId(part))
        .filter(Boolean)
    ),
  ];
}

function parseNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function parseIntCount(value: unknown): number {
  return Math.max(0, Math.round(parseNumber(value)));
}

async function fetchGraphJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { method: "GET", cache: "no-store" });
  const body = (await res.json().catch(() => null)) as T & {
    error?: { message?: string };
  };
  if (!res.ok) {
    const message =
      body && typeof body === "object" && body.error?.message
        ? body.error.message
        : `HTTP ${res.status}`;
    throw new Error(message);
  }
  if (body && typeof body === "object" && "error" in body && body.error) {
    throw new Error(body.error.message ?? "Meta API error");
  }
  return body;
}

/** Follow paging.next until exhausted (Insights + Ads list). */
async function fetchAllPages<T>(firstUrl: string): Promise<T[]> {
  const rows: T[] = [];
  let url: string | null = firstUrl;
  while (url) {
    const page: GraphListResponse<T> = await fetchGraphJson(url);
    if (page.data?.length) rows.push(...page.data);
    url = page.paging?.next ?? null;
  }
  return rows;
}

async function fetchAdEffectiveStatuses(
  accountId: string,
  accessToken: string
): Promise<Map<string, string>> {
  const params = new URLSearchParams({
    fields: "id,effective_status",
    limit: "500",
    access_token: accessToken,
  });
  const firstUrl = `${GRAPH_BASE}/${encodeURIComponent(accountId)}/ads?${params}`;
  const ads = await fetchAllPages<{ id?: string; effective_status?: string }>(firstUrl);
  const map = new Map<string, string>();
  for (const ad of ads) {
    if (ad.id && ad.effective_status) map.set(ad.id, ad.effective_status);
  }
  return map;
}

async function fetchAdAccountCampaigns(
  accountId: string,
  accessToken: string
): Promise<{ id?: string; name?: string }[]> {
  const params = new URLSearchParams({
    fields: "id,name",
    limit: "500",
    access_token: accessToken,
  });
  const firstUrl = `${GRAPH_BASE}/${encodeURIComponent(accountId)}/campaigns?${params}`;
  return fetchAllPages<{ id?: string; name?: string }>(firstUrl);
}

async function upsertAdCampaigns(
  admin: SupabaseClient,
  accountId: string,
  campaigns: { id?: string; name?: string }[]
): Promise<void> {
  const rows = campaigns
    .filter((c) => c.id)
    .map((c) => ({
      campaign_id: String(c.id),
      ad_account_id: accountId,
      campaign_name: c.name ?? null,
      updated_at: new Date().toISOString(),
    }));
  if (rows.length === 0) return;

  const CHUNK = 200;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const { error } = await admin.from("ad_campaigns").upsert(chunk, {
      onConflict: "campaign_id",
    });
    if (error) {
      console.warn("ad_campaigns upsert skipped or failed:", error.message);
      break;
    }
  }
}

async function fetchDailyAdInsights(
  accountId: string,
  accessToken: string,
  since: string,
  until: string
): Promise<InsightsRow[]> {
  const params = new URLSearchParams({
    level: "ad",
    time_increment: "1",
    time_range: JSON.stringify({ since, until }),
    fields: INSIGHTS_FIELDS,
    limit: "500",
    access_token: accessToken,
  });
  const firstUrl = `${GRAPH_BASE}/${encodeURIComponent(accountId)}/insights?${params}`;
  return fetchAllPages<InsightsRow>(firstUrl);
}

async function isAdSpendEmpty(admin: SupabaseClient): Promise<boolean> {
  const { count, error } = await admin
    .from("ad_spend")
    .select("id", { count: "exact", head: true });
  if (error) {
    console.error("ad spend pull: failed to count ad_spend rows:", error.message);
    // Safer default: short window rather than a surprise 90-day pull.
    return false;
  }
  return (count ?? 0) === 0;
}

async function upsertAdAccount(
  admin: SupabaseClient,
  accountId: string
): Promise<void> {
  const { error } = await admin.from("ad_accounts").upsert(
    { account_id: accountId },
    { onConflict: "account_id", ignoreDuplicates: true }
  );
  if (error) {
    throw new Error(`ad_accounts upsert failed: ${error.message}`);
  }
}

async function fetchAdAccountTimezoneAndCurrency(
  accountId: string,
  accessToken: string
): Promise<{ timezone_name: string | null; currency: string | null }> {
  const params = new URLSearchParams({
    fields: "timezone_name,currency",
    access_token: accessToken,
  });
  const body = await fetchGraphJson<{
    timezone_name?: string;
    currency?: string;
  }>(`${GRAPH_BASE}/${encodeURIComponent(accountId)}?${params}`);
  return {
    timezone_name: body.timezone_name?.trim() || null,
    currency: body.currency?.trim() || null,
  };
}

/** Writes timezone_name and currency only — never display_name. */
async function updateAdAccountTimezoneAndCurrency(
  admin: SupabaseClient,
  accountId: string,
  timezone_name: string | null,
  currency: string | null
): Promise<void> {
  const { error } = await admin
    .from("ad_accounts")
    .update({ timezone_name, currency })
    .eq("account_id", accountId);
  if (error) {
    throw new Error(`ad_accounts timezone/currency update failed: ${error.message}`);
  }
}

async function upsertSpendRows(
  admin: SupabaseClient,
  accountId: string,
  insights: InsightsRow[],
  statusByAdId: Map<string, string>
): Promise<number> {
  const rows = insights
    .filter((row) => row.ad_id && row.date_start && row.campaign_id && row.adset_id)
    .map((row) => ({
      date: row.date_start as string,
      ad_account_id: accountId,
      campaign_id: String(row.campaign_id),
      campaign_name: row.campaign_name ?? null,
      adset_id: String(row.adset_id),
      adset_name: row.adset_name ?? null,
      ad_id: String(row.ad_id),
      ad_name: row.ad_name ?? null,
      spend: parseNumber(row.spend),
      impressions: parseIntCount(row.impressions),
      clicks: parseIntCount(row.clicks),
      effective_status: statusByAdId.get(String(row.ad_id)) ?? null,
      updated_at: new Date().toISOString(),
    }));

  if (rows.length === 0) return 0;

  // Chunk to stay under PostgREST payload limits.
  const CHUNK = 200;
  let upserted = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const { error } = await admin.from("ad_spend").upsert(chunk, {
      onConflict: "date,ad_id",
    });
    if (error) {
      throw new Error(`ad_spend upsert failed: ${error.message}`);
    }
    upserted += chunk.length;
  }
  return upserted;
}

async function pullOneAccount(
  admin: SupabaseClient,
  accountId: string,
  accessToken: string,
  since: string,
  until: string
): Promise<AdSpendAccountResult> {
  try {
    await upsertAdAccount(admin, accountId);

    try {
      const tz = await fetchAdAccountTimezoneAndCurrency(accountId, accessToken);
      await updateAdAccountTimezoneAndCurrency(
        admin,
        accountId,
        tz.timezone_name,
        tz.currency
      );
    } catch (err) {
      console.error(
        `ad spend pull: timezone/currency fetch failed for ${accountId}:`,
        err
      );
    }

    try {
      const campaigns = await fetchAdAccountCampaigns(accountId, accessToken);
      await upsertAdCampaigns(admin, accountId, campaigns);
    } catch (err) {
      console.error(
        `ad spend pull: campaigns fetch failed for ${accountId}:`,
        err
      );
    }

    let statusByAdId = new Map<string, string>();
    try {
      statusByAdId = await fetchAdEffectiveStatuses(accountId, accessToken);
    } catch (err) {
      console.error(
        `ad spend pull: effective_status fetch failed for ${accountId}:`,
        err
      );
    }

    const insights = await fetchDailyAdInsights(
      accountId,
      accessToken,
      since,
      until
    );
    const rowsUpserted = await upsertSpendRows(
      admin,
      accountId,
      insights,
      statusByAdId
    );

    return { accountId, ok: true, rowsUpserted };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`ad spend pull: account ${accountId} failed:`, message);
    return { accountId, ok: false, rowsUpserted: 0, error: message };
  }
}

/**
 * Hourly Meta Marketing API Insights pull → public.ad_spend.
 * Read-only against Meta. No-ops cleanly when env vars are absent.
 */
export async function pullMetaAdSpend(): Promise<AdSpendPullResult> {
  const accessToken = process.env.META_ADS_SYSTEM_TOKEN?.trim();
  const accountIds = parseAccountIds(process.env.META_AD_ACCOUNT_IDS);

  if (!accessToken || accountIds.length === 0) {
    console.info("ad spend pull not configured");
    return {
      ok: true,
      configured: false,
      windowDays: null,
      accounts: [],
      message: "ad spend pull not configured",
    };
  }

  const admin = createAdminClient();
  const empty = await isAdSpendEmpty(admin);
  const windowDays = empty ? 90 : 7;
  const { since, until } = insightsCalendarWindow(windowDays);

  const accounts: AdSpendAccountResult[] = [];
  for (const accountId of accountIds) {
    accounts.push(
      await pullOneAccount(admin, accountId, accessToken, since, until)
    );
  }

  return {
    ok: accounts.every((a) => a.ok),
    configured: true,
    windowDays,
    accounts,
  };
}
