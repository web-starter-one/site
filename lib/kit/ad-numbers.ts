import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * KIT-016 (J43): the door for ad numbers.
 *
 * The site owner's Claude reads spend per ad and day from Meta's own
 * connector and delivers the rows here. They go into the same tables the
 * timed pull writes (`ad_accounts`, `ad_campaigns`, `ad_spend`), so the
 * Advertising page and the dashboard read them as they are.
 *
 * A row uses the field names of Meta's Insights report:
 *   date_start (or date), campaign_id, campaign_name, adset_id,
 *   adset_name, ad_id, ad_name, spend, impressions, clicks,
 *   effective_status (optional).
 */

export const AD_NUMBERS_MAX_ROWS = 5000;

export type AdNumbersResult =
  | {
      ok: true;
      rows: number;
      days: number;
      from: string;
      to: string;
    }
  | { ok: false; error: string };

export type AdNumbersStatus = {
  /** Number of ad-and-day rows stored. */
  rows: number;
  /** The first and last day that have numbers, or null when there are none. */
  from: string | null;
  to: string | null;
  /** The ad accounts that have numbers stored (act_ and digits). */
  ad_accounts: string[];
};

export type AdNumbersRemoval =
  | { ok: true; ad_account_id: string; rows: number }
  | { ok: false; error: string };

type SpendRow = {
  date: string;
  ad_account_id: string;
  campaign_id: string;
  campaign_name: string | null;
  adset_id: string;
  adset_name: string | null;
  ad_id: string;
  ad_name: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  effective_status: string | null;
  updated_at: string;
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ID_PATTERN = /^\d{1,32}$/;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function idOf(value: unknown): string | null {
  const text =
    typeof value === "number" && Number.isFinite(value)
      ? String(value)
      : typeof value === "string"
        ? value.trim()
        : "";
  return ID_PATTERN.test(text) ? text : null;
}

function nameOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text ? text.slice(0, 500) : null;
}

function amountOf(value: unknown): number | null {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function countOf(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return 0;
  const n = amountOf(value);
  return n === null ? null : Math.round(n);
}

function validDate(value: unknown): string | null {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(time)) return null;
  // Not before 2015, and not more than two days ahead of now (time zones).
  if (time < Date.UTC(2015, 0, 1) || time > Date.now() + 2 * 86_400_000) return null;
  return value;
}

/** `act_123`, `123` or 123 → `act_123`. */
export function normalizeAdAccountId(value: unknown): string | null {
  const text =
    typeof value === "number" && Number.isFinite(value)
      ? String(value)
      : typeof value === "string"
        ? value.trim()
        : "";
  const digits = text.startsWith("act_") ? text.slice(4) : text;
  return ID_PATTERN.test(digits) ? `act_${digits}` : null;
}

function parseRows(
  accountId: string,
  input: unknown
): { rows: SpendRow[] } | { error: string } {
  if (!Array.isArray(input) || input.length === 0) {
    return { error: "rows must be a list with at least one row." };
  }
  if (input.length > AD_NUMBERS_MAX_ROWS) {
    return { error: `At most ${AD_NUMBERS_MAX_ROWS} rows per request.` };
  }

  const now = new Date().toISOString();
  const byKey = new Map<string, SpendRow>();
  for (let i = 0; i < input.length; i++) {
    const row = asRecord(input[i]);
    const where = `Row ${i + 1}`;
    if (!row) return { error: `${where} is not an object.` };

    const date = validDate(row.date_start ?? row.date);
    if (!date) return { error: `${where}: date_start must be a day as YYYY-MM-DD.` };
    const campaignId = idOf(row.campaign_id);
    const adsetId = idOf(row.adset_id);
    const adId = idOf(row.ad_id);
    if (!campaignId || !adsetId || !adId) {
      return { error: `${where}: campaign_id, adset_id and ad_id must be Meta ids (digits).` };
    }
    const spend = amountOf(row.spend);
    if (spend === null) return { error: `${where}: spend must be a number, zero or more.` };
    const impressions = countOf(row.impressions);
    const clicks = countOf(row.clicks);
    if (impressions === null || clicks === null) {
      return { error: `${where}: impressions and clicks must be numbers, zero or more.` };
    }

    // A repeated ad and day in one request: the last one counts.
    byKey.set(`${date}:${adId}`, {
      date,
      ad_account_id: accountId,
      campaign_id: campaignId,
      campaign_name: nameOf(row.campaign_name),
      adset_id: adsetId,
      adset_name: nameOf(row.adset_name),
      ad_id: adId,
      ad_name: nameOf(row.ad_name),
      spend,
      impressions,
      clicks,
      effective_status: nameOf(row.effective_status),
      updated_at: now,
    });
  }
  return { rows: [...byKey.values()] };
}

async function upsertInChunks(
  admin: SupabaseClient,
  table: string,
  rows: Record<string, unknown>[],
  onConflict: string
): Promise<string | null> {
  const CHUNK = 200;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await admin
      .from(table)
      .upsert(rows.slice(i, i + CHUNK), { onConflict });
    if (error) return error.message;
  }
  return null;
}

/** Store ad numbers. Rows for an ad and day that is already stored replace it. */
export async function importAdNumbers(body: unknown): Promise<AdNumbersResult> {
  const input = asRecord(body);
  if (!input) return { ok: false, error: "Expected an object with ad_account_id and rows." };

  const accountId = normalizeAdAccountId(input.ad_account_id);
  if (!accountId) {
    return { ok: false, error: "ad_account_id must be the Meta ad account id (act_ and digits)." };
  }
  const parsed = parseRows(accountId, input.rows);
  if ("error" in parsed) return { ok: false, error: parsed.error };
  const rows = parsed.rows;

  const admin = createAdminClient();

  const account: Record<string, unknown> = { account_id: accountId };
  const currency = nameOf(input.currency);
  const timezone = nameOf(input.timezone_name);
  if (currency) account.currency = currency.toUpperCase().slice(0, 8);
  if (timezone) account.timezone_name = timezone.slice(0, 64);
  const accountError = await upsertInChunks(admin, "ad_accounts", [account], "account_id");
  if (accountError) {
    console.error("ad numbers: ad_accounts upsert failed:", accountError);
    return { ok: false, error: "Could not store the ad account." };
  }

  const campaigns = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    campaigns.set(row.campaign_id, {
      campaign_id: row.campaign_id,
      ad_account_id: accountId,
      campaign_name: row.campaign_name,
      updated_at: row.updated_at,
    });
  }
  const campaignError = await upsertInChunks(
    admin,
    "ad_campaigns",
    [...campaigns.values()],
    "campaign_id"
  );
  if (campaignError) {
    // Same as the timed pull: the campaign list is a help, not a must.
    console.warn("ad numbers: ad_campaigns upsert failed:", campaignError);
  }

  const spendError = await upsertInChunks(admin, "ad_spend", rows, "date,ad_id");
  if (spendError) {
    console.error("ad numbers: ad_spend upsert failed:", spendError);
    return { ok: false, error: "Could not store the ad numbers." };
  }

  const days = [...new Set(rows.map((r) => r.date))].sort();
  return {
    ok: true,
    rows: rows.length,
    days: days.length,
    from: days[0],
    to: days[days.length - 1],
  };
}

/** What is stored: how many rows, and the first and last day. */
export async function adNumbersStatus(): Promise<AdNumbersStatus> {
  const admin = createAdminClient();
  const [count, first, last, accounts] = await Promise.all([
    admin.from("ad_spend").select("id", { count: "exact", head: true }),
    admin.from("ad_spend").select("date").order("date", { ascending: true }).limit(1),
    admin.from("ad_spend").select("date").order("date", { ascending: false }).limit(1),
    admin.from("ad_accounts").select("account_id").order("account_id", { ascending: true }),
  ]);
  return {
    rows: count.count ?? 0,
    from: (first.data?.[0]?.date as string | undefined) ?? null,
    to: (last.data?.[0]?.date as string | undefined) ?? null,
    ad_accounts: (accounts.data ?? []).map((a) => a.account_id as string),
  };
}

/**
 * KIT-017 (J44): remove everything stored for one ad account: its rows in
 * `ad_spend`, its campaigns and the account entry. It cannot be undone.
 */
export async function removeAdNumbers(adAccountId: unknown): Promise<AdNumbersRemoval> {
  const accountId = normalizeAdAccountId(adAccountId);
  if (!accountId) {
    return { ok: false, error: "ad_account_id must be the Meta ad account id (act_ and digits)." };
  }
  const admin = createAdminClient();

  const { count, error: countError } = await admin
    .from("ad_spend")
    .select("id", { count: "exact", head: true })
    .eq("ad_account_id", accountId);
  if (countError) {
    console.error("ad numbers: count before removal failed:", countError.message);
    return { ok: false, error: "Could not remove the ad numbers." };
  }

  const { error: spendError } = await admin
    .from("ad_spend")
    .delete()
    .eq("ad_account_id", accountId);
  if (spendError) {
    console.error("ad numbers: ad_spend removal failed:", spendError.message);
    return { ok: false, error: "Could not remove the ad numbers." };
  }

  // The account's campaigns go with it (ad_campaigns references ad_accounts).
  const { error: accountError } = await admin
    .from("ad_accounts")
    .delete()
    .eq("account_id", accountId);
  if (accountError) {
    console.error("ad numbers: ad_accounts removal failed:", accountError.message);
    return { ok: false, error: "The ad numbers are removed. The ad account entry could not be removed." };
  }

  return { ok: true, ad_account_id: accountId, rows: count ?? 0 };
}
