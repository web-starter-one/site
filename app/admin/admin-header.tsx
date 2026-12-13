import type { ReactNode } from "react";
import type { AdminDataMode } from "@/lib/admin/data-mode";
import DummyLiveToggle from "./dummy-live-toggle";
import IncludeTestToggle from "./include-test-toggle";
import AdminSectionNav from "./admin-section-nav";

export type AdminSection = "dashboard" | "members" | "ads" | "offer-flows" | "split-tests";

/**
 * Shared admin page header — title + Live/Dummy, signed-in line, section nav.
 * Used by /admin, /admin/members, /admin/ads, /admin/split-tests, and the split-test detail.
 * Nav carries period / from / to so the selected range survives section switches.
 * Live/Dummy rides the kit_admin_data_mode cookie.
 */
export default function AdminHeader({
  title,
  section,
  mode,
  email,
  titleExtra,
  includeTest = false,
}: {
  title: string;
  section: AdminSection;
  mode: AdminDataMode;
  email: string;
  /** Optional control beside the H1 (e.g. split-tests index ⓘ). */
  titleExtra?: ReactNode;
  includeTest?: boolean;
}) {
  return (
    <header className="mb-6">
      <div className="flex items-center justify-between gap-3.5">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1 className="text-[32px] leading-tight text-ink sm:text-[40px]">
            {title}
          </h1>
          {titleExtra}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <DummyLiveToggle mode={mode} />
          <IncludeTestToggle includeTest={includeTest} mode={mode} />
        </div>
      </div>

      <p className="mt-2 text-[14.5px] text-muted">Signed in as {email}</p>

      <AdminSectionNav section={section} />
    </header>
  );
}
