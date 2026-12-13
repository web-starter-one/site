import { redirect } from "next/navigation";
import { kitConfig } from "@/kit.config";
import { after } from "next/server";
import { headers } from "next/headers";
import PageViewTracker from "@/lib/tracking/page-view-tracker";
import SiteFooter from "@/components/site-footer";
import ThankYouMembersLink from "./thank-you-members-link";
import { createClient } from "@/lib/supabase/server";
import { verifyUpsellContext } from "@/lib/upsell/context";
import { sellingPageMayShow } from "@/lib/kit/selling-look";
import {
  sendMetaPurchaseForSession,
  sweepAbandonedMetaPurchases,
} from "@/lib/meta/capi-purchase";
import { sendWelcomeEmailForCheckoutSession } from "@/lib/email/send-welcome";

export default async function ThankYouPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string; preview?: string }>;
}) {
  // KIT-025: while selling is off, the admin can still look at this page
  // with /thank-you?preview=1. Everyone else goes to the front.
  const params = await searchParams;
  if (!(await sellingPageMayShow(params))) redirect("/");
  // The look carries no purchase, so nothing below is sent or recorded.
  const sessionId = kitConfig.selling ? params.session_id : undefined;

  // Meta CAPI Purchase: verified paid session only. Runs after the
  // response so the page stays fast; idempotent with upsell-2 accept + cron.
  if (sessionId) {
    const supabase = await createClient();
    const { data: userData } = await supabase.auth.getUser();
    if (userData.user) {
      const context = await verifyUpsellContext(sessionId, userData.user.id);
      if (context) {
        const h = await headers();
        const clientIpAddress =
          h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          h.get("x-real-ip")?.trim() ||
          null;
        const clientUserAgent = h.get("user-agent");
        after(async () => {
          try {
            await sendMetaPurchaseForSession(context.checkoutSessionId, {
              clientIpAddress,
              clientUserAgent,
            });
            await sendWelcomeEmailForCheckoutSession(context.checkoutSessionId);
            await sweepAbandonedMetaPurchases();
          } catch (err) {
            console.error("meta CAPI Purchase (thank-you after): send failed:", err);
          }
        });
      }
    }
  }

  return (
    <div className="flex min-h-full flex-1 flex-col bg-page">
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center">
        <PageViewTracker />
        <span
          className="flex h-14 w-14 items-center justify-center rounded-full bg-success text-white"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 24 24"
            className="h-7 w-7"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 13l4 4L19 7" />
          </svg>
        </span>
        <h1 className="text-[28px] font-semibold leading-tight text-ink">
          Thank you. Your order is complete.
        </h1>
        <p className="max-w-md text-lg text-muted">
          Everything you ordered is waiting for you in your members area.
        </p>
        <ThankYouMembersLink />

        <div className="mt-6 w-full max-w-md rounded-xl border border-border bg-surface p-5 text-left">
          <h2 className="text-base font-semibold text-ink">What happens next</h2>
          <ol className="mt-3 space-y-3 text-base text-muted-strong">
            <li className="flex gap-3">
              <span className="font-semibold text-ink">1.</span>
              <span>Your receipt is on its way to your email.</span>
            </li>
            <li className="flex gap-3">
              <span className="font-semibold text-ink">2.</span>
              <span>Log in with the same email address you purchased with.</span>
            </li>
          </ol>
        </div>

        <p className="mt-2 max-w-md text-sm text-muted">
          If you have any questions, write to{" "}
          <a
            href={`mailto:${kitConfig.supportEmail}`}
            className="text-link underline underline-offset-2"
          >
            {kitConfig.supportEmail}
          </a>
          .
        </p>
      </div>
      <SiteFooter />
    </div>
  );
}
