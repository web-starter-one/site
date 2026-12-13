import Link from "next/link";
import type { ReactNode } from "react";
import { kitConfig } from "@/kit.config";
import SiteFooter from "@/components/site-footer";
import { sellingHref } from "@/lib/kit/selling-href";
import PageViewTracker from "@/lib/tracking/page-view-tracker";

// The day the text of the legal pages was last changed. A site owner sets
// it when they change the text.
const LAST_UPDATED = "December 12, 2026";

export default function LegalPage({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-page">
      <PageViewTracker />
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-3xl items-center px-4 sm:px-6">
          <Link
            href={sellingHref("/")}
            className="inline-flex items-center gap-2 text-ink transition-opacity hover:opacity-80"
          >
            <span className="text-base font-semibold tracking-wide">
              {kitConfig.siteName}
            </span>
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 sm:py-12">
        <h1 className="text-[32px] leading-tight text-ink">{title}</h1>
        <p className="mt-3 text-sm text-muted">
          Last updated: {LAST_UPDATED}
        </p>
        <div className="legal-prose mt-8 space-y-6 text-base leading-relaxed text-ink">
          {children}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

export function LegalSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-[20px] text-ink">{title}</h2>
      {children}
    </section>
  );
}
