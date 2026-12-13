"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Menu } from "lucide-react";
import { kitConfig } from "@/kit.config";
import NavMenuDrawer, {
  type NavMenuDrawerItem,
} from "@/components/nav-menu-drawer";
import SignOutButton from "@/app/members/sign-out-button";
import styles from "./sales-page.module.css";

// Sales-page header — visually identical to MembersNav (same tokens via a
// scoped data-theme="dark" on this header only, so the rest of the sales
// page keeps its own mockup palette). Sticky on desktop; on phones it
// scrolls away (salesHeader CSS). Drawer is the shared NavMenuDrawer.

export default function SalesHeader({
  isLoggedIn,
  isAdmin = false,
}: {
  isLoggedIn: boolean;
  isAdmin?: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  const items = useMemo(() => {
    if (!isLoggedIn) {
      return [{ href: "/login", label: "Log in" }] satisfies NavMenuDrawerItem[];
    }
    const next: NavMenuDrawerItem[] = [
      { href: "/members", label: "Dashboard" },
      { href: "/members/account", label: "Account" },
    ];
    if (isAdmin) next.push({ href: "/admin", label: "Admin" });
    return next;
  }, [isLoggedIn, isAdmin]);

  return (
    // data-theme="dark" scoped HERE only, so the Tailwind tokens resolve
    // like MembersNav without recoloring the sales page body. z-60 while open so the drawer sits above the sticky
    // buy bar (z-50).
    <header
      data-theme="dark"
      className={`${styles.salesHeader} ${menuMounted ? "z-[60]" : "z-40"}`}
    >
      {/* Opaque bar above the sliding drawer — same classes as MembersNav.
          Bar bottom border never cleared on open (no flicker). */}
      <div className="relative z-[2] flex h-[var(--nav-h)] items-center justify-between gap-2 border-b border-border-bar bg-surface-bar px-3 sm:px-6">
        <Link
          href="/"
          aria-label="Home"
          className="flex min-w-0 items-center gap-2 font-heading text-base font-bold text-ink"
        >
          <span>{kitConfig.siteName}</span>
        </Link>

        <button
          ref={menuBtnRef}
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-[10px] text-ink transition-colors hover:bg-surface"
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
        align={isLoggedIn ? "start" : "end"}
        footer={
          isLoggedIn ? (
            <div className="[&_button]:!min-h-12 [&_button]:!w-full [&_button]:!justify-start [&_button]:!rounded-none [&_button]:!bg-transparent [&_button]:!px-4 [&_button]:!text-base [&_button]:hover:!bg-surface-2">
              <SignOutButton variant="menu" />
            </div>
          ) : undefined
        }
      />
    </header>
  );
}
