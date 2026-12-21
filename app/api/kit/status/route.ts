import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getKitSetting, stripeMode } from "@/lib/kit/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The same mark scripts/kit-stripe-setup.mjs keeps (accountMark). */
function accountMark(mode: "test" | "live", publishableKey: string | undefined): string {
  const key = typeof publishableKey === "string" ? publishableKey.trim() : "";
  if (key.length === 0) return mode;
  return `${mode}:${createHash("sha256").update(key).digest("hex").slice(0, 16)}`;
}

/**
 * KIT-039: where the site stands with payments. It says whether the site is on
 * a Stripe test account or on its owner's own account, and whether its
 * products and its webhook are in place there. No secret and nothing about a
 * customer is in it: the publishable key on every page already says the mode.
 *
 * KIT-042: `site_kit` is 2 from the version whose checkout takes no payment
 * without the buyer's email (KIT-040, KIT-041). A site that answers 1 has the
 * checkout from before that.
 */
export async function GET() {
  const mode = stripeMode();
  if (mode == null) {
    return NextResponse.json({ site_kit: 2, payments: "none", products: "not ready", webhook: "not ready" });
  }
  const mark = await getKitSetting("stripe_products_account");
  const secret =
    process.env.STRIPE_WEBHOOK_SECRET || (await getKitSetting(`stripe_webhook_secret_${mode}`));
  return NextResponse.json({
    site_kit: 2,
    payments: mode,
    products:
      mark === accountMark(mode, process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) ? "ready" : "not ready",
    webhook: secret ? "ready" : "not ready",
  });
}
