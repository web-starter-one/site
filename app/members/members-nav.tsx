"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Menu } from "lucide-react";
import { kitConfig } from "@/kit.config";
import NavMenuDrawer, {
  type NavMenuDrawerItem,
} from "@/components/nav-menu-drawer";
import { track } from "@/lib/tracking/track";
import NavAvatarMenu from "./nav-avatar-menu";
import SignOutButton from "./sign-out-button";

// Persistent top nav for every /members page (dashboard, account, each
// delivery page, the Fire App) — one row on mobile and up, per the design
// system's "minimal top bar" navigation pattern. No auth check here: every
// page under /members already redirects logged-out visitors to /login
// itself, so this nav only ever renders for a signed-in member.
//
// Below md, destinations collapse into a hamburger that opens the shared
// NavMenuDrawer under the bar. From md up, `NavAvatarMenu` renders instead
// and the hamburger never shows.
//
// `isAdmin` (ADMIN-REDESIGN item 2/3): both callers — app/members/layout.tsx
// and app/admin/layout.tsx — fetch this themselves (via the existing
// isCurrentUserAdmin() check) and pass it down; this component has no
// server access of its own (it's a client component) to check it itself.
// The Admin link is hardcoded into both destinations (NavAvatarMenu,
// mobile drawer items below) the same way Dashboard/Account already are.
//
// NAV-COLOR-FIX / BAR-TONE / NAV-TONE-2 / NAV-STICKY: see earlier revisions
// of this file and design.mdc. Bar fill is `surface-bar`, bottom border is
// `border-border-bar`, position is `fixed` with layouts padding via `--nav-h`.
// The drawer's open state never clears that bar border.
//
// NAV-DROPDOWN: desktop (md+) uses `NavAvatarMenu` only. Mobile hamburger +
// drawer are a separate path; do not fold desktop into this drawer.

export default function MembersNav({
  isAdmin = false,
  name = null,
  email = "",
}: {
  isAdmin?: boolean;
  name?: string | null;
  email?: string;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  const items = useMemo(() => {
    const next: NavMenuDrawerItem[] = [
      { href: "/members", label: "Dashboard" },
      { href: "/members/account", label: "Account" },
    ];
    if (isAdmin) {
      next.push({ href: "/admin", label: "Admin" });
      next.push({ href: "/admin/split-tests", label: "Split Tests" });
    }
    return next;
  }, [isAdmin]);

  return (
    <header
      className={`fixed inset-x-0 top-0 ${menuMounted ? "z-40" : "z-30"}`}
    >
      {/* Opaque bar above the sliding drawer so the panel can tuck behind it
          as one solid unit — no overflow clip chopping the bottom border. */}
      <div className="relative z-[2] flex h-[var(--nav-h)] items-center justify-between gap-2 border-b border-border-bar bg-surface-bar px-3 sm:px-6">
        <Link
          href="/members"
          className="flex min-w-0 items-center gap-2 font-heading text-base font-bold text-ink"
        >
          <span>{kitConfig.siteName}</span>
        </Link>

        <div className="hidden flex-shrink-0 md:block">
          <NavAvatarMenu name={name} email={email} isAdmin={isAdmin} />
        </div>

        <button
          ref={menuBtnRef}
          type="button"
          onClick={() => {
            setMenuOpen((prev) => {
              const next = !prev;
              if (next) {
                try {
                  track("members_nav_opened");
                } catch {}
              }
              return next;
            });
          }}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-[10px] text-ink transition-colors hover:bg-surface md:hidden"
        >
          <Menu className="h-6 w-6" aria-hidden="true" />
        </button>
      </div>

      <NavMenuDrawer
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        onMountedChange={setMenuMounted}
        triggerRef={menuBtnRef}
        items={items}
        footer={
          <div className="[&_button]:!min-h-12 [&_button]:!w-full [&_button]:!justify-start [&_button]:!rounded-none [&_button]:!bg-transparent [&_button]:!px-4 [&_button]:!text-base [&_button]:hover:!bg-surface-2">
            <SignOutButton variant="menu" />
          </div>
        }
      />
    </header>
  );
}
