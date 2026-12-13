import { createAdminClient } from "@/lib/supabase/admin";
import { recordEvent } from "@/lib/tracking/record";
import { renderWelcomeEmail } from "@/lib/email/welcome-email";
import { sendSiteEmail } from "@/lib/kit/email";

type SendWelcomeOptions = {
  toEmail: string;
  customerId: string | null;
  visitorId: string;
  claim: boolean;
};

async function logWelcomeEvent(
  eventName: "email_sent" | "email_failed",
  input: {
    visitorId: string;
    customerId: string | null;
    metadata: Record<string, unknown>;
  }
) {
  const admin = createAdminClient();
  await recordEvent(admin, {
    eventName,
    visitorId: input.visitorId,
    customerId: input.customerId,
    metadata: input.metadata,
  });
}

async function deliverWelcomeEmail(toEmail: string): Promise<
  { ok: true; messageId: string } | { ok: false; reason: string }
> {
  // KIT-027: the site's own sender, the one its sign-in codes use.
  const { subject, html, text } = renderWelcomeEmail(toEmail);
  const sent = await sendSiteEmail({ to: toEmail, subject, html, text });
  if (!sent.ok) return sent;
  if (!sent.messageId) {
    return { ok: false, reason: "Resend returned no message id" };
  }
  return { ok: true, messageId: sent.messageId };
}

/**
 * Send the welcome email. When claim is true, atomically sets
 * customers.welcome_email_sent_at so only one send happens per customer.
 * Releases the claim if the send fails so a later trigger can retry.
 * Never throws.
 */
export async function sendWelcomeEmail(options: SendWelcomeOptions): Promise<boolean> {
  const toEmail = options.toEmail.trim();
  if (!toEmail) return false;

  const admin = createAdminClient();
  let claimedAt: string | null = null;

  try {
    if (options.claim) {
      if (!options.customerId) return false;
      claimedAt = new Date().toISOString();
      const { data: claimed, error: claimError } = await admin
        .from("customers")
        .update({ welcome_email_sent_at: claimedAt })
        .eq("id", options.customerId)
        .is("welcome_email_sent_at", null)
        .select("id, email")
        .maybeSingle();

      if (claimError) {
        console.error(
          "welcome email: claim failed:",
          claimError.message
        );
        await logWelcomeEvent("email_failed", {
          visitorId: options.visitorId,
          customerId: options.customerId,
          metadata: {
            email_type: "welcome",
            reason: claimError.message,
          },
        });
        return false;
      }
      if (!claimed) {
        return false;
      }
    }

    const result = await deliverWelcomeEmail(toEmail);
    if (!result.ok) {
      if (options.claim && options.customerId && claimedAt) {
        await admin
          .from("customers")
          .update({ welcome_email_sent_at: null })
          .eq("id", options.customerId)
          .eq("welcome_email_sent_at", claimedAt);
      }
      await logWelcomeEvent("email_failed", {
        visitorId: options.visitorId,
        customerId: options.customerId,
        metadata: {
          email_type: "welcome",
          reason: result.reason,
        },
      });
      return false;
    }

    await logWelcomeEvent("email_sent", {
      visitorId: options.visitorId,
      customerId: options.customerId,
      metadata: {
        email_type: "welcome",
        resend_message_id: result.messageId,
      },
    });
    return true;
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Unknown error";
    console.error("welcome email: unexpected error:", err);
    if (options.claim && options.customerId && claimedAt) {
      await admin
        .from("customers")
        .update({ welcome_email_sent_at: null })
        .eq("id", options.customerId)
        .eq("welcome_email_sent_at", claimedAt);
    }
    await logWelcomeEvent("email_failed", {
      visitorId: options.visitorId,
      customerId: options.customerId,
      metadata: {
        email_type: "welcome",
        reason,
      },
    });
    return false;
  }
}

/**
 * First completed order for this checkout session: send welcome once per
 * customer. No-op when there is no succeeded purchase yet.
 */
export async function sendWelcomeEmailForCheckoutSession(
  checkoutSessionId: string
): Promise<void> {
  if (!checkoutSessionId) return;

  const admin = createAdminClient();
  const { data: purchase } = await admin
    .from("purchases")
    .select("customer_id")
    .eq("stripe_checkout_session_id", checkoutSessionId)
    .eq("status", "succeeded")
    .not("customer_id", "is", null)
    .limit(1)
    .maybeSingle();

  const customerId = (purchase?.customer_id as string | null) ?? null;
  if (!customerId) return;

  const { data: customer } = await admin
    .from("customers")
    .select("id, email, welcome_email_sent_at")
    .eq("id", customerId)
    .maybeSingle();

  if (!customer?.email) return;
  if (customer.welcome_email_sent_at) return;

  await sendWelcomeEmail({
    toEmail: customer.email as string,
    customerId,
    visitorId: customerId,
    claim: true,
  });
}

export async function sendWelcomeEmailTest(toEmail: string, customerId: string) {
  return sendWelcomeEmail({
    toEmail,
    customerId,
    visitorId: customerId,
    claim: false,
  });
}
