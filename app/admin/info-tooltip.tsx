"use client";

import { useEffect, useId, useRef, useState } from "react";

// Module-level so any ⓘ can close every other ⓘ without a React
// context wrapping the admin tree. Same idea as Modal's openModalIds.
let openTooltipId: string | null = null;
const tooltipListeners = new Set<(id: string | null) => void>();

function setOpenTooltipId(id: string | null) {
  openTooltipId = id;
  for (const listener of tooltipListeners) listener(id);
}

// The ⓘ control every metric on the dashboard gets. Tap-to-open, not
// hover-only — this is mobile-first, and hover has no equivalent on a
// phone. Renders inline next to whatever label it explains.
export default function InfoTooltip({ text }: { text: string }) {
  const id = useId();
  const rootRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const sync = (nextId: string | null) => setOpen(nextId === id);
    tooltipListeners.add(sync);
    return () => {
      tooltipListeners.delete(sync);
      if (openTooltipId === id) openTooltipId = null;
    };
  }, [id]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      const root = rootRef.current;
      if (root && !root.contains(event.target as Node)) {
        setOpenTooltipId(null);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpenTooltipId(null);
    }
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  return (
    <span className="relative inline-flex" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpenTooltipId(open ? null : id)}
        aria-expanded={open}
        aria-label="What this metric means"
        className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border border-border-strong text-xs font-semibold text-muted transition-colors hover:border-ink hover:text-ink"
      >
        i
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute left-1/2 top-full z-20 mt-2 w-56 -translate-x-1/2 whitespace-normal rounded-[10px] border border-border bg-surface p-3 text-left text-sm font-normal text-ink shadow-sm"
        >
          {text}
        </span>
      )}
    </span>
  );
}
