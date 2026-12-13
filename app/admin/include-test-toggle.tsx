"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { writeAdminIncludeTestCookie } from "@/lib/admin/include-test";
import type { AdminDataMode } from "@/lib/admin/data-mode";

export default function IncludeTestToggle({
  includeTest,
  mode,
}: {
  includeTest: boolean;
  mode: AdminDataMode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const disabled = mode === "dummy";

  function setIncludeTest(next: boolean) {
    if (disabled) return;
    writeAdminIncludeTestCookie(next);
    const params = new URLSearchParams(searchParams.toString());
    if (next) {
      params.set("include_test", "1");
    } else {
      params.delete("include_test");
    }
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={includeTest && !disabled}
      aria-disabled={disabled}
      disabled={disabled}
      onClick={() => setIncludeTest(!includeTest)}
      className={`min-h-11 cursor-pointer rounded-full border border-border px-[18px] py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 ${
        includeTest && !disabled
          ? "bg-ink text-page"
          : "bg-transparent text-muted hover:text-ink disabled:hover:text-muted"
      }`}
    >
      Include test data
    </button>
  );
}
