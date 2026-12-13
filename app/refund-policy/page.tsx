import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { kitConfig } from "@/kit.config";
import { FIRE_APP_TRIAL_DAYS } from "@/lib/checkout/config";
import { sellingPageMayShow } from "@/lib/kit/selling-look";
import { sellingHref } from "@/lib/kit/selling-href";
import LegalPage, { LegalSection } from "@/components/legal-page";

// KIT-025 (J44, J45): the Refund Policy as a generic template. It states
// the 30-day money-back guarantee the selling pages promise. The business
// and its contact details come from kit.config.ts. The text is a starting
// point: the site's owner is responsible for what their own policy says.

export const metadata: Metadata = {
  title: "Refund Policy",
  description: `The 30-day money-back guarantee on ${kitConfig.siteName} products.`,
};

const linkClass = "text-link underline underline-offset-2";

export default async function RefundPolicyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await sellingPageMayShow(await searchParams))) redirect("/");
  const { siteName, businessName, businessAddress, supportEmail, monthlyPlan } =
    kitConfig;
  return (
    <LegalPage title="Refund Policy">
      <LegalSection title="Who this applies to">
        <p>
          This Refund Policy applies to purchases from{" "}
          <strong>{businessName}</strong>, trading as{" "}
          <strong>{siteName}</strong>, on this website.
        </p>
        <p>
          Questions or refund requests:{" "}
          <a href={`mailto:${supportEmail}`} className={linkClass}>
            {supportEmail}
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection title="30-day money-back guarantee">
        <p>Our digital products come with a simple guarantee:</p>
        <p>
          Email{" "}
          <a href={`mailto:${supportEmail}`} className={linkClass}>
            {supportEmail}
          </a>{" "}
          within <strong>30 days of purchase</strong> and we will refund you
          in full. You do not have to give a reason.
        </p>
        <p>
          Include the email address you used at checkout so we can find your
          order quickly.
        </p>
      </LegalSection>

      {monthlyPlan ? (
        <LegalSection title="Monthly plan">
          <p>
            The monthly plan starts with a{" "}
            <strong>{FIRE_APP_TRIAL_DAYS}-day free trial</strong>. You can
            cancel at any time during the trial before you are charged.
          </p>
          <p>
            After the trial, the plan bills monthly. You can cancel at any
            time from your{" "}
            <Link href="/members/account" className={linkClass}>
              account page
            </Link>
            . Cancellation takes effect at the end of the current billing
            period. You keep access until then, and you are not charged
            again.
          </p>
          <p>
            A free trial is not charged, so there is nothing to refund for a
            trial you cancel before billing starts. If you believe you were
            charged in error after canceling, email us and we will sort it
            out.
          </p>
        </LegalSection>
      ) : null}

      <LegalSection title="How refunds are paid">
        <p>
          Approved refunds are paid back to the original payment method
          through Stripe. Banks and card issuers typically show the refund
          within <strong>5 to 10 business days</strong>, though timing can
          vary by provider.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          {businessName} (trading as {siteName})
          <br />
          {businessAddress}
          <br />
          <a href={`mailto:${supportEmail}`} className={linkClass}>
            {supportEmail}
          </a>
        </p>
        <p>
          See also our{" "}
          <Link href={sellingHref("/terms")} className={linkClass}>
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link href={sellingHref("/privacy")} className={linkClass}>
            Privacy Policy
          </Link>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
