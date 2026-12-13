"use client";

// Shared, small presentational states for the payment half of the page
// (below the always-visible order summary). Kept in one file since
// they're both just "something went wrong, or we're waiting" — neither
// has any Stripe-specific logic in it.

export function CheckoutLoadingState() {
  return (
    <div
      className="flex w-full flex-col items-center gap-3 py-10"
      role="status"
      aria-live="polite"
    >
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-border-strong border-t-accent" />
      <p className="text-base text-muted">Loading secure checkout…</p>
    </div>
  );
}

export function CheckoutInitError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div
      className="flex w-full flex-col items-center gap-3 rounded-xl border border-border-strong bg-surface p-6 text-center"
      role="alert"
    >
      <p className="text-base font-medium text-ink">
        We couldn&apos;t load checkout.
      </p>
      <p className="text-sm text-muted">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-1 inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-ink px-5 font-medium text-ink transition-colors hover:bg-page active:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        Try again
      </button>
    </div>
  );
}
