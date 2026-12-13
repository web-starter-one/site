"use client";

import { useState } from "react";
import Link from "next/link";
import { POST_PAYMENT_REDIRECT } from "@/lib/checkout/config";
import CheckoutAddedItem from "./checkout-added-item";
import CheckoutBumpCard from "./checkout-bump-card";
import CheckoutOrderSummary from "./checkout-order-summary";
import { formatMoney, type CheckoutProductSummary } from "./checkout-types";

/**
 * KIT-022 (J45, J49): the order form as the admin sees it while selling is
 * off. One page: the product, the order bump, the buyer's email, the card,
 * the total. Same order summary, bump card and added row as the real page.
 *
 * The email and card fields below are drawn, so the page can be looked at
 * before the site sells anything. They are not form fields: nothing can be
 * typed into them and nothing is sent anywhere. On a site that sells,
 * Stripe puts its own fields in the card's place
 * (checkout-payment-panel.tsx).
 */
export default function CheckoutPreviewForm({
  product,
  bump,
}: {
  product: CheckoutProductSummary;
  bump: CheckoutProductSummary | null;
}) {
  const [bumpAdded, setBumpAdded] = useState(false);
  const total = product.priceAmount + (bump && bumpAdded ? bump.priceAmount : 0);

  return (
    <div className="flex flex-1 flex-col items-center bg-white px-4 py-10 sm:px-6">
      <div className="mx-auto flex w-full max-w-[440px] flex-col items-center gap-8">
        <CheckoutOrderSummary product={product} />

        <div className="flex w-full flex-col items-center gap-5">
          {bump ? (
            <div className="flex w-full flex-col gap-3">
              {bumpAdded ? (
                <CheckoutAddedItem
                  name={bump.name}
                  priceLabel={formatMoney(bump.priceAmount, bump.currency)}
                  pending={false}
                  onRemove={() => setBumpAdded(false)}
                />
              ) : (
                <CheckoutBumpCard
                  product={bump}
                  priceLabel={formatMoney(bump.priceAmount, bump.currency)}
                  addLabel="Yes, Add to My Order"
                  disabled={false}
                  addingLabel={false}
                  onAdd={() => setBumpAdded(true)}
                />
              )}
            </div>
          ) : null}

          <div className="flex w-full flex-col gap-5">
            <PaymentFields />

            <div className="flex items-center justify-between text-base">
              <span className="font-medium text-ink">Total</span>
              <span className="font-semibold text-ink">
                {formatMoney(total, product.currency)}
              </span>
            </div>

            {/* KIT-024: in the look, Pay now leads on to the first page
                after the purchase, the way a real payment does. */}
            <Link
              href={`${POST_PAYMENT_REDIRECT}?preview=1`}
              className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center rounded-[10px] bg-accent px-5 py-3.5 font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Pay now
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <span className="text-[15px] font-medium text-ink">{label}</span>
      <div className="flex min-h-11 items-center justify-between gap-2 rounded-[10px] border border-border-strong bg-white px-3 text-base text-muted">
        <span className="truncate">{value}</span>
        {children}
      </div>
    </div>
  );
}

function CardGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 flex-shrink-0 text-border-strong"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
      <path d="M2.5 10h19M6.5 15h4" />
    </svg>
  );
}

function Chevron() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4 flex-shrink-0 text-muted"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

// Drawn to the look of the order form's fields: not inputs, and read to
// screen readers as one picture.
function PaymentFields() {
  return (
    <div
      role="img"
      aria-label="Email and card details"
      className="flex w-full flex-col gap-3"
    >
      <div aria-hidden="true" className="flex w-full flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Field label="Email" value="you@example.com" />
          <span className="text-sm text-muted">
            Your login is sent to this email.
          </span>
        </div>
        <Field label="Card number" value="1234 1234 1234 1234">
          <CardGlyph />
        </Field>
        <div className="flex gap-3">
          <Field label="Expiration date" value="MM / YY" />
          <Field label="Security code" value="CVC" />
        </div>
        <Field label="Country" value="United States">
          <Chevron />
        </Field>
      </div>
    </div>
  );
}
