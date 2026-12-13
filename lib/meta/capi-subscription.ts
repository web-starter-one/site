import { createAdminClient } from "@/lib/supabase/admin";
import { getSiteOrigin, sendCapiEvents } from "@/lib/meta/capi";

/**
 * Send Meta standard event Subscribe for a paid Stripe invoice.
 * Skips zero-value. Never throws. Uses invoice id as event_id for Meta dedupe.
 * Never sends renewals as Purchase.
 */
export async function sendMetaSubscribe(input: {
  invoiceId: string;
  customerId: string;
  amountPaidMinor: number;
  currency: string;
  /** Unix seconds or Date — invoice payment time. */
  eventTime: Date | number;
}): Promise<void> {
  if (!process.env.META_CAPI_ACCESS_TOKEN?.trim()) return;
  if (!input.invoiceId || !input.customerId) return;
  if (!input.amountPaidMinor || input.amountPaidMinor <= 0) return;

  try {
    const admin = createAdminClient();

    const { data: customer } = await admin
      .from("customers")
      .select("id, email, display_name")
      .eq("id", input.customerId)
      .maybeSingle();

    // Most recent checkout attribution for this buyer (fbp/fbc + stored IP/UA).
    const { data: attribution, error: attribError } = await admin
      .from("checkout_attribution")
      .select("fbp, fbc, fbclid, created_at, client_ip, client_user_agent")
      .eq("customer_id", input.customerId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const attrib =
      attribError || !attribution
        ? (
            await admin
              .from("checkout_attribution")
              .select("fbp, fbc, fbclid, created_at")
              .eq("customer_id", input.customerId)
              .order("created_at", { ascending: false })
              .limit(1)
              .maybeSingle()
          ).data
        : attribution;

    await sendCapiEvents([
      {
        eventName: "Subscribe",
        eventTime: input.eventTime,
        eventId: input.invoiceId,
        eventSourceUrl: `${getSiteOrigin()}/members/account`,
        userData: {
          email: customer?.email ?? null,
          customerId: input.customerId,
          displayName: customer?.display_name ?? null,
          fbp: attrib?.fbp ?? null,
          fbc: attrib?.fbc ?? null,
          fbclid: attrib?.fbclid ?? null,
          fbcCreationTime: attrib?.created_at ?? null,
          clientIpAddress:
            (attrib as { client_ip?: string | null } | null)?.client_ip ??
            null,
          clientUserAgent:
            (attrib as { client_user_agent?: string | null } | null)
              ?.client_user_agent ?? null,
        },
        customData: {
          value: input.amountPaidMinor / 100,
          currency: (input.currency || "usd").toUpperCase(),
        },
      },
    ]);
  } catch (err) {
    console.error("meta CAPI Subscribe: unexpected error:", err);
  }
}

/** Legacy alias for sendMetaSubscribe. */
export const sendMetaSubscriptionPayment = sendMetaSubscribe;
