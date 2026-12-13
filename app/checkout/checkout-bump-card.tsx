"use client";

import Image from "next/image";
import type { CheckoutProductSummary } from "./checkout-types";

// Same neutral placeholder glyph as checkout-order-summary.tsx,
// duplicated rather than imported so this file has no reason to ever
// touch that already-approved screen.
function ImagePlaceholderIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 text-border-strong"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="M4.5 16.5l4.5-4.5 3 3 3.5-4 4 4.5" />
    </svg>
  );
}

// The single "next offer" card — one bump at a time, shown the way
// Stripe's own hosted "Add to your order" cross-sell renders: a
// compact thumbnail, a name/price row, a short description, and an
// explicit Add button, instead of a checkbox. Purely presentational —
// checkout-bumps.tsx decides which one product this is for and what
// actually happens on Add.
export default function CheckoutBumpCard({
  product,
  priceLabel,
  description,
  note,
  addLabel,
  disabled,
  addingLabel,
  onAdd,
}: {
  product: CheckoutProductSummary;
  priceLabel: string;
  /** When set, replaces product.description as the card body. */
  description?: string | null;
  note?: string | null;
  /** CTA label for this offer (e.g. "Yes, I'll Try It FREE"). */
  addLabel: string;
  disabled: boolean;
  // Only true while *this* card's own Add click is the thing in
  // flight — e.g. after an optimistic Remove brings this same card
  // back on screen while that removal is still confirming in the
  // background, `disabled` is true (so a customer can't fire a
  // second, overlapping update) but `addingLabel` is false, so the
  // button reads the offer label rather than the misleading "Adding…".
  addingLabel: boolean;
  onAdd: () => void;
}) {
  const body =
    description !== undefined ? description : product.description;

  return (
    <div className="flex w-full flex-col gap-1">
      <p className="text-center text-base font-bold uppercase tracking-[0.08em] text-link">
        Special Offer
      </p>
      <div className="flex items-start gap-3 rounded-xl border-2 border-accent bg-surface p-4 shadow-[0_4px_16px_rgba(17,24,39,0.12)]">
        <div className="relative h-16 w-16 flex-shrink-0 overflow-hidden rounded-lg bg-page sm:h-[72px] sm:w-[72px]">
          {product.imageUrl ? (
            <Image
              src={product.imageUrl}
              alt={product.name}
              fill
              sizes="72px"
              className="object-cover"
              unoptimized={product.imageUrl.endsWith(".svg")}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              <ImagePlaceholderIcon />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <span className="text-base font-bold text-ink">{product.name}</span>
            <span className="flex-shrink-0 text-base font-bold text-ink">
              {priceLabel}
            </span>
          </div>
          {body && (
            <p className="mt-1.5 text-base text-muted-strong">{body}</p>
          )}
          {note && (
            <p className="mt-1.5 text-base text-muted-strong">{note}</p>
          )}

          <button
            type="button"
            onClick={onAdd}
            disabled={disabled}
            className="mt-3 inline-flex min-h-12 w-[min(100%,18rem)] cursor-pointer items-center justify-center rounded-[10px] bg-accent px-6 py-3 text-base font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            {addingLabel ? "Adding…" : addLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
