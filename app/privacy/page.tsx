import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { kitConfig } from "@/kit.config";
import { sellingPageMayShow } from "@/lib/kit/selling-look";
import LegalPage, { LegalSection } from "@/components/legal-page";

// KIT-025 (J44, J45): the Privacy Policy as a generic template. It
// describes what this site's code does: accounts, orders, the site's own
// statistics, email, and the measuring of ads. The business and its
// contact details come from kit.config.ts. The text is a starting point:
// the site's owner is responsible for what their own policy says.

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `How ${kitConfig.siteName} collects, uses, and protects your personal information.`,
};

const linkClass = "text-link underline underline-offset-2";

export default async function PrivacyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await sellingPageMayShow(await searchParams))) redirect("/");
  const { siteName, businessName, businessAddress, supportEmail } = kitConfig;
  return (
    <LegalPage title="Privacy Policy">
      <LegalSection title="Who we are">
        <p>
          This Privacy Policy explains how <strong>{businessName}</strong>,
          trading as <strong>{siteName}</strong> (&quot;we,&quot;
          &quot;us,&quot; or &quot;our&quot;), collects and uses information
          when you visit this website or use our products and services.
        </p>
        <p>Address: {businessAddress}.</p>
        <p>
          Contact:{" "}
          <a href={`mailto:${supportEmail}`} className={linkClass}>
            {supportEmail}
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection title="Information we collect">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Account information.</strong> When you order or sign in,
            we receive your email address and, where provided, your name.
          </li>
          <li>
            <strong>Purchase information.</strong> When you buy a product,
            Stripe processes the payment. We store order records linked to
            your account (product, amount, status). We do not store your
            full card number.
          </li>
          <li>
            <strong>Usage and attribution.</strong> We keep our own
            statistics to understand how people move through our site: a
            visitor identifier cookie, the campaign details in the link you
            arrived by, and events such as page views and the steps of a
            purchase.
          </li>
          <li>
            <strong>Support communications.</strong> If you email us, we
            keep the content of that conversation so we can help you.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="Why we collect it">
        <ul className="list-disc space-y-2 pl-5">
          <li>To create and secure your account</li>
          <li>To deliver the products you purchase</li>
          <li>To process payments and prevent fraud</li>
          <li>To send you your login, your receipt and messages about your order</li>
          <li>To measure and improve our marketing and our site</li>
          <li>To respond to support requests and meet legal obligations</li>
        </ul>
      </LegalSection>

      <LegalSection title="Who we share it with">
        <p>
          We share personal information with service providers who help us
          run the Service. We do not sell your data. Our providers include:
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Stripe</strong>: payment processing
          </li>
          <li>
            <strong>Supabase</strong>: sign-in and database hosting
          </li>
          <li>
            <strong>Vercel</strong>: website hosting and delivery
          </li>
          <li>
            <strong>Resend</strong>: sending our emails
          </li>
          <li>
            <strong>Google</strong>: if you choose to sign in with Google
          </li>
          <li>
            <strong>Meta</strong>: when we advertise on Facebook or
            Instagram, we may use Meta&apos;s pixel and conversion tools to
            measure our ads, which share events such as a visit or a
            purchase with Meta
          </li>
        </ul>
        <p>
          These providers process data on our instructions and under their
          own privacy and security practices. We may also disclose
          information if required by law or to protect rights, safety, or
          the integrity of the Service.
        </p>
      </LegalSection>

      <LegalSection title="Cookies">
        <p>
          We use our own cookies and similar storage to keep you signed in
          and to remember a visitor id and the campaign you arrived by for
          our statistics. When we measure advertising with Meta&apos;s
          tools, Meta may set its own cookies.
        </p>
        <p>
          You can control cookies through your browser settings. Blocking
          some cookies may affect sign-in or other features.
        </p>
      </LegalSection>

      <LegalSection title="Data retention">
        <p>
          We keep account and purchase records for as long as your account
          is active and as needed for accounting, disputes, and legal
          compliance. Our statistics are kept for business analysis. Support
          emails are kept as long as reasonably needed to resolve your
          request and maintain records.
        </p>
      </LegalSection>

      <LegalSection title="Your rights">
        <p>
          Depending on where you live, you may have rights to access,
          correct, or delete personal information we hold about you, or to
          object to certain processing. To make a request, email{" "}
          <a href={`mailto:${supportEmail}`} className={linkClass}>
            {supportEmail}
          </a>
          . We will respond within a reasonable time. You can also ask us to
          close your account.
        </p>
      </LegalSection>

      <LegalSection title="Children">
        <p>
          The Service is not directed at children under 18. We do not
          knowingly collect personal information from anyone under 18. If
          you believe a child has provided us information, contact us and we
          will take appropriate steps to delete it.
        </p>
      </LegalSection>

      <LegalSection title="International transfers">
        <p>
          Our service providers may process data in countries other than
          yours. By using the Service, you understand that your information
          may be transferred to and processed in places that may have
          different data-protection laws than your home country.
        </p>
      </LegalSection>

      <LegalSection title="Changes to this policy">
        <p>
          We may update this Privacy Policy from time to time. The
          &quot;Last updated&quot; date at the top of this page will change
          when we do. If changes are material, we will take reasonable steps
          to notify you.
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
