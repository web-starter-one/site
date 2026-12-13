import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  clientHintsFromRequest,
  getSiteOrigin,
  sendCapiEvents,
} from "@/lib/meta/capi";
import { sendWelcomeEmailForCheckoutSession } from "@/lib/email/send-welcome";

const ABANDON_AFTER_MS = 30 * 60 * 1000;
const CLAIM_EXPIRY_MS = 5 * 60 * 1000;
const SWEEP_LIMIT = 25;

export type CapiPurchaseClientHints = {
  clientIpAddress?: string | null;
  clientUserAgent?: string | null;
};

type AttributionRow = {
  id: string;
  customer_id: string;
  stripe_checkout_session_id: string;
  fbp: string | null;
  fbc: string | null;
  fbclid: string | null;
  created_at: string;
  capi_purchase_sent_at: string | null;
  capi_purchase_claimed_at?: string | null;
};

function purchaseEventId(checkoutSessionId: string) {
  return `purchase_${checkoutSessionId}`;
}

async function releasePurchaseClaim(
  admin: SupabaseClient,
  checkoutSessionId: string
) {
  const { error } = await admin
    .from("checkout_attribution")
    .update({
      capi_purchase_claimed_at: null,
      capi_purchase_event_id: null,
    })
    .eq("stripe_checkout_session_id", checkoutSessionId)
    .is("capi_purchase_sent_at", null);

  if (error && error.message.includes("capi_purchase_claimed_at")) {
    await admin
      .from("checkout_attribution")
      .update({
        capi_purchase_event_id: null,
      })
      .eq("stripe_checkout_session_id", checkoutSessionId)
      .is("capi_purchase_sent_at", null);
  }
}

/**
 * Claim + send one aggregate Purchase for a checkout session.
 * Uses an in-flight claim (capi_purchase_claimed_at) that expires after
 * CLAIM_EXPIRY_MS (5 min), and writes capi_purchase_sent_at ONLY when Meta
 * acknowledges receipt with events_received >= 1.
 * Never throws. Skips (and releases claim) when no succeeded purchases yet.
 */
export async function sendMetaPurchaseForSession(
  checkoutSessionId: string,
  hints: CapiPurchaseClientHints = {}
): Promise<void> {
  if (!checkoutSessionId) return;
  if (!process.env.META_CAPI_ACCESS_TOKEN?.trim()) return;

  const admin = createAdminClient();
  const eventId = purchaseEventId(checkoutSessionId);
  const claimedAt = new Date().toISOString();
  const claimCutoff = new Date(Date.now() - CLAIM_EXPIRY_MS).toISOString();

  let claimedRow: AttributionRow | null = null;

  const { data: claimed, error: claimError } = await admin
    .from("checkout_attribution")
    .update({
      capi_purchase_claimed_at: claimedAt,
      capi_purchase_event_id: eventId,
    })
    .eq("stripe_checkout_session_id", checkoutSessionId)
    .is("capi_purchase_sent_at", null)
    .or(`capi_purchase_claimed_at.is.null,capi_purchase_claimed_at.lt.${claimCutoff}`)
    .select(
      "id, customer_id, stripe_checkout_session_id, fbp, fbc, fbclid, created_at, capi_purchase_sent_at, capi_purchase_claimed_at"
    )
    .maybeSingle();

  if (claimError) {
    if (claimError.message.includes("capi_purchase_claimed_at")) {
      // Fallback before migration 0035 is applied
      const { data: fallbackClaimed, error: fallbackError } = await admin
        .from("checkout_attribution")
        .update({
          capi_purchase_event_id: eventId,
        })
        .eq("stripe_checkout_session_id", checkoutSessionId)
        .is("capi_purchase_sent_at", null)
        .select(
          "id, customer_id, stripe_checkout_session_id, fbp, fbc, fbclid, created_at, capi_purchase_sent_at"
        )
        .maybeSingle();

      if (fallbackError) {
        console.error(
          "meta CAPI Purchase: fallback claim failed:",
          fallbackError.message
        );
        return;
      }
      claimedRow = fallbackClaimed as AttributionRow | null;
    } else {
      console.error("meta CAPI Purchase: claim failed:", claimError.message);
      return;
    }
  } else {
    claimedRow = claimed as AttributionRow | null;
  }

  if (!claimedRow) {
    // Already sent (capi_purchase_sent_at is not null),
    // or currently claimed by an active send (< 5 min old),
    // or no attribution row for this session.
    return;
  }

  const row = claimedRow;

  try {
    const { data: purchaseRows } = await admin
      .from("purchases")
      .select("amount, currency, created_at, product_id")
      .eq("stripe_checkout_session_id", checkoutSessionId)
      .eq("status", "succeeded");

    const succeeded = purchaseRows ?? [];
    const valueMinor = succeeded.reduce(
      (sum, r) => sum + (typeof r.amount === "number" ? r.amount : 0),
      0
    );

    // Wait for webhook / accept writes — release so thank-you/cron can retry.
    if (succeeded.length === 0 || valueMinor <= 0) {
      await releasePurchaseClaim(admin, checkoutSessionId);
      return;
    }

    const currency = (succeeded[0]?.currency ?? "usd").toUpperCase();
    const value = valueMinor / 100;

    // event_time = last (newest) succeeded payment in this session sum.
    let eventTime: Date | null = null;
    for (const r of succeeded) {
      if (typeof r.created_at === "string") {
        const t = new Date(r.created_at);
        if (
          Number.isFinite(t.getTime()) &&
          (!eventTime || t.getTime() > eventTime.getTime())
        ) {
          eventTime = t;
        }
      }
    }

    if (!eventTime) {
      await releasePurchaseClaim(admin, checkoutSessionId);
      return;
    }

    const { data: customer } = await admin
      .from("customers")
      .select("id, email, display_name")
      .eq("id", row.customer_id)
      .maybeSingle();

    const productIds = [
      ...new Set(
        succeeded
          .map((r) => r.product_id as string | null)
          .filter((id): id is string => Boolean(id))
      ),
    ];
    const { data: productRows } =
      productIds.length > 0
        ? await admin.from("products").select("id, key").in("id", productIds)
        : { data: [] as { id: string; key: string }[] };
    const keyById = new Map(
      (productRows ?? []).map((p) => [p.id as string, p.key as string])
    );
    const contentIds = succeeded
      .map((r) => keyById.get(r.product_id as string))
      .filter((key): key is string => Boolean(key));

    const { data: storedHints } = await admin
      .from("checkout_attribution")
      .select("client_ip, client_user_agent")
      .eq("id", row.id)
      .maybeSingle();
    // Missing columns (migration 0032 not applied) → storedHints is null.

    const result = await sendCapiEvents([
      {
        eventName: "Purchase",
        eventTime,
        eventId,
        eventSourceUrl: `${getSiteOrigin()}/thank-you`,
        userData: {
          email: customer?.email ?? null,
          customerId: row.customer_id,
          displayName: customer?.display_name ?? null,
          fbp: row.fbp,
          fbc: row.fbc,
          fbclid: row.fbclid,
          fbcCreationTime: row.created_at,
          clientIpAddress:
            hints.clientIpAddress?.trim() ||
            (storedHints?.client_ip as string | null) ||
            null,
          clientUserAgent:
            hints.clientUserAgent?.trim() ||
            (storedHints?.client_user_agent as string | null) ||
            null,
        },
        customData: {
          value,
          currency,
          order_id: checkoutSessionId,
          content_type: "product",
          content_ids: contentIds,
          num_items: succeeded.length,
        },
      },
    ]);

    if (result.ok && result.eventsReceived >= 1) {
      const sentAt = new Date().toISOString();
      const { error: confirmError } = await admin
        .from("checkout_attribution")
        .update({
          capi_purchase_sent_at: sentAt,
          capi_purchase_event_id: eventId,
        })
        .eq("stripe_checkout_session_id", checkoutSessionId);

      if (confirmError) {
        console.warn(
          "meta CAPI Purchase: could not record capi_purchase_sent_at:",
          confirmError.message
        );
      }
    } else {
      await releasePurchaseClaim(admin, checkoutSessionId);
    }
  } catch (err) {
    console.error("meta CAPI Purchase: unexpected error:", err);
    await releasePurchaseClaim(admin, checkoutSessionId);
  }
}

/**
 * Paid sessions older than 30 minutes with no Purchase sent yet, OR
 * sessions with an expired in-flight claim (> 5 min) where sent_at was
 * never confirmed (e.g. worker terminated mid-flight).
 * Opportunistic + cron. Never throws.
 */
export async function sweepAbandonedMetaPurchases(): Promise<number> {
  if (!process.env.META_CAPI_ACCESS_TOKEN?.trim()) return 0;

  const admin = createAdminClient();
  const abandonCutoff = new Date(Date.now() - ABANDON_AFTER_MS).toISOString();
  const claimCutoff = new Date(Date.now() - CLAIM_EXPIRY_MS).toISOString();

  let pendingRows: { stripe_checkout_session_id: string }[] = [];

  const { data: pending, error } = await admin
    .from("checkout_attribution")
    .select("stripe_checkout_session_id")
    .is("capi_purchase_sent_at", null)
    .or(
      `and(capi_purchase_claimed_at.is.null,created_at.lt.${abandonCutoff}),and(capi_purchase_claimed_at.not.is.null,capi_purchase_claimed_at.lt.${claimCutoff})`
    )
    .order("created_at", { ascending: true })
    .limit(SWEEP_LIMIT);

  if (error) {
    if (error.message.includes("capi_purchase_claimed_at")) {
      // Fallback before migration 0035 is applied
      const { data: fallback, error: fallbackError } = await admin
        .from("checkout_attribution")
        .select("stripe_checkout_session_id")
        .is("capi_purchase_sent_at", null)
        .lt("created_at", abandonCutoff)
        .order("created_at", { ascending: true })
        .limit(SWEEP_LIMIT);

      if (fallbackError) {
        console.error(
          "meta CAPI Purchase sweep: list failed:",
          fallbackError.message
        );
        return 0;
      }
      pendingRows = (fallback ?? []) as { stripe_checkout_session_id: string }[];
    } else {
      console.error("meta CAPI Purchase sweep: list failed:", error.message);
      return 0;
    }
  } else {
    pendingRows = (pending ?? []) as { stripe_checkout_session_id: string }[];
  }

  let attempted = 0;
  for (const row of pendingRows) {
    const sessionId = row.stripe_checkout_session_id;
    if (!sessionId) continue;

    const { data: anyPurchase } = await admin
      .from("purchases")
      .select("id")
      .eq("stripe_checkout_session_id", sessionId)
      .eq("status", "succeeded")
      .limit(1)
      .maybeSingle();

    if (!anyPurchase) continue;

    await sendMetaPurchaseForSession(sessionId);
    await sendWelcomeEmailForCheckoutSession(sessionId);
    attempted += 1;
  }

  return attempted;
}

export { clientHintsFromRequest };
