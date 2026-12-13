"use client";

import Image from "next/image";
import { Check } from "lucide-react";
import Modal from "@/components/modal";

/** Confirmation copy the site can edit. */
export type PurchaseSheetSuccess = {
  headline: string;
  /** Optional line under the headline (e.g. product name). */
  detail?: string | null;
  /** Optional supporting sentence. */
  body?: string | null;
  ctaLabel: string;
  onCta: () => void;
};

/**
 * Shared members purchase / upgrade sheet (V5.3):
 * - Mobile: flush bottom sheet (top radius only, safe-area bottom padding)
 * - Desktop: centered card with the same internal rules
 * - 8px spacing scale, single left edge, centered fine print, explicit type
 * - On success, content swaps to a confirmation state (sheet stays open)
 */
export default function PurchaseSheet({
  open,
  onClose,
  title,
  description,
  priceAmount,
  priceSuffix,
  thumbnailSrc,
  thumbnailAlt,
  ctaLabel,
  finePrint,
  busy,
  error,
  onConfirm,
  success = null,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  /** Big number — e.g. "$37". V5: 26px / weight 800 / ink. */
  priceAmount: string;
  /** Dimmer tail — e.g. " one time", " today", "/month". V5: 15px / 600 / muted. */
  priceSuffix?: string | null;
  thumbnailSrc: string | null;
  thumbnailAlt: string;
  ctaLabel: string;
  finePrint: string | null;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  /** When set, offer UI is replaced by the success confirmation. */
  success?: PurchaseSheetSuccess | null;
}) {
  return (
    <Modal open={open} onClose={onClose} closePlacement="overlay">
      {/*
        Spacing (8px scale): 24px outer pad · 16px between major blocks ·
        12px between CTA and fine print. Horizontal pad identical L/R.
        Bottom pad includes safe-area so content clears the gesture bar
        while the sheet fill still reaches the viewport edge.
      */}
      <div className="flex flex-col gap-4 px-6 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:gap-4 sm:px-6 sm:pb-6 sm:pt-6">
        {success ? (
          <SuccessConfirmation success={success} />
        ) : (
          <OfferContent
            title={title}
            description={description}
            priceAmount={priceAmount}
            priceSuffix={priceSuffix}
            thumbnailSrc={thumbnailSrc}
            thumbnailAlt={thumbnailAlt}
            ctaLabel={ctaLabel}
            finePrint={finePrint}
            busy={busy}
            error={error}
            onConfirm={onConfirm}
          />
        )}
      </div>
    </Modal>
  );
}

function SuccessConfirmation({ success }: { success: PurchaseSheetSuccess }) {
  return (
    <div className="flex flex-col items-stretch gap-4">
      <div
        className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-success/15"
        aria-hidden
      >
        <Check className="h-9 w-9 text-success" strokeWidth={2.5} />
      </div>

      <div className="flex flex-col gap-2 text-center">
        <h2 className="purchase-sheet-title text-[24px] leading-[1.25] text-ink">
          {success.headline}
        </h2>
        {success.detail ? (
          <p className="text-[16px] font-semibold leading-[1.4] text-ink">
            {success.detail}
          </p>
        ) : null}
        {success.body ? (
          <p className="text-[16px] leading-[1.5] text-muted">{success.body}</p>
        ) : null}
      </div>

      <button
        type="button"
        onClick={success.onCta}
        className="flex min-h-12 w-full cursor-pointer items-center justify-center rounded-[10px] bg-accent px-5 py-3.5 text-[16px] font-semibold leading-none text-accent-ink transition-colors hover:bg-accent-hover active:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {success.ctaLabel}
      </button>
    </div>
  );
}

function OfferContent({
  title,
  description,
  priceAmount,
  priceSuffix,
  thumbnailSrc,
  thumbnailAlt,
  ctaLabel,
  finePrint,
  busy,
  error,
  onConfirm,
}: {
  title: string;
  description: string;
  priceAmount: string;
  priceSuffix?: string | null;
  thumbnailSrc: string | null;
  thumbnailAlt: string;
  ctaLabel: string;
  finePrint: string | null;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
}) {
  return (
    <>
      <h2 className="purchase-sheet-title pr-10 text-[24px] leading-[1.25] text-ink">
        {title}
      </h2>

      <div className="flex items-center gap-4">
        <div className="relative h-20 w-20 flex-shrink-0 overflow-hidden rounded-[12px] bg-surface-2">
          {thumbnailSrc ? (
            <Image
              src={thumbnailSrc}
              alt={thumbnailAlt}
              fill
              sizes="80px"
              className="object-cover"
              unoptimized={thumbnailSrc.endsWith(".svg")}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-muted">
              <span className="text-xs">No image</span>
            </div>
          )}
        </div>
        <p className="min-w-0 flex-1 text-[16px] leading-[1.5] text-muted">
          {description}
        </p>
      </div>

      <p className="text-[26px] font-extrabold leading-[1.2] text-ink">
        {priceAmount}
        {priceSuffix ? (
          <span className="text-[15px] font-semibold text-muted">
            {priceSuffix}
          </span>
        ) : null}
      </p>

      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="flex min-h-12 w-full cursor-pointer items-center justify-center rounded-[10px] bg-accent px-5 py-3.5 text-[16px] font-semibold leading-none text-accent-ink transition-colors hover:bg-accent-hover active:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "Working…" : ctaLabel}
        </button>

        {error ? (
          <p
            className="text-center text-[13px] leading-[1.4] text-error"
            role="alert"
          >
            {error}
          </p>
        ) : null}

        {finePrint ? (
          <p className="text-center text-[13px] leading-[1.4] text-muted">
            {finePrint}
          </p>
        ) : null}
      </div>
    </>
  );
}
