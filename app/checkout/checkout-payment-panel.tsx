"use client";

import { useState, useRef, type FormEvent } from "react";
import {
  ExpressCheckoutElement,
  PaymentElement,
  type StripeCheckoutElementsValue,
} from "@stripe/react-stripe-js/checkout";
import type { StripeExpressCheckoutElementConfirmEvent } from "@stripe/stripe-js";
import { CHECKOUT_RETURN_PATH } from "@/lib/checkout/config";
import { track } from "@/lib/tracking/track";
import { formatMoney } from "./checkout-types";

// What counts as an email address on this form.
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Express Checkout (the one-click Link/wallet button row) and the
// Payment Element (card entry) both ultimately call the same
// checkout.confirm() — they're kept together here since both need the
// same success/redirect handling. redirect: "if_required" means most
// card + Link payments resolve right here in-page (no navigation away
// and back); we then decide where to send the customer next
// ourselves, same destination (CHECKOUT_RETURN_PATH) either way. That
// route finds or makes the buyer's account, lets the buyer in and goes on
// to the first page after the purchase (KIT-023).
//
// Neither call passes `returnUrl` — the session already has a
// `return_url` set server-side (api/checkout/session/route.ts), and
// Stripe rejects confirm() calls that try to set it again client-side.
// The session-level one (with Stripe's own {CHECKOUT_SESSION_ID}
// template) is what's actually used for the rare payment method that
// genuinely needs an off-site redirect.
//
// `startFireAppTrial` is only ever a request to try — after the main
// payment actually succeeds (proven by checkout.confirm() resolving
// without an error, i.e. Stripe's own signal, not a browser flag), this
// calls app/api/checkout/plan-trial/route.ts, which independently
// re-verifies the session was paid and belongs to this user before ever
// creating a subscription. A failure there never blocks the redirect —
// the main order already succeeded either way.
//
// `totalDeltaMinorUnits` and `disablePay` come from CheckoutBumps' own
// optimistic order bump add/remove handling (see checkout-bumps.tsx):
// checkout.total itself is always Stripe's real, server-confirmed
// total, but it only updates once a bump change has actually round-
// tripped. While that round trip is in flight, `totalDeltaMinorUnits`
// reflects the same guess already drawn in the order summary above, so
// the number shown here doesn't visibly lag behind it — and
// `disablePay` blocks confirm() entirely for that same brief window,
// so a payment can never go through against a total Stripe hasn't
// actually settled on yet. checkout.confirm() itself always charges
// whatever Stripe's session says at the moment it's called, never this
// locally-adjusted display value — this is a display-only adjustment.
export default function CheckoutPaymentPanel({
  checkout,
  startFireAppTrial,
  totalDeltaMinorUnits,
  disablePay,
  collectEmail = false,
}: {
  checkout: StripeCheckoutElementsValue;
  startFireAppTrial: boolean;
  totalDeltaMinorUnits: number;
  disablePay: boolean;
  /**
   * KIT-023 (J49): true for a visitor who is not signed in. The form then
   * asks for the email, and it has to be there before the card is charged:
   * the buyer's account is made from it. Stripe's own email field is not
   * used, because it calls the email optional. A signed-in member's email
   * is already on the checkout.
   */
  collectEmail?: boolean;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  // The last email Stripe took for this checkout.
  const savedEmailRef = useRef<string | null>(null);
  const paymentMethodTypeRef = useRef<string>("card");

  // Puts the typed email on the checkout. True only when Stripe took it.
  async function saveEmail(): Promise<boolean> {
    const value = email.trim();
    if (!EMAIL_PATTERN.test(value)) {
      setEmailError("Enter your email address. Your login is sent to it.");
      return false;
    }
    try {
      const result = await checkout.updateEmail(value);
      if (result.type === "error") {
        setEmailError(result.error.message);
        return false;
      }
    } catch {
      setEmailError("We could not save your email. Please try again.");
      return false;
    }
    savedEmailRef.current = value;
    setEmailError(null);
    return true;
  }

  const totalLabel =
    totalDeltaMinorUnits === 0
      ? checkout.total.total.amount
      : formatMoney(
          checkout.total.total.minorUnitsAmount + totalDeltaMinorUnits,
          checkout.currency
        );

  async function afterPaymentSucceeded() {
    if (startFireAppTrial) {
      try {
        await fetch("/api/checkout/plan-trial", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ checkoutSessionId: checkout.id }),
        });
      } catch (err) {
        // Never blocks the redirect below — the main order already
        // went through; the trial just didn't start.
        console.error("Could not start Fire App trial:", err);
      }
    }
    // Hard navigation clears any Stripe.js controller iframes / leftover
    // UI that soft client routing would otherwise leave on /order.
    window.location.assign(
      `${CHECKOUT_RETURN_PATH}?session_id=${encodeURIComponent(checkout.id)}`
    );
  }

  async function handleExpressConfirm(
    event: StripeExpressCheckoutElementConfirmEvent
  ) {
    // The Express Checkout Element has no declarative "disabled" option
    // in this SDK, so unlike the card form's submit button, this guard
    // has to live inside the handler itself: a wallet sheet (Apple Pay,
    // Google Pay, Link) can only fire onConfirm after the customer has
    // already approved a specific amount there, so if a order bump
    // add/remove is still settling in the background when that
    // approval comes back, refuse to confirm against a total Stripe
    // hasn't actually settled on yet rather than let it through.
    if (disablePay) {
      setError(
        "Your order just changed — please wait a moment and try again."
      );
      return;
    }
    setError(null);

    // A wallet purchase needs the buyer's email as much as a card
    // purchase does: the account is made from it. The email typed on
    // this form is used when there is one, otherwise the email the
    // wallet gave. With neither, or when Stripe does not take it,
    // nothing is charged and the form asks for the email.
    if (collectEmail) {
      const typed = email.trim();
      const fromWallet = (event.billingDetails?.email ?? "").trim();
      const value = EMAIL_PATTERN.test(typed) ? typed : fromWallet;
      let taken = EMAIL_PATTERN.test(value) && savedEmailRef.current === value;
      if (!taken && EMAIL_PATTERN.test(value)) {
        try {
          const result = await checkout.updateEmail(value);
          taken = result.type !== "error";
        } catch {
          taken = false;
        }
        if (taken) savedEmailRef.current = value;
      }
      if (!taken) {
        event.paymentFailed({ reason: "fail" });
        setEmailError("Enter your email address. Your login is sent to it.");
        emailInputRef.current?.focus();
        return;
      }
    }

    const expressMethod =
      event.expressPaymentType === "apple_pay"
        ? "apple_pay"
        : event.expressPaymentType === "google_pay"
          ? "google_pay"
          : event.expressPaymentType === "link"
            ? "link"
            : (event.expressPaymentType ?? "wallet");

    try {
      track("checkout_payment_attempted", { method: expressMethod });
    } catch {}

    const result = await checkout.confirm({
      expressCheckoutConfirmEvent: event,
      redirect: "if_required",
    });
    if (result.type === "error") {
      const errObj = result.error as { decline_code?: string; code?: string };
      const declineCategory =
        errObj.decline_code || errObj.code || "payment_failed";
      try {
        track("checkout_payment_failed", {
          decline_category: declineCategory,
        });
      } catch {}
      setError(result.error.message);
      return;
    }
    await afterPaymentSucceeded();
  }

  async function handlePaymentSubmit(event: FormEvent) {
    event.preventDefault();
    // Belt-and-suspenders alongside the button's own `disabled` prop
    // below — the button can't normally be clicked while disablePay is
    // true, but a form can still be submitted programmatically, so the
    // handler itself refuses too.
    if (disablePay) {
      setError(
        "Your order just changed — please wait a moment and try again."
      );
      return;
    }
    setSubmitting(true);
    setError(null);

    if (collectEmail && !(await saveEmail())) {
      setSubmitting(false);
      emailInputRef.current?.focus();
      return;
    }

    const method = paymentMethodTypeRef.current || "card";
    try {
      track("checkout_payment_attempted", { method });
    } catch {}

    const result = await checkout.confirm({ redirect: "if_required" });
    if (result.type === "error") {
      // Stripe's Payment Element keeps whatever the customer already
      // typed in place after a failed confirm() — a declined card, an
      // incomplete field, etc. — so surfacing the message here and
      // leaving everything mounted is enough for "retry without losing
      // what they entered"; there's nothing here that clears the form.
      setSubmitting(false);
      const errObj = result.error as { decline_code?: string; code?: string };
      const declineCategory =
        errObj.decline_code || errObj.code || "payment_failed";
      try {
        track("checkout_payment_failed", {
          decline_category: declineCategory,
        });
      } catch {}
      setError(result.error.message);
      return;
    }
    await afterPaymentSucceeded();
  }

  return (
    <div className="flex w-full flex-col gap-5">
      {/* No `options` override — Stripe's default 44px button height
          already clears the 44px minimum tap target used elsewhere on
          this site, and the type for this prop requires every field
          (buttonTheme, buttonType, layout, etc.) once you pass any of
          them, so a partial override isn't possible without also
          picking values for all the others. */}
      <ExpressCheckoutElement onConfirm={handleExpressConfirm} />

      <div className="flex items-center gap-3 text-sm text-muted">
        <span className="h-px flex-1 bg-border" />
        <span>Or pay with card</span>
        <span className="h-px flex-1 bg-border" />
      </div>

      <form noValidate onSubmit={handlePaymentSubmit} className="flex flex-col gap-5">
        {collectEmail ? (
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="checkout-email"
              className="text-sm font-medium text-ink"
            >
              Email address
            </label>
            <input
              ref={emailInputRef}
              id="checkout-email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                setEmailError(null);
              }}
              onBlur={() => {
                if (email.trim()) void saveEmail();
              }}
              aria-invalid={emailError ? true : undefined}
              aria-describedby="checkout-email-note"
              className="min-h-12 w-full rounded-[10px] border border-border-strong bg-white px-3.5 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
            <p
              id="checkout-email-note"
              className={`text-sm ${emailError ? "text-error" : "text-muted"}`}
              role={emailError ? "alert" : undefined}
            >
              {emailError ?? "Your login is sent to this email."}
            </p>
          </div>
        ) : null}
        <PaymentElement
          onChange={(event) => {
            if (event.value?.type) {
              paymentMethodTypeRef.current = event.value.type;
            }
          }}
        />

        <div className="flex items-center justify-between text-base">
          <span className="font-medium text-ink">Total</span>
          <span className="font-semibold text-ink">{totalLabel}</span>
        </div>

        <button
          type="submit"
          disabled={submitting || !checkout.canConfirm || disablePay}
          className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center rounded-[10px] bg-accent px-5 py-3.5 font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-70"
        >
          {submitting ? "Processing…" : "Pay now"}
        </button>

        {error && (
          <p className="text-sm text-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
