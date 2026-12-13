import { createAdminClient } from "@/lib/supabase/admin";
import {
  clientHintsFromRequest,
  getSiteOrigin,
  sendCapiEvents,
  type CapiUserData,
} from "@/lib/meta/capi";
import { loadProductByKey } from "@/lib/products/lookup";
import { FIRE_APP_PRODUCT_KEY } from "@/lib/products/keys";

/**
 * In-process once-only guard for StartTrial (same subscription id).
 * Meta also dedupes on event_id = subscription id; this avoids duplicate
 * outbound calls within one warm isolate when the create route races.
 */
const sentSubscriptionIds = new Set<string>();

type AttributionHints = {
  fbp: string | null;
  fbc: string | null;
  fbclid: string | null;
  created_at: string;
  client_ip: string | null;
  client_user_agent: string | null;
};

/**
 * Meta standard StartTrial when a Fire App free trial subscription is
 * created. Includes custom_data { value: 0, currency: "USD", predicted_ltv }.
 * Idempotent via fire_subscriptions.capi_start_trial_sent_at, sentSubscriptionIds,
 * and Meta event_id deduplication. Fire-and-forget; never throws.
 */
export async function sendMetaStartTrial(input: {
  subscriptionId: string;
  customerId: string;
  /** Checkout session that started the trial, when known; null for members-dashboard starts. */
  checkoutSessionId: string | null;
  /** Unix seconds or Date — subscription creation time. */
  eventTime: Date | number;
  clientIpAddress?: string | null;
  clientUserAgent?: string | null;
}): Promise<void> {
  if (!process.env.META_CAPI_ACCESS_TOKEN?.trim()) return;
  if (!input.subscriptionId || !input.customerId) return;

  if (sentSubscriptionIds.has(input.subscriptionId)) return;
  sentSubscriptionIds.add(input.subscriptionId);

  try {
    const admin = createAdminClient();

    // Check durable receipt: skip if already confirmed sent
    const { data: subRow, error: subRowError } = await admin
      .from("fire_subscriptions")
      .select("capi_start_trial_sent_at")
      .eq("stripe_subscription_id", input.subscriptionId)
      .maybeSingle();

    if (!subRowError && subRow?.capi_start_trial_sent_at) {
      return;
    }

    let predictedLtv = 9;
    try {
      const fireProduct = await loadProductByKey(admin, FIRE_APP_PRODUCT_KEY);
      if (typeof fireProduct?.price_amount === "number") {
        predictedLtv = fireProduct.price_amount / 100;
      }
    } catch (e) {
      console.warn("meta CAPI StartTrial: could not load fire product price:", e);
    }

    const { data: customer } = await admin
      .from("customers")
      .select("id, email, display_name")
      .eq("id", input.customerId)
      .maybeSingle();

    let attribution: AttributionHints | null = null;
    const hintSelect =
      "fbp, fbc, fbclid, created_at, client_ip, client_user_agent";
    const slimSelect = "fbp, fbc, fbclid, created_at";

    if (input.checkoutSessionId) {
      const first = await admin
        .from("checkout_attribution")
        .select(hintSelect)
        .eq("stripe_checkout_session_id", input.checkoutSessionId)
        .maybeSingle();
      if (first.error) {
        const retry = await admin
          .from("checkout_attribution")
          .select(slimSelect)
          .eq("stripe_checkout_session_id", input.checkoutSessionId)
          .maybeSingle();
        attribution = retry.data
          ? { ...retry.data, client_ip: null, client_user_agent: null }
          : null;
      } else {
        attribution = (first.data as AttributionHints | null) ?? null;
      }
    } else {
      const first = await admin
        .from("checkout_attribution")
        .select(hintSelect)
        .eq("customer_id", input.customerId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (first.error) {
        const retry = await admin
          .from("checkout_attribution")
          .select(slimSelect)
          .eq("customer_id", input.customerId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        attribution = retry.data
          ? { ...retry.data, client_ip: null, client_user_agent: null }
          : null;
      } else {
        attribution = (first.data as AttributionHints | null) ?? null;
      }
    }

    const userData: CapiUserData = {
      email: customer?.email ?? null,
      customerId: input.customerId,
      displayName: customer?.display_name ?? null,
      fbp: attribution?.fbp ?? null,
      fbc: attribution?.fbc ?? null,
      fbclid: attribution?.fbclid ?? null,
      fbcCreationTime: attribution?.created_at ?? null,
      clientIpAddress:
        input.clientIpAddress?.trim() || attribution?.client_ip || null,
      clientUserAgent:
        input.clientUserAgent?.trim() || attribution?.client_user_agent || null,
    };

    const result = await sendCapiEvents([
      {
        eventName: "StartTrial",
        eventTime: input.eventTime,
        eventId: input.subscriptionId,
        eventSourceUrl: `${getSiteOrigin()}${
          input.checkoutSessionId ? "/checkout" : "/members"
        }`,
        userData,
        customData: {
          value: 0,
          currency: "USD",
          predicted_ltv: predictedLtv,
        },
      },
    ]);

    if (result.eventsReceived >= 1) {
      const { error: updateError } = await admin
        .from("fire_subscriptions")
        .update({
          capi_start_trial_sent_at: new Date().toISOString(),
        })
        .eq("stripe_subscription_id", input.subscriptionId);

      if (updateError) {
        console.warn(
          "meta CAPI StartTrial: could not record capi_start_trial_sent_at:",
          updateError.message
        );
      }
    } else {
      sentSubscriptionIds.delete(input.subscriptionId);
    }
  } catch (err) {
    // Allow a later retry in this isolate if the send threw before Meta
    // accepted the event (event_id still dedupes on Meta's side).
    sentSubscriptionIds.delete(input.subscriptionId);
    console.error("meta CAPI StartTrial: unexpected error:", err);
  }
}

export { clientHintsFromRequest };
