"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";

// Every currently-open Modal registers its own id here while mounted, in
// open order — module-level (not React context) because every Modal
// instance in this app already lives in the same client bundle, and this
// avoids wrapping the whole tree in a provider just to answer one
// question: "am I the topmost modal right now?" That question matters
// because two Modals can be stacked (e.g. the scorecard modal opened over
// the pour viewer) — without it, one Escape press would close both at
// once (each modal's own keydown listener would fire), dropping the
// member back on the page instead of the viewer underneath.
let openModalIds: number[] = [];
let nextModalId = 1;

// The one modal/popup shape for the whole app, per design.mdc: surface
// background, 16px radius, subtle border, ink title, ink/70 overlay.
// Renders as a near-full-height bottom sheet on mobile, a centered card
// from sm up. Reuse this instead of building a one-off popup per feature.
//
// Every modal closes three ways, always: a visible X (header band by
// default, or overlay corner for purchase sheets), a backdrop tap, and
// Escape (topmost modal only, see openModalIds above). Stacked modals
// never need the browser back button and never navigate — closing one is
// always just this component's own state flipping to closed.
export default function Modal({
  open,
  onClose,
  title,
  children,
  surfaceClassName = "bg-surface",
  closePlacement = "header",
  panelClassName = "",
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  // NAV-COLOR-FIX: every real content modal (compare-judges, save
  // confirmation, etc.) keeps the default lifted `surface` fill —
  // intentional, unaffected by this prop's existence. MembersNav's mobile
  // hamburger sheet is the one exception: it's chrome/navigation, not a
  // content modal, so it overrides this to `bg-page` to match the nav
  // bar's own (reverted) fill instead of standing out as a lighter card.
  surfaceClassName?: string;
  // "header" (default): sticky top band with optional title + ✕.
  // "overlay": no band — ✕ sits absolute in the sheet's top-right corner
  // (purchase / subscribe / Fire Pro sheets). Mobile: flush to the
  // viewport bottom, top corners only (V5.2).
  closePlacement?: "header" | "overlay";
  // Extra classes on the sheet panel (height / width tweaks for purchase).
  panelClassName?: string;
}) {
  const idRef = useRef<number | null>(null);
  const overlayClose = closePlacement === "overlay";

  useEffect(() => {
    if (!open) return;
    const id = nextModalId;
    nextModalId += 1;
    idRef.current = id;
    openModalIds = [...openModalIds, id];
    return () => {
      openModalIds = openModalIds.filter((openId) => openId !== id);
      idRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const topmostId = openModalIds[openModalIds.length - 1];
      if (idRef.current === topmostId) onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const closeButton = (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close"
      className={`flex h-11 w-11 flex-shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition-colors hover:bg-page hover:text-ink active:bg-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
        overlayClose
          ? "absolute right-2 top-2 z-10 sm:right-3 sm:top-3"
          : ""
      }`}
    >
      <X className="h-5 w-5" aria-hidden="true" />
    </button>
  );

  return (
    <div
      // Literal black, not the `ink` token — a backdrop scrim always means
      // "darken what's behind it," in either theme; `ink` itself flips to
      // near-white under the members area's dark tokens, which would light
      // the backdrop up instead of dimming it.
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className={`relative flex w-full flex-col overflow-y-auto ${surfaceClassName} animate-[purchase-sheet-in_0.28s_ease-out] ${
          overlayClose
            ? // V5.2: flush to the viewport bottom on mobile — top radius
              // only, no bottom border/gap; desktop stays a centered card.
              "max-h-[75dvh] rounded-t-2xl rounded-b-none border-x-0 border-b-0 border-t border-border sm:max-h-[92vh] sm:max-w-lg sm:rounded-2xl sm:border sm:border-border"
            : "max-h-[92vh] rounded-t-2xl border border-border sm:max-w-md sm:rounded-2xl"
        } ${panelClassName}`}
        onClick={(event) => event.stopPropagation()}
      >
        {overlayClose ? (
          closeButton
        ) : (
          /* Sticky, not just "at the top of the markup" — this stays
              pinned to the viewport of the scrolling card below even once
              a tall modal (e.g. the scorecard) is scrolled to its bottom,
              so the close control is always reachable without scrolling
              back up. */
          <div
            className={`sticky top-0 z-10 flex items-center justify-between gap-3 rounded-t-2xl border-b border-border ${surfaceClassName} px-6 py-3 sm:rounded-t-2xl`}
          >
            {title ? (
              <h2 className="text-lg text-ink">{title}</h2>
            ) : (
              <span aria-hidden="true" />
            )}
            {closeButton}
          </div>
        )}
        {/* Overlay sheets own their padding (PurchaseSheet V5.2 scale). */}
        <div className={overlayClose ? undefined : "px-6 py-4"}>
          {children}
        </div>
      </div>
    </div>
  );
}
