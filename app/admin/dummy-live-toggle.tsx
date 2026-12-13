"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  writeAdminDataModeCookie,
  type AdminDataMode,
} from "@/lib/admin/data-mode";

// A small two-state pill — sets both the URL (?data=) and the admin-only
// cookie so Dummy/Live survives navigation across /admin pages. Not
// `accent`: this is a mode switch, not a commit action, so the active
// segment gets the same raised-neutral treatment every other
// selected-but-not-a-CTA control on this app uses (see design.mdc's
// "Orange = CTA only").
export default function DummyLiveToggle({ mode }: { mode: AdminDataMode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function setMode(next: AdminDataMode) {
    writeAdminDataModeCookie(next);
    const params = new URLSearchParams(searchParams.toString());
    if (next === "live") {
      params.delete("data");
    } else {
      params.set("data", next);
    }
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  return (
    <div
      role="radiogroup"
      aria-label="Data source"
      className="inline-flex overflow-hidden rounded-full border border-border text-sm font-semibold"
    >
      {(["live", "dummy"] as const).map((value) => {
        const isActive = mode === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={isActive}
            onClick={() => setMode(value)}
            className={`min-h-9 cursor-pointer px-[18px] py-2 capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              isActive ? "bg-ink text-page" : "bg-transparent text-muted hover:text-ink"
            }`}
          >
            {value}
          </button>
        );
      })}
    </div>
  );
}
