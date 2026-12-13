import type { Viewport } from "next";
import { redirect } from "next/navigation";
import { isCurrentUserAdmin } from "@/lib/admin/guard";
import { emailConfirmed, emailSenderReady } from "@/lib/kit/email";
import { getCurrentMemberInfo } from "@/lib/members/current-member";
import MembersNav from "./members-nav";

export const viewport: Viewport = {
  interactiveWidget: "resizes-content",
};

// Wraps every /members page (dashboard, account, each delivery page) in
// one persistent nav. Auth is still enforced by each individual page, not
// here.
//
// data-theme="dark" is the ENTIRE dark-theme switch (T1): every token in
// app/globals.css's `[data-theme="dark"]` block re-points itself for this
// element and everything inside it, so every /members page, including
// every Fire App route nested under here, renders dark automatically —
// no per-page or per-component color edits. The public funnel never
// renders inside this element, so it never sees this attribute and stays
// on the plain `:root` (light) values untouched.
//
// ADMIN-REDESIGN item 3: `isCurrentUserAdmin()` is the existing
// non-redirecting boolean check (lib/admin/guard.ts) — this layout only
// needs a yes/no to decide whether MembersNav renders its Admin link, not
// the full requireAdmin() redirect behavior, which would incorrectly
// bounce every non-admin member out of /members entirely. Fetched once
// here (this layout wraps every /members page, so every page gets it for
// free) rather than in each page — app/admin/layout.tsx fetches the same
// thing separately for its own nav, since /admin doesn't render inside
// this layout.
//
// NAV-DROPDOWN item 4: `getCurrentMemberInfo()` (name + email) is fetched
// the same way, in parallel with the admin check — two independent
// `customers` reads rather than one combined query, since `isAdmin` was
// already its own standalone helper reused by other callers (see its own
// file) that this task shouldn't reshape.
//
// NAV-STICKY: `MembersNav` is now `position: fixed` (see its own file),
// out of normal flow — `pt-[var(--nav-h)]` below puts that flow space
// back for every ordinary page's content, reading the same shared
// `--nav-h` variable (app/globals.css) the nav's own height and the pour
// session app-shell's explicit `calc()` both read, rather than a
// hardcoded copy of its own.
export default async function MembersLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isAdmin, memberInfo] = await Promise.all([
    isCurrentUserAdmin(),
    getCurrentMemberInfo(),
  ]);
  if (isAdmin && emailSenderReady() && !(await emailConfirmed())) redirect("/setup/email");

  return (
    <div data-theme="dark" className="flex flex-1 flex-col bg-page">
      <MembersNav isAdmin={isAdmin} name={memberInfo?.name ?? null} email={memberInfo?.email ?? ""} />
      <div className="flex flex-1 flex-col pt-[var(--nav-h)]">{children}</div>
    </div>
  );
}
