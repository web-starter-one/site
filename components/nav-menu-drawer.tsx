"use client";

import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
  type TransitionEvent,
} from "react";
import Link from "next/link";

// Shared slide-under-nav drawer for MembersNav (mobile) and the sales
// header — identical chrome/animation; callers only pass items (+ optional
// sign-out footer). Expects a data-theme="dark" ancestor so surface/ink/
// border tokens match the members area.
//
// Bottom hairline is a 1px absolute fill inside the transformed panel
// (not border-b) plus a GPU layer (transform-gpu / translate3d) so the
// edge stays on the same compositing layer as the fill for every frame —
// avoids the 1px border subpixel flicker during the slide. The nav bar's
// own border-border-bar is owned by the caller and is never cleared here.

export type NavMenuDrawerItem = {
  href: string;
  label: string;
};

const ITEM_CLASS =
  "flex min-h-12 w-full items-center text-base font-medium text-ink transition-colors hover:bg-surface-2";

export default function NavMenuDrawer({
  open,
  onClose,
  triggerRef,
  items,
  footer,
  onMountedChange,
  align = "start",
}: {
  open: boolean;
  onClose: () => void;
  triggerRef: RefObject<HTMLElement | null>;
  items: NavMenuDrawerItem[];
  footer?: ReactNode;
  /** Fires when the panel mounts/unmounts (stays true through close slide). */
  onMountedChange?: (mounted: boolean) => void;
  /** Logged-out "Log in" sits under the hamburger (right). Members stay start. */
  align?: "start" | "end";
}) {
  // `open` is the caller's intent; `mounted` keeps the panel in the DOM
  // through the close animation; `slideOpen` drives the transform class.
  const [mounted, setMounted] = useState(false);
  const [slideOpen, setSlideOpen] = useState(false);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    onMountedChange?.(mounted);
  }, [mounted, onMountedChange]);

  useEffect(() => {
    if (open) {
      setMounted(true);
      let innerId = 0;
      const outerId = window.requestAnimationFrame(() => {
        innerId = window.requestAnimationFrame(() => setSlideOpen(true));
      });
      return () => {
        window.cancelAnimationFrame(outerId);
        window.cancelAnimationFrame(innerId);
      };
    }
    setSlideOpen(false);
  }, [open]);

  useEffect(() => {
    if (!slideOpen) return;

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      onClose();
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [slideOpen, onClose, triggerRef]);

  function handlePanelTransitionEnd(event: TransitionEvent<HTMLElement>) {
    if (event.target !== panelRef.current) return;
    if (event.propertyName !== "transform") return;
    if (!open) setMounted(false);
  }

  if (!mounted) return null;

  return (
    <nav
      ref={panelRef}
      role="menu"
      aria-label="Account menu"
      onTransitionEnd={handlePanelTransitionEnd}
      className={`absolute left-0 right-0 top-full z-[1] flex w-full transform-gpu flex-col bg-surface backface-hidden will-change-transform transition-transform duration-[220ms] ease-out ${
        slideOpen
          ? "pointer-events-auto translate-y-0"
          : "pointer-events-none -translate-y-full"
      }`}
    >
      {items.map((item) => (
        <Link
          key={item.href + item.label}
          href={item.href}
          role="menuitem"
          onClick={onClose}
          className={`${ITEM_CLASS} ${align === "end" ? "justify-end px-3 sm:px-6" : "px-4"}`}
        >
          {item.label}
        </Link>
      ))}
      {footer ? (
        <div role="none" onClick={onClose} className="w-full">
          {footer}
        </div>
      ) : null}
      {/* Hairline as a solid fill strip inside the GPU layer — more stable
          mid-transform than border-b on the same element. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-border"
      />
    </nav>
  );
}
