"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/browser";
import { track } from "@/lib/tracking/track";

type SignOutButtonProps = {
  // "nav": compact, sized to sit inline with the other nav links.
  // "block": full-width solid secondary (surface-2 fill), account page.
  // "menu": full-width row matching the mobile nav panel's other rows
  // (solid bg-surface fill, no border — reads as a pill against that
  // sheet's own bg-surface-bar container, see members-nav.tsx/BAR-TONE)
  // — same shape, different context.
  // "dropdown" (NAV-DROPDOWN): the desktop avatar menu's own Sign out row
  // — transparent at rest (the dropdown card itself, not each row,
  // carries the surface fill), hover-only surface-2 lift, same rounded-
  // [2px] corners and left-aligned text as its Dashboard/Account/Admin
  // sibling <Link>s in nav-avatar-menu.tsx so all four rows read as one
  // consistent menu.
  variant?: "nav" | "block" | "menu" | "dropdown";
};

export default function SignOutButton({ variant = "nav" }: SignOutButtonProps) {
  const router = useRouter();
  const supabase = createClient();
  const [busy, setBusy] = useState(false);

  async function handleSignOut() {
    setBusy(true);
    try {
      track("account_signed_out");
    } catch {}
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const className =
    variant === "block"
      ? "inline-flex min-h-12 w-full cursor-pointer items-center justify-center rounded-[10px] bg-surface-2 px-5 py-3.5 font-semibold text-ink transition-colors hover:brightness-110 active:brightness-95 disabled:opacity-50 sm:w-auto"
      : variant === "menu"
        ? "flex min-h-11 w-full items-center rounded-[10px] bg-surface px-3 text-base font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-50"
        : variant === "dropdown"
          ? "flex min-h-11 w-full cursor-pointer items-center rounded-[2px] px-3 text-left text-sm font-medium text-ink transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
          : "flex h-11 items-center rounded-[10px] px-2.5 text-sm font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50 sm:px-3";

  return (
    <button type="button" onClick={handleSignOut} disabled={busy} className={className}>
      Sign out
    </button>
  );
}
