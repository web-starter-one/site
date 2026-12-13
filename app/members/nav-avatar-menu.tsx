"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import SignOutButton from "./sign-out-button";
import { track } from "@/lib/tracking/track";

// Desktop (md and up) replacement for the nav's old inline text links
// (NAV-DROPDOWN) — Dashboard/Account/Admin/Sign out now live behind one
// avatar trigger instead of sitting inline next to the wordmark. The
// mobile hamburger + its full-screen Modal sheet (members-nav.tsx) are
// untouched; this component only ever renders in the `hidden md:block`
// wrapper its one caller (members-nav.tsx) puts around it.
//
// BAR-TONE: the trigger's own focus ring offset is `surface-bar` (the
// nav's own fill, see members-nav.tsx), not `page` — the ring needs to
// match whatever it's actually drawn on top of.
const MENU_ITEM_CLASS =
  "flex min-h-11 cursor-pointer items-center rounded-[2px] px-3 text-sm font-medium text-ink transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";

function initialsFor(name: string | null, email: string): string {
  const trimmedName = name?.trim();
  if (trimmedName) {
    const words = trimmedName.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return (words[0][0] + words[words.length - 1][0]).toUpperCase();
    }
    if (words.length === 1 && words[0].length > 0) {
      return words[0][0].toUpperCase();
    }
  }
  const trimmedEmail = email.trim();
  return trimmedEmail ? trimmedEmail[0].toUpperCase() : "?";
}

export default function NavAvatarMenu({
  name,
  email,
  isAdmin,
}: {
  name: string | null;
  email: string;
  isAdmin: boolean;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const previousPathname = useRef(usePathname());
  const pathname = usePathname();

  function closeMenu() {
    setOpen(false);
  }

  // Navigating away closes the menu (item 3). Every Link inside the menu
  // already calls closeMenu onClick, which closes it immediately rather
  // than waiting on navigation to resolve — this effect is the fallback
  // for a route change from anywhere else (back/forward, a redirect),
  // comparing against a ref (not calling setState unconditionally on
  // every pathname change) so it's a no-op, not an extra render, on every
  // other render this component sees.
  useEffect(() => {
    if (previousPathname.current !== pathname) {
      previousPathname.current = pathname;
      setOpen(false);
    }
  }, [pathname]);

  // Click-outside and Escape (item 3) — a `pointerdown` listener (not
  // `click`) so this closes before a click on another open trigger (e.g.
  // opening some other future header control) would otherwise register
  // as "inside" on the same event. Only attached while open, so this
  // never adds a global listener for the vast majority of the time the
  // menu sits closed.
  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const initials = initialsFor(name, email);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() =>
          setOpen((value) => {
            const next = !value;
            if (next) {
              try {
                track("members_nav_opened");
              } catch {}
            }
            return next;
          })
        }
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-surface-2 text-sm font-semibold text-ink transition-colors hover:brightness-110 active:brightness-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-bar focus-visible:ring-accent"
      >
        {initials}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-20 mt-2 w-64 rounded-[2px] border border-border bg-surface py-2"
        >
          <div className="px-3 py-2">
            {name ? (
              <>
                <p className="truncate text-sm font-semibold text-ink">{name}</p>
                <p className="truncate text-xs text-muted">{email}</p>
              </>
            ) : (
              <p className="truncate text-sm font-semibold text-ink">{email}</p>
            )}
          </div>

          <div className="my-1 border-t border-border" />

          <div className="flex flex-col gap-0.5 px-1">
            <Link href="/members" role="menuitem" onClick={closeMenu} className={MENU_ITEM_CLASS}>
              Dashboard
            </Link>
            <Link
              href="/members/account"
              role="menuitem"
              onClick={closeMenu}
              className={MENU_ITEM_CLASS}
            >
              Account
            </Link>
            {isAdmin && (
              <>
                <Link href="/admin" role="menuitem" onClick={closeMenu} className={MENU_ITEM_CLASS}>
                  Admin
                </Link>
                <Link
                  href="/admin/split-tests"
                  role="menuitem"
                  onClick={closeMenu}
                  className={MENU_ITEM_CLASS}
                >
                  Split Tests
                </Link>
              </>
            )}
          </div>

          <div className="my-1 border-t border-border" />

          {/* Closes the menu on click (bubbles up before the button's own
              async sign-out resolves), same pattern as the mobile sheet's
              own SignOutButton wrapper in members-nav.tsx. */}
          <div className="px-1" onClick={closeMenu}>
            <SignOutButton variant="dropdown" />
          </div>
        </div>
      )}
    </div>
  );
}
