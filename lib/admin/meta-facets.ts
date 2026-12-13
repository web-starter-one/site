import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchPaged } from "@/lib/supabase/paged-query";
import { includeTestRows, reportingFrom } from "./include-test-server";
import { periodBounds, type PeriodKey, type PeriodSelection } from "./period";
import { resolveCampaignIdsForAccount } from "./ad-cost";
import type { UtmFilter } from "./metrics";

export type MetaFacetOption = {
  id: string;
  name: string;
};

export type MetaFacetsResult = {
  campaigns: MetaFacetOption[];
  adsets: MetaFacetOption[];
  ads: MetaFacetOption[];
};

export type MetaFacetsOptions = {
  period?: PeriodKey | PeriodSelection;
  utm?: UtmFilter;
};

import { isMetaId } from "./meta-id";

export { isMetaId };

function dateString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function isMissingRpc(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const message = error.message ?? "";
  return (
    error.code === "PGRST202" ||
    message.includes("Could not find the function") ||
    message.includes("admin_meta_facets") ||
    message.includes("schema cache")
  );
}

/**
 * Loads Campaign, Ad set, and Ad options keyed by Meta ID with display names
 * from Meta ad_spend (or UTM name fallback for untracked-spend traffic).
 *
 * Scoped to period and ad account.
 * Selecting a campaign narrows ad set options; selecting an ad set narrows ad options.
 *
 * Uses the database RPC `admin_meta_facets` when available, falling back to
 * direct queries if the migration has not yet been applied.
 */
export async function fetchMetaFacets(
  admin: SupabaseClient,
  opts?: MetaFacetsOptions
): Promise<MetaFacetsResult> {
  const period = opts?.period ?? "30d";
  const { since, until } = periodBounds(period);
  const utm = opts?.utm;
  const adAccountId = utm?.adAccount ?? null;
  const campaign = utm?.campaign ?? null;
  const adset = utm?.content ?? null;
  const includeTest = includeTestRows();

  // 1. Try DB RPC
  try {
    const { data, error } = await admin.rpc("admin_meta_facets", {
      p_since: since ? since.toISOString() : null,
      p_until: until ? until.toISOString() : null,
      p_ad_account_id: adAccountId,
      p_campaign: campaign,
      p_adset: adset,
      p_include_test: includeTest,
    });

    if (!error && data && typeof data === "object") {
      const row = data as Record<string, unknown>;
      return {
        campaigns: (row.campaigns as MetaFacetOption[]) ?? [],
        adsets: (row.adsets as MetaFacetOption[]) ?? [],
        ads: (row.ads as MetaFacetOption[]) ?? [],
      };
    }

    if (error && !isMissingRpc(error)) {
      console.error("fetchMetaFacets: admin_meta_facets RPC failed:", error.message);
    }
  } catch (err) {
    console.error("fetchMetaFacets: RPC invocation threw:", err);
  }

  // 2. Direct query fallback
  return fetchMetaFacetsFallback(admin, {
    since,
    until,
    adAccountId,
    campaign,
    adset,
    includeTest,
  });
}

async function fetchMetaFacetsFallback(
  admin: SupabaseClient,
  params: {
    since: Date | null;
    until: Date | null;
    adAccountId: string | null;
    campaign: string | null;
    adset: string | null;
    includeTest: boolean;
  }
): Promise<MetaFacetsResult> {
  const { since, until, adAccountId, campaign, adset, includeTest } = params;
  const sinceDate = since ? dateString(since) : null;
  const untilDate = until ? dateString(until) : null;

  // 1. ad_spend rows in period & account
  let spendQuery = admin
    .from("ad_spend")
    .select(
      "campaign_id, campaign_name, adset_id, adset_name, ad_id, ad_name, ad_account_id, date"
    );
  if (sinceDate) spendQuery = spendQuery.gte("date", sinceDate);
  if (untilDate) spendQuery = spendQuery.lt("date", untilDate);
  if (adAccountId) spendQuery = spendQuery.eq("ad_account_id", adAccountId);

  // 2. Resolve account campaign IDs if account filter is active
  let accountCampaignIds: string[] | null = null;
  if (adAccountId) {
    accountCampaignIds = await resolveCampaignIdsForAccount(admin, adAccountId);
  }

  // 3. events query in period & test status
  let eventsQuery = reportingFrom(admin, "events")
    .select("campaign_id, adset_id, ad_id, utm_campaign, utm_content, utm_term")
    .or(
      "campaign_id.not.is.null,adset_id.not.is.null,ad_id.not.is.null,utm_campaign.not.is.null,utm_content.not.is.null,utm_term.not.is.null"
    );
  if (since) eventsQuery = eventsQuery.gte("created_at", since.toISOString());
  if (until) eventsQuery = eventsQuery.lt("created_at", until.toISOString());
  if (accountCampaignIds !== null) {
    if (accountCampaignIds.length === 0) {
      eventsQuery = eventsQuery.eq("id", "00000000-0000-0000-0000-000000000000"); // no match
    } else {
      eventsQuery = eventsQuery.in("campaign_id", accountCampaignIds);
    }
  }

  // 4. checkout_attribution query in period & test status
  let attrQuery = reportingFrom(admin, "checkout_attribution")
    .select("campaign_id, adset_id, ad_id, utm_campaign, utm_content, utm_term")
    .or(
      "campaign_id.not.is.null,adset_id.not.is.null,ad_id.not.is.null,utm_campaign.not.is.null,utm_content.not.is.null,utm_term.not.is.null"
    );
  if (since) attrQuery = attrQuery.gte("created_at", since.toISOString());
  if (until) attrQuery = attrQuery.lt("created_at", until.toISOString());
  if (accountCampaignIds !== null) {
    if (accountCampaignIds.length === 0) {
      attrQuery = attrQuery.eq("stripe_checkout_session_id", "none");
    } else {
      attrQuery = attrQuery.in("campaign_id", accountCampaignIds);
    }
  }

  const [spendResult, eventsResult, attrResult] = await Promise.all([
    fetchPaged(spendQuery, { pageSize: 1000, maxRows: 50000 }),
    fetchPaged(eventsQuery, { pageSize: 1000, maxRows: 50000 }),
    fetchPaged(attrQuery, { pageSize: 1000, maxRows: 50000 }),
  ]);

  const spendRows = (spendResult.data ?? []) as {
    campaign_id?: string | null;
    campaign_name?: string | null;
    adset_id?: string | null;
    adset_name?: string | null;
    ad_id?: string | null;
    ad_name?: string | null;
  }[];

  const eventRows = (eventsResult.data ?? []) as {
    campaign_id?: string | null;
    adset_id?: string | null;
    ad_id?: string | null;
    utm_campaign?: string | null;
    utm_content?: string | null;
    utm_term?: string | null;
  }[];

  const attrRows = (attrResult.data ?? []) as {
    campaign_id?: string | null;
    adset_id?: string | null;
    ad_id?: string | null;
    utm_campaign?: string | null;
    utm_content?: string | null;
    utm_term?: string | null;
  }[];

  // Preferred Meta names from ad_spend
  const spendCampaignNames = new Map<string, string>();
  const spendAdsetNames = new Map<string, string>();
  const spendAdNames = new Map<string, string>();

  for (const r of spendRows) {
    if (r.campaign_id) {
      spendCampaignNames.set(r.campaign_id, (r.campaign_name || r.campaign_id).trim());
    }
    if (r.adset_id) {
      spendAdsetNames.set(r.adset_id, (r.adset_name || r.adset_id).trim());
    }
    if (r.ad_id) {
      spendAdNames.set(r.ad_id, (r.ad_name || r.ad_id).trim());
    }
  }

  // --- 1. Campaigns ---
  const campaignMap = new Map<string, string>();
  for (const [id, name] of spendCampaignNames) {
    campaignMap.set(id, name);
  }
  for (const r of [...eventRows, ...attrRows]) {
    const id = r.campaign_id?.trim() || r.utm_campaign?.trim();
    if (!id) continue;
    if (!campaignMap.has(id)) {
      const label = r.campaign_id ? (r.utm_campaign?.trim() || id) : id;
      campaignMap.set(id, label);
    }
  }

  // --- 2. Ad sets (narrowed by selected campaign) ---
  const adsetMap = new Map<string, string>();
  for (const r of spendRows) {
    if (!r.adset_id) continue;
    if (
      campaign &&
      r.campaign_id !== campaign &&
      r.campaign_name !== campaign
    ) {
      continue;
    }
    adsetMap.set(r.adset_id, spendAdsetNames.get(r.adset_id) ?? r.adset_id);
  }
  for (const r of [...eventRows, ...attrRows]) {
    const id = r.adset_id?.trim() || r.utm_content?.trim();
    if (!id) continue;
    if (campaign) {
      const matchCampaign =
        r.campaign_id === campaign ||
        (!r.campaign_id && r.utm_campaign === campaign);
      if (!matchCampaign) continue;
    }
    if (!adsetMap.has(id)) {
      const label = r.adset_id ? (r.utm_content?.trim() || id) : id;
      adsetMap.set(id, label);
    }
  }

  // --- 3. Ads (narrowed by selected campaign and ad set) ---
  const adMap = new Map<string, string>();
  for (const r of spendRows) {
    if (!r.ad_id) continue;
    if (
      campaign &&
      r.campaign_id !== campaign &&
      r.campaign_name !== campaign
    ) {
      continue;
    }
    if (
      adset &&
      r.adset_id !== adset &&
      r.adset_name !== adset
    ) {
      continue;
    }
    adMap.set(r.ad_id, spendAdNames.get(r.ad_id) ?? r.ad_id);
  }
  for (const r of [...eventRows, ...attrRows]) {
    const id = r.ad_id?.trim() || r.utm_term?.trim();
    if (!id) continue;
    if (campaign) {
      const matchCampaign =
        r.campaign_id === campaign ||
        (!r.campaign_id && r.utm_campaign === campaign);
      if (!matchCampaign) continue;
    }
    if (adset) {
      const matchAdset =
        r.adset_id === adset ||
        (!r.adset_id && r.utm_content === adset);
      if (!matchAdset) continue;
    }
    if (!adMap.has(id)) {
      const label = r.ad_id ? (r.utm_term?.trim() || id) : id;
      adMap.set(id, label);
    }
  }

  const toSortedOptions = (map: Map<string, string>): MetaFacetOption[] => {
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  };

  return {
    campaigns: toSortedOptions(campaignMap),
    adsets: toSortedOptions(adsetMap),
    ads: toSortedOptions(adMap),
  };
}
