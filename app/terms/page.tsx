import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { kitConfig } from "@/kit.config";
import { FIRE_APP_TRIAL_DAYS } from "@/lib/checkout/config";
import { sellingPageMayShow } from "@/lib/kit/selling-look";
import { sellingHref } from "@/lib/kit/selling-href";
import LegalPage, { LegalSection } from "@/components/legal-page";

// KIT-025 (J44, J45): the Terms as a generic template. The business, its
// address and its contact address come from kit.config.ts. The text is a
// starting point: the site's owner is responsible for what their own
// Terms say.

export const metadata: Metadata = {
  title: "Terms of Service",
  description: `Terms of Service for ${kitConfig.siteName}.`,
};

const linkClass = "text-link underline underline-offset-2";

export default async function TermsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await sellingPageMayShow(await searchParams))) redirect("/");
  const { siteName, businessName, businessAddress, supportEmail, monthlyPlan } =
    kitConfig;
  return (
    <LegalPage title="Terms of Service">
      <LegalSection title="Who we are">
        <p>
          These Terms of Service (&quot;Terms&quot;) govern your use of this
          website and the products and services we offer on it (together,
          the &quot;Service&quot;).
        </p>
        <p>
          The Service is operated by <strong>{businessName}</strong>, trading
          as <strong>{siteName}</strong> (&quot;we,&quot; &quot;us,&quot; or
          &quot;our&quot;). Our address is {businessAddress}.
        </p>
        <p>
          Questions:{" "}
          <a href={`mailto:${supportEmail}`} className={linkClass}>
            {supportEmail}
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection title="The products">
        <p>
          We offer digital products, such as video courses, guides and
          downloads
          {monthlyPlan ? ", and a monthly plan that renews until you cancel" : ""}
          . The price shown at checkout is the price you agree to pay.
          Digital products are delivered through your members account after
          purchase.
        </p>
      </LegalSection>

      <LegalSection title="License to digital content">
        <p>
          When you buy a digital product, we grant you a personal,
          non-exclusive, non-transferable license to access and use that
          content for your own use.
        </p>
        <p>
          You may not copy, share, resell, redistribute, publicly perform,
          publish, or otherwise make our content available to others, or use
          it to create a competing product or service. Access may be revoked
          if you breach these Terms.
        </p>
      </LegalSection>

      <LegalSection title="Accounts">
        <p>
          To access the members area you need an account. An account is made
          for the email address you give when you order. You agree to
          provide accurate information and to keep access to your account
          secure. One person, one account: accounts are not transferable.
        </p>
        <p>
          We may suspend or terminate accounts that abuse the Service,
          violate these Terms, or create risk for us or other members.
        </p>
      </LegalSection>

      {monthlyPlan ? (
        <LegalSection title="Monthly plan">
          <p>
            The monthly plan starts with a {FIRE_APP_TRIAL_DAYS}-day free
            trial. Unless you cancel before the trial ends, the plan renews
            every month at the price shown at checkout and continues until
            you cancel.
          </p>
          <p>
            You can cancel at any time from your account page. Cancellation
            takes effect at the end of the current billing period or trial.
            You keep access until that date, and you are not charged for any
            period after it.
          </p>
        </LegalSection>
      ) : null}

      <LegalSection title="Payment">
        <p>
          Payments are processed by Stripe. By purchasing, you authorize the
          charge to your payment method for the amounts shown at checkout
          {monthlyPlan
            ? ", and for a monthly plan, for its renewals until you cancel"
            : ""}
          . If you accept a further offer right after your purchase, it is
          charged to the same payment method. We do not store your full card
          number on our servers.
        </p>
      </LegalSection>

      <LegalSection title="Refunds">
        <p>
          Our refund terms are set out in the{" "}
          <Link href={sellingHref("/refund-policy")} className={linkClass}>
            Refund Policy
          </Link>
          . In short: our digital products carry a 30-day money-back
          guarantee.
        </p>
      </LegalSection>

      <LegalSection title="Acceptable use">
        <p>You agree not to:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>Use the Service for any unlawful purpose</li>
          <li>
            Attempt to access another member&apos;s account or data without
            permission
          </li>
          <li>
            Reverse engineer, scrape, or overload the Service in a way that
            harms its operation
          </li>
          <li>Share your login or redistribute purchased content</li>
        </ul>
      </LegalSection>

      <LegalSection title="Intellectual property">
        <p>
          All content on the Service, including videos, text, graphics,
          logos, software and the {siteName} name, is owned by us or our
          licensors and is protected by applicable intellectual property
          laws. Except for the limited license above, no rights are granted
          to you.
        </p>
      </LegalSection>

      <LegalSection title="Disclaimer of warranties">
        <p>
          The Service and our digital products are provided on an &quot;as
          is&quot; and &quot;as available&quot; basis. To the fullest extent
          permitted by law, we disclaim warranties of merchantability,
          fitness for a particular purpose, and non-infringement. We do not
          guarantee that the Service will be uninterrupted or error-free, or
          that the results of following our training will meet your
          expectations. Results depend on your own situation and effort.
        </p>
        <p>
          Nothing in these Terms limits any non-waivable rights you may have
          as a consumer under applicable law.
        </p>
      </LegalSection>

      <LegalSection title="Limitation of liability">
        <p>
          To the fullest extent permitted by law, {businessName} and its
          directors, officers, and agents will not be liable for any
          indirect, incidental, special, consequential, or punitive damages,
          or any loss of profits, data, or goodwill, arising from your use
          of the Service.
        </p>
        <p>
          Our total liability for any claim relating to the Service will not
          exceed the amount you paid us for the product giving rise to the
          claim in the twelve months before the claim arose.
        </p>
      </LegalSection>

      <LegalSection title="Changes to these Terms">
        <p>
          We may update these Terms from time to time. The &quot;Last
          updated&quot; date at the top of this page will change when we do.
          For material changes we will take reasonable steps to notify you,
          for example by email or a notice in the members area. Continued use
          of the Service after changes take effect means you accept the
          updated Terms.
        </p>
      </LegalSection>

      <LegalSection title="Governing law">
        <p>
          These Terms are governed by the laws of the place where{" "}
          {businessName} is established. Subject to any mandatory consumer
          protections that apply where you live, the courts of that place
          have jurisdiction over disputes arising from these Terms or the
          Service.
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
      </LegalSection>
    </LegalPage>
  );
}
