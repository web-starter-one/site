import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchPaged } from "@/lib/supabase/paged-query";
import { reportingFrom } from "./include-test-server";
import {
  periodBounds,
  type PeriodKey,
  type PeriodSelection,
} from "./period";
import { mapCampaignIdsToAccounts } from "./ad-cost";
import { isMetaId } from "./meta-id";
import type { UtmFilter } from "./metrics";

export type AttributedRevenueRow = {
  purchaseId: string;
  customerId: string;
  customerEmail: string | null;
  productId: string;
  productKey: string;
  productName: string;
  productType: "one_time" | "subscription";
  amount: number; // minor units (cents)
  currency: string;
  purchasedAt: string; // ISO string
  purchasedAtDate: Date;
  stripeCheckoutSessionId: string | null;
  stripePaymentIntentId: string | null;
  billingReason: string | null;
  isTest: boolean;

  // Attribution columns (joined from checkout_attribution)
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmTerm: string | null;
  utmContent: string | null;
  campaignId: string | null;
  adsetId: string | null;
  adId: string | null;
  splitTestArms: Record<string, string> | null;
  offer_flow: string;
  offerFlow: string;
  sales_page_version: string;
  salesPageVersion: string;
};

export type RevenueQueryOptions = {
  since?: Date | null;
  until?: Date | null;
  period?: PeriodKey | PeriodSelection;
  utm?: UtmFilter;
  scope?: {
    campaignIdsForAccount?: string[] | null;
  };
  productType?: "one_time" | "subscription" | "all";
  productKeys?: string[];
  offer_flow?: string;
  offerFlow?: string;
};

type RawAttribution = {
  stripe_checkout_session_id: string;
  customer_id: string;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  campaign_id: string | null;
  adset_id: string | null;
  ad_id: string | null;
  split_test_arms: Record<string, string> | null;
  offer_flow?: string | null;
  sales_page_version?: string | null;
  created_at: string;
};

const CHUNK_SIZE = 200;

function unpackRelation<T>(rel: T | T[] | null | undefined): T | null {
  if (!rel) return null;
  if (Array.isArray(rel)) return rel[0] ?? null;
  return rel;
}

/**
 * Single source of truth for revenue attribution across all admin surfaces.
 * 
 * Joins purchases (status = 'succeeded') to checkout_attribution on
 * stripe_checkout_session_id. For subscription renewals or rows with null
 * session IDs, joins through customer_id to that customer's earliest
 * checkout_attribution row so recurring revenue attributes to the acquiring ad.
 * 
 * Period filtering uses purchase timestamp (created_at) converted to ADMIN_TIME_ZONE.
 */
export async function getAttributedRevenueRows(
  admin: SupabaseClient,
  opts?: RevenueQueryOptions
): Promise<AttributedRevenueRow[]> {
  let since = opts?.since ?? null;
  let until = opts?.until ?? null;

  if (opts?.period) {
    const bounds = periodBounds(opts.period);
    if (opts.since === undefined) since = bounds.since;
    if (opts.until === undefined) until = bounds.until;
  }

  let query = reportingFrom(admin, "purchases")
    .select(
      "id, customer_id, product_id, stripe_checkout_session_id, stripe_payment_intent_id, amount, currency, created_at, billing_reason, is_test, products(key, name, product_type), customers(email)"
    )
    .eq("status", "succeeded")
    .order("created_at", { ascending: true });

  if (since) query = query.gte("created_at", since.toISOString());
  if (until) query = query.lt("created_at", until.toISOString());

  const { data: rawPurchases, error: pError } = await fetchPaged(query, {
    pageSize: 1000,
    maxRows: 50000,
  });
  if (pError) {
    console.error("revenue-query: failed to load purchases:", pError.message);
    return [];
  }

  const purchases = rawPurchases ?? [];
  if (purchases.length === 0) return [];

  // Collect session IDs and customer IDs needing attribution
  const sessionIds: string[] = [];
  const customerIdsNeedingAttr: string[] = [];

  for (const p of purchases) {
    const sid = p.stripe_checkout_session_id as string | null;
    if (sid) {
      sessionIds.push(sid);
    } else if (p.customer_id) {
      customerIdsNeedingAttr.push(p.customer_id as string);
    }
  }

  const uniqueSessionIds = [...new Set(sessionIds)];
  const uniqueCustomerIds = [...new Set(customerIdsNeedingAttr)];

  // 1. Fetch attribution by session ID
  const attrBySession = new Map<string, RawAttribution>();
  for (let i = 0; i < uniqueSessionIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueSessionIds.slice(i, i + CHUNK_SIZE);
    let { data, error } = await reportingFrom(admin, "checkout_attribution")
      .select(
        "stripe_checkout_session_id, customer_id, utm_source, utm_medium, utm_campaign, utm_term, utm_content, campaign_id, adset_id, ad_id, split_test_arms, offer_flow, sales_page_version, created_at"
      )
      .in("stripe_checkout_session_id", chunk);

    // Fallback if migration 0043 (sales_page_version) or 0041 has not yet been applied
    let rowsData = data as unknown as RawAttribution[] | null;
    if (error) {
      const fallback = await reportingFrom(admin, "checkout_attribution")
        .select(
          "stripe_checkout_session_id, customer_id, utm_source, utm_medium, utm_campaign, utm_term, utm_content, campaign_id, adset_id, ad_id, split_test_arms, offer_flow, created_at"
        )
        .in("stripe_checkout_session_id", chunk);
      rowsData = fallback.data as unknown as RawAttribution[] | null;
      error = fallback.error;
    }

    if (error) {
      console.error("revenue-query: failed to load attribution by session:", error.message);
      continue;
    }

    for (const row of rowsData ?? []) {
      if (row.stripe_checkout_session_id) {
        attrBySession.set(row.stripe_checkout_session_id, row);
      }
    }
  }

  // 2. For rows with null session ID (e.g. renewals), fetch earliest attribution by customer ID
  const earliestAttrByCustomer = new Map<string, RawAttribution>();
  if (uniqueCustomerIds.length > 0) {
    for (let i = 0; i < uniqueCustomerIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueCustomerIds.slice(i, i + CHUNK_SIZE);
      let { data, error } = await reportingFrom(admin, "checkout_attribution")
        .select(
          "stripe_checkout_session_id, customer_id, utm_source, utm_medium, utm_campaign, utm_term, utm_content, campaign_id, adset_id, ad_id, split_test_arms, offer_flow, sales_page_version, created_at"
        )
        .in("customer_id", chunk)
        .order("created_at", { ascending: true });

      // Fallback if migration 0043 or 0041 has not yet been applied
      let rowsData = data as unknown as RawAttribution[] | null;
      if (error) {
        const fallback = await reportingFrom(admin, "checkout_attribution")
          .select(
            "stripe_checkout_session_id, customer_id, utm_source, utm_medium, utm_campaign, utm_term, utm_content, campaign_id, adset_id, ad_id, split_test_arms, offer_flow, created_at"
          )
          .in("customer_id", chunk)
          .order("created_at", { ascending: true });
        rowsData = fallback.data as unknown as RawAttribution[] | null;
        error = fallback.error;
      }

      if (error) {
        console.error("revenue-query: failed to load attribution by customer:", error.message);
        continue;
      }

      for (const row of rowsData ?? []) {
        if (row.customer_id && !earliestAttrByCustomer.has(row.customer_id)) {
          earliestAttrByCustomer.set(row.customer_id, row);
        }
      }
    }
  }

  // Map into AttributedRevenueRow objects
  const rows: AttributedRevenueRow[] = [];
  for (const p of purchases) {
    const product = unpackRelation(
      p.products as unknown as { key: string; name: string; product_type: string } | null
    );
    const customer = unpackRelation(
      p.customers as unknown as { email: string | null } | null
    );

    const sessionId = (p.stripe_checkout_session_id as string | null) ?? null;
    const customerId = (p.customer_id as string | null) ?? "";

    // Join priority: direct session match -> earliest customer match
    const attr = sessionId
      ? (attrBySession.get(sessionId) ?? earliestAttrByCustomer.get(customerId) ?? null)
      : (earliestAttrByCustomer.get(customerId) ?? null);

    const purchasedAt = p.created_at as string;

    rows.push({
      purchaseId: p.id as string,
      customerId,
      customerEmail: customer?.email ?? null,
      productId: p.product_id as string,
      productKey: product?.key ?? "",
      productName: product?.name ?? "",
      productType: (product?.product_type as "one_time" | "subscription") ?? "one_time",
      amount: Number(p.amount) || 0,
      currency: (p.currency as string) || "usd",
      purchasedAt,
      purchasedAtDate: new Date(purchasedAt),
      stripeCheckoutSessionId: sessionId,
      stripePaymentIntentId: (p.stripe_payment_intent_id as string | null) ?? null,
      billingReason: (p.billing_reason as string | null) ?? null,
      isTest: Boolean(p.is_test),

      utmSource: attr?.utm_source ?? null,
      utmMedium: attr?.utm_medium ?? null,
      utmCampaign: attr?.utm_campaign ?? null,
      utmTerm: attr?.utm_term ?? null,
      utmContent: attr?.utm_content ?? null,
      campaignId: attr?.campaign_id ?? null,
      adsetId: attr?.adset_id ?? null,
      adId: attr?.ad_id ?? null,
      splitTestArms: attr?.split_test_arms ?? null,
      offer_flow: attr?.offer_flow || "flow_1",
      offerFlow: attr?.offer_flow || "flow_1",
      sales_page_version: attr?.sales_page_version || "main-product:v1",
      salesPageVersion: attr?.sales_page_version || "main-product:v1",
    });
  }

  // Apply filters if requested
  return filterAttributedRevenueRows(admin, rows, opts);
}

/**
 * In-memory filter on attributed revenue rows for product type, product keys,
 * and active UTM / Ad Account / Sales Page filters.
 */
export async function filterAttributedRevenueRows(
  admin: SupabaseClient,
  rows: AttributedRevenueRow[],
  opts?: RevenueQueryOptions
): Promise<AttributedRevenueRow[]> {
  if (!opts) return rows;

  let filtered = rows;

  // Filter by product type
  if (opts.productType && opts.productType !== "all") {
    filtered = filtered.filter((r) => r.productType === opts.productType);
  }

  // Filter by offer flow
  const targetFlow = opts.offer_flow ?? opts.offerFlow;
  if (targetFlow) {
    filtered = filtered.filter((r) => r.offer_flow === targetFlow || r.offerFlow === targetFlow);
  }

  // Filter by specific product keys
  if (opts.productKeys && opts.productKeys.length > 0) {
    const keySet = new Set(opts.productKeys);
    filtered = filtered.filter((r) => keySet.has(r.productKey));
  }

  const utm = opts.utm;
  if (!utm) return filtered;

  // Check if UTM / ad account filter is active
  const hasUtm = Boolean(
    utm.source || utm.medium || utm.campaign || utm.term || utm.content
  );
  const hasAdAccount = Boolean(utm.adAccount);
  const hasSalesPage = Boolean(utm.salesPage);

  if (!hasUtm && !hasAdAccount && !hasSalesPage) {
    return filtered;
  }

  // Resolve ad account campaign IDs if needed
  let allowedCampaignIds: Set<string> | null = null;
  if (hasAdAccount) {
    if (opts.scope?.campaignIdsForAccount !== undefined) {
      allowedCampaignIds = opts.scope.campaignIdsForAccount
        ? new Set(opts.scope.campaignIdsForAccount)
        : new Set();
    } else {
      const campMap = await mapCampaignIdsToAccounts(admin);
      allowedCampaignIds = new Set();
      for (const [cId, aId] of campMap) {
        if (aId === utm.adAccount) allowedCampaignIds.add(cId);
      }
    }
  }

  return filtered.filter((r) => {
    if (utm.source === "Direct / untagged") {
      if (r.utmSource != null && r.utmSource !== "") return false;
    } else if (utm.source && r.utmSource !== utm.source) return false;
    if (utm.medium && r.utmMedium !== utm.medium) return false;
    if (utm.campaign) {
      if (isMetaId(utm.campaign)) {
        if (r.campaignId !== utm.campaign) return false;
      } else {
        if (r.utmCampaign !== utm.campaign) return false;
      }
    }
    if (utm.term) {
      if (isMetaId(utm.term)) {
        if (r.adId !== utm.term) return false;
      } else {
        if (r.utmTerm !== utm.term) return false;
      }
    }
    if (utm.content) {
      if (isMetaId(utm.content)) {
        if (r.adsetId !== utm.content) return false;
      } else {
        if (r.utmContent !== utm.content) return false;
      }
    }

    if (allowedCampaignIds !== null) {
      if (!r.campaignId || !allowedCampaignIds.has(r.campaignId)) return false;
    }

    if (utm.salesPage) {
      const spv = r.sales_page_version || "main-product:v1";
      if (spv !== utm.salesPage) {
        return false;
      }
    }

    return true;
  });
}
