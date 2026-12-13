"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { AdminSection } from "./admin-header";

const NAV: { section: AdminSection; href: string; label: string }[] = [
  { section: "dashboard", href: "/admin", label: "Dashboard" },
  { section: "members", href: "/admin/members", label: "Members" },
  { section: "ads", href: "/admin/ads", label: "Advertising" },
  { section: "offer-flows", href: "/admin/offer-flows", label: "Offer Flows" },
  { section: "split-tests", href: "/admin/split-tests", label: "Split Tests" },
];

const PRESERVED = ["period", "from", "to", "data", "include_test"] as const;

export default function AdminSectionNav({ section }: { section: AdminSection }) {
  const searchParams = useSearchParams();

  function hrefFor(path: string) {
    const params = new URLSearchParams();
    const period = searchParams.get("period");
    const onSplitTests = path.startsWith("/admin/split-tests");
    for (const key of PRESERVED) {
      const value = searchParams.get(key);
      if (!value) continue;
      // "Since test start" only exists on Split Tests. Carry it between
      // those pages; drop it elsewhere so Dashboard/Ads/Events fall
      // back to Last 30 days instead of showing 30d with a leftover URL.
      if (!onSplitTests && period === "since_start") {
        if (key === "period" || key === "from" || key === "to") continue;
      }
      params.set(key, value);
    }
    const query = params.toString();
    return query ? `${path}?${query}` : path;
  }

  return (
    <nav
      aria-label="Admin sections"
      className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-border pb-px"
    >
      {NAV.map((item) => {
        const active = item.section === section;
        return (
          <Link
            key={item.section}
            href={hrefFor(item.href)}
            aria-current={active ? "page" : undefined}
            className={
              active
                ? "-mb-px border-b-2 border-ink pb-1.5 text-[15px] font-semibold text-ink"
                : "pb-1.5 text-[15px] font-medium text-muted transition-colors hover:text-ink"
            }
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
