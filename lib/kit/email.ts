import { Resend } from "resend";
import { createAdminClient } from "@/lib/supabase/admin";
import { getKitSetting } from "@/lib/kit/settings";
import { kitConfig } from "@/kit.config";

let emailConfirmedKnown = false;

export function emailSenderReady(): boolean {
  return (process.env.RESEND_API_KEY ?? "").trim() !== "";
}

export async function emailConfirmed(): Promise<boolean> {
  if (emailConfirmedKnown) return true;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("kit_settings")
      .select("key")
      .eq("key", "email_confirmed_at")
      .maybeSingle();
    if (error) return true;
    if (data) {
      emailConfirmedKnown = true;
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

async function senderAddresses(): Promise<string[]> {
  const addresses: string[] = [];
  const add = (value: string) => {
    const trimmed = value.trim();
    if (trimmed && !addresses.includes(trimmed)) addresses.push(trimmed);
  };

  const configured = process.env.KIT_EMAIL_FROM;
  if (typeof configured === "string" && configured.trim()) {
    add(configured);
  }

  const stored = await getKitSetting("email_from");
  if (stored) add(stored);

  const apiKey = (process.env.RESEND_API_KEY ?? "").trim();
  if (apiKey) {
    try {
      const resend = new Resend(apiKey);
      const listed = await resend.domains.list();
      if (listed.error || !listed.data) {
        // If the call fails, skip this step.
      } else {
        for (const domain of listed.data.data) {
          if (domain.status === "verified" && domain.name) {
            add(`no-reply@${domain.name}`);
          }
        }
      }
    } catch {
      // If the call fails, skip this step.
    }
  }

  const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (typeof productionHost === "string" && productionHost.trim()) {
    const host = productionHost.trim().replace(/^www\./, "");
    if (host && !host.endsWith(".vercel.app")) {
      add(`no-reply@${host}`);
    }
  }

  add("onboarding@resend.dev");
  return addresses;
}

async function storeEmailFrom(address: string): Promise<void> {
  const admin = createAdminClient();
  await admin.from("kit_settings").upsert({
    key: "email_from",
    value: address,
    updated_at: new Date().toISOString(),
  });
}

export async function sendSignInCodeEmail(
  to: string,
  code: string,
): Promise<"sent" | "no_sender" | "failed"> {
  if (!emailSenderReady()) return "no_sender";
  const apiKey = (process.env.RESEND_API_KEY ?? "").trim();
  const resend = new Resend(apiKey);
  const fromAddresses = await senderAddresses();
  const stored = await getKitSetting("email_from");

  for (const from of fromAddresses) {
    try {
      const { error } = await resend.emails.send({
        from,
        to,
        subject: "Your sign-in code",
        text: `Your sign-in code is ${code}.`,
      });
      if (error) {
        console.error(error.name, error.statusCode);
        continue;
      }
      if (from !== "onboarding@resend.dev" && from !== stored) {
        await storeEmailFrom(from);
      }
      return "sent";
    } catch {
      continue;
    }
  }
  return "failed";
}

/**
 * KIT-027: sends one email of the site from the site's own sender, the
 * same way the sign-in code is sent: it tries the sender addresses in
 * order and remembers the first one that works. The sender shows the
 * site's name. Replies go to the site's contact address once the site has
 * set one.
 */
export async function sendSiteEmail(message: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<{ ok: true; messageId: string } | { ok: false; reason: string }> {
  if (!emailSenderReady()) return { ok: false, reason: "RESEND_API_KEY is not set" };
  const apiKey = (process.env.RESEND_API_KEY ?? "").trim();
  const resend = new Resend(apiKey);
  const fromAddresses = await senderAddresses();
  const stored = await getKitSetting("email_from");
  const displayName = kitConfig.siteName.replace(/["<>]/g, "").trim();
  const replyTo = kitConfig.supportEmail.trim();
  const useReplyTo = replyTo !== "" && !replyTo.endsWith("@example.com");

  let lastReason = "No sender address worked";
  for (const address of fromAddresses) {
    try {
      const { data, error } = await resend.emails.send({
        from: displayName ? `${displayName} <${address}>` : address,
        to: message.to,
        ...(useReplyTo ? { replyTo } : {}),
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      });
      if (error) {
        lastReason = error.message || "Resend send failed";
        continue;
      }
      if (address !== "onboarding@resend.dev" && address !== stored) {
        await storeEmailFrom(address);
      }
      return { ok: true, messageId: data?.id ?? "" };
    } catch (err) {
      lastReason = err instanceof Error ? err.message : "Resend send failed";
      continue;
    }
  }
  return { ok: false, reason: lastReason };
}

export async function sendSignInCode(
  email: string,
): Promise<"sent" | "cooldown" | "no_sender" | "no_account" | "failed"> {
  if (!emailSenderReady()) return "no_sender";

  const admin = createAdminClient();
  const { data: customer, error: customerError } = await admin
    .from("customers")
    .select("id")
    .eq("email", email)
    .maybeSingle();
  if (customerError) return "failed";
  if (!customer) return "no_account";

  const { data: prior, error: priorError } = await admin
    .from("kit_email_codes")
    .select("sent_at")
    .eq("customer_id", customer.id)
    .maybeSingle();
  if (priorError) return "failed";
  if (prior?.sent_at) {
    const sentAt = new Date(prior.sent_at).getTime();
    if (Number.isFinite(sentAt) && Date.now() - sentAt < 60_000) {
      return "cooldown";
    }
  }

  const link = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  const code = link.data?.properties?.email_otp;
  if (link.error || !code) return "failed";

  const sent = await sendSignInCodeEmail(email, code);
  if (sent !== "sent") return sent;

  // KIT-035: the code is in the inbox by now and works, so a failed write
  // of the time it was sent is not a failed send. That row only spaces out
  // the next request.
  const written = await admin.from("kit_email_codes").upsert({
    customer_id: customer.id,
    sent_at: new Date().toISOString(),
  });
  if (written.error) console.error("kit_email_codes: sent_at not saved");
  return "sent";
}
