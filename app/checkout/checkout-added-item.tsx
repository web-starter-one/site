"use client";

// A compact "already in your order" row, shown once a bump has been
// added — replacing its offer card in checkout-bumps.tsx. Exists so
// adding a bump is never a one-way trap: onRemove is wired by the
// caller to whichever mechanism actually added this item (a real
// server-side line item removal for the order bump bump, a local state
// flip for the Fire App trial).
export default function CheckoutAddedItem({
  name,
  priceLabel,
  pending,
  onRemove,
}: {
  name: string;
  priceLabel: string;
  pending: boolean;
  onRemove: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-page px-3 py-2.5">
      <span className="flex min-w-0 items-center gap-2 text-sm text-ink">
        <svg
          viewBox="0 0 24 24"
          className="h-4 w-4 flex-shrink-0 text-accent"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M5 13l4 4L19 7" />
        </svg>
        <span className="truncate">{name}</span>
      </span>
      <span className="flex flex-shrink-0 items-center gap-3">
        <span className="text-sm font-medium text-ink">{priceLabel}</span>
        <button
          type="button"
          onClick={onRemove}
          disabled={pending}
          className="cursor-pointer text-sm font-medium text-link underline underline-offset-2 transition-colors hover:text-ink active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          Remove
        </button>
      </span>
    </div>
  );
}
