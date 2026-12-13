import { redirect } from "next/navigation";
import { isCurrentUserAdmin } from "@/lib/admin/guard";
import { emailConfirmed, emailSenderReady } from "@/lib/kit/email";
import { getCurrentMemberInfo } from "@/lib/members/current-member";
import MembersNav from "@/app/members/members-nav";

// ADMIN-REDESIGN item 1: mirrors app/members/layout.tsx's structure
// exactly (same data-theme="dark" + bg-page wrapper, same <MembersNav />
// as the first child) so /admin gets the identical dark theme and
// header the members area has, for free — every admin component already
// builds on the same semantic tokens (bg-page/text-ink/bg-surface/etc.),
// so nothing in app/admin/page.tsx or dashboard-sections.tsx needed a
// color change for this to work; only this wrapper was missing.
//
// /admin doesn't render inside app/members/layout.tsx (they're sibling
// route trees, not nested — see ADMIN-RECON), so it needs its own copy of
// this shell rather than inheriting one. The actual admin/not-admin GATE
// is still requireAdmin() inside app/admin/page.tsx itself, same as
// before this file existed — this layout only supplies the shell and the
// nav's own isAdmin flag (item 3), it doesn't redirect anyone.
//
// NAV-STICKY: `pt-[var(--nav-h)]` here is /admin's own copy of the same
// offset app/members/layout.tsx adds, reading the same shared CSS
// variable (app/globals.css) rather than a hardcoded number — see that
// file's comment and members-nav.tsx's own header comment.
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // NAV-DROPDOWN item 4: same name/email fetch as app/members/layout.tsx,
  // since /admin renders its own copy of MembersNav rather than
  // inheriting one — see this file's own header comment above.
  const [isAdmin, memberInfo] = await Promise.all([
    isCurrentUserAdmin(),
    getCurrentMemberInfo(),
  ]);
  if (isAdmin && emailSenderReady() && !(await emailConfirmed())) redirect("/setup/email");

  return (
    <div data-theme="dark" data-admin className="flex flex-1 flex-col bg-page">
      <MembersNav isAdmin={isAdmin} name={memberInfo?.name ?? null} email={memberInfo?.email ?? ""} />
      <div className="flex flex-1 flex-col pt-[var(--nav-h)]">{children}</div>
    </div>
  );
}
