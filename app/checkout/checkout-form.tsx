"use client";

import { useEffect, useState } from "react";
import { loadStripe } from "@stripe/stripe-js";
import {
  CheckoutElementsProvider,
  useCheckoutElements,
} from "@stripe/react-stripe-js/checkout";
import { track } from "@/lib/tracking/track";
import { CHECKOUT_APPEARANCE, CHECKOUT_FONTS } from "./checkout-appearance";
import CheckoutOrderSummary from "./checkout-order-summary";
import CheckoutBumps from "./checkout-bumps";
import CheckoutPaymentPanel from "./checkout-payment-panel";
import { CheckoutInitError, CheckoutLoadingState } from "./checkout-states";
import type { BumpOrderArm } from "@/lib/split-tests/types";
import type { CheckoutProductSummary } from "./checkout-types";

// Hide Stripe's sandbox "testing assistant" floating badge — it mounts
// on document.body and can linger after soft-nav away from /checkout
// onto /order. We don't use that tool here.
const stripePromise = loadStripe(
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY!,
  {
    developerTools: {
      assistant: {
        enabled: false,
      },
    },
  }
);

async function fetchClientSecret(previewCode?: string): Promise<string> {
  // This is a "use client" component, but Next.js still renders it once
  // server-side for the initial HTML. A relative fetch URL has no
  // meaning on the server (there's no page origin to resolve it
  // against) and throws immediately, so this guards against ever
  // actually issuing that request there — the promise this returns
  // during SSR is simply never observed, since hydration re-runs this
  // same lazy useState initializer fresh, for real, on the client.
  if (typeof window === "undefined") {
    return new Promise<string>(() => {});
  }

  const body = previewCode ? JSON.stringify({ previewCode }) : undefined;
  const res = await fetch("/api/checkout/session", {
    method: "POST",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body,
  });
  let data: { clientSecret?: string; error?: string } = {};
  try {
    data = await res.json();
  } catch {
    // If the server returned non-JSON, fall back to status text
    throw new Error("We couldn't reach the checkout service. Please try again.");
  }
  if (res.status === 409) {
    window.location.assign("/members");
    return new Promise<string>(() => {});
  }
  if (!res.ok || !data.clientSecret) {
    throw new Error(data.error || "Could not start checkout.");
  }
  return data.clientSecret as string;
}

type CheckoutFormProps = {
  product: CheckoutProductSummary;
  bump: CheckoutProductSummary | null;
  fireApp: CheckoutProductSummary | null;
  bumpOrder: BumpOrderArm;
  hasBumps?: boolean;
  previewCode?: string;
  /** True for a visitor who is not signed in: the form asks for the email. */
  collectEmail?: boolean;
};

// Our own custom checkout page built on Stripe Elements (Payment
// Element + Express Checkout Element via the Checkout Sessions API,
// ui_mode "elements") instead of Stripe's own embedded/hosted UI —
// everything below the order summary is still Stripe-hosted iframe
// content for the actual card fields (no PCI change), but every pixel
// of layout is this file and its children, not Stripe's.
export default function CheckoutForm({
  product,
  bump,
  fireApp,
  bumpOrder,
  hasBumps = true,
  previewCode,
  collectEmail = false,
}: CheckoutFormProps) {
  useEffect(() => {
    track("checkout_viewed");
  }, []);

  // Bumping `attempt` remounts CheckoutElementsProvider (via the `key`
  // below) alongside a freshly created clientSecret promise — the retry
  // path for "we couldn't even start checkout" (network error, session
  // creation failed), as opposed to a declined card, which is handled
  // entirely inside CheckoutPaymentPanel without ever reaching this far.
  const [attempt, setAttempt] = useState(0);
  const [clientSecretPromise, setClientSecretPromise] = useState(() =>
    fetchClientSecret(previewCode)
  );
  const [initError, setInitError] = useState<string | null>(null);

  function retry() {
    setInitError(null);
    setAttempt((value) => value + 1);
    setClientSecretPromise(fetchClientSecret(previewCode));
  }

  useEffect(() => {
    let cancelled = false;
    clientSecretPromise.catch((err) => {
      if (!cancelled) {
        setInitError(
          err instanceof Error ? err.message : "Could not start checkout."
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [clientSecretPromise]);

  return (
    <div className="flex flex-1 flex-col items-center bg-white px-4 py-10 sm:px-6">
      <div className="mx-auto flex w-full max-w-[440px] flex-col items-center gap-8">
        <CheckoutOrderSummary product={product} />

        {initError ? (
          <CheckoutInitError message={initError} onRetry={retry} />
        ) : (
          <CheckoutElementsProvider
            key={attempt}
            stripe={stripePromise}
            options={{
              clientSecret: clientSecretPromise,
              // No `defaultValues.email` here — the session already has a
              // Stripe Customer attached (created/reused in
              // /api/checkout/session) whose email is already set, and
              // Stripe's SDK throws if you also try to set the email via
              // defaultValues on top of that. Link and the Payment
              // Element already pick up that customer's email on their
              // own.
              elementsOptions: {
                appearance: CHECKOUT_APPEARANCE,
                fonts: CHECKOUT_FONTS,
              },
            }}
          >
            <CheckoutInner
              bump={bump}
              fireApp={fireApp}
              bumpOrder={bumpOrder}
              hasBumps={hasBumps}
              collectEmail={collectEmail}
            />
          </CheckoutElementsProvider>
        )}
      </div>
    </div>
  );
}

function CheckoutInner({
  bump,
  fireApp,
  bumpOrder,
  hasBumps = true,
  collectEmail = false,
}: {
  bump: CheckoutProductSummary | null;
  fireApp: CheckoutProductSummary | null;
  bumpOrder: BumpOrderArm;
  hasBumps?: boolean;
  collectEmail?: boolean;
}) {
  const checkoutState = useCheckoutElements();

  // Local-only: whether the Fire App trial has been added. Unlike the
  // order bump bump, this never touches the Checkout Session — it's read
  // by CheckoutPaymentPanel only after the main payment succeeds, to
  // decide whether to call app/api/checkout/plan-trial/route.ts.
  const [fireAppSelected, setFireAppSelected] = useState(false);

  // Bubbled up from CheckoutBumps so CheckoutPaymentPanel — a sibling,
  // not a parent/child of it — can (a) show the order bump bump's
  // optimistic effect on the total the instant it's clicked, and (b)
  // refuse to confirm a payment while that optimistic guess hasn't
  // been confirmed by Stripe yet, so a customer can never pay against
  // a total Stripe hasn't actually settled on.
  const [bumpBusy, setBumpBusy] = useState(false);
  const [bumpTotalDeltaMinorUnits, setBumpTotalDeltaMinorUnits] = useState(0);

  if (checkoutState.type === "loading") {
    return <CheckoutLoadingState />;
  }

  if (checkoutState.type === "error") {
    return (
      <CheckoutInitError
        message={checkoutState.error.message}
        onRetry={() => window.location.reload()}
      />
    );
  }

  const { checkout } = checkoutState;

  return (
    <div className="flex w-full flex-col items-center gap-5">
      {hasBumps && (
        <CheckoutBumps
          bump={bump}
          fireApp={fireApp}
          bumpOrder={bumpOrder}
          checkout={checkout}
          fireAppSelected={fireAppSelected}
          onFireAppChange={setFireAppSelected}
          onBumpBusyChange={setBumpBusy}
          onBumpTotalDeltaChange={setBumpTotalDeltaMinorUnits}
        />
      )}
      <CheckoutPaymentPanel
        checkout={checkout}
        startFireAppTrial={hasBumps && fireAppSelected}
        totalDeltaMinorUnits={hasBumps ? bumpTotalDeltaMinorUnits : 0}
        disablePay={hasBumps && bumpBusy}
        collectEmail={collectEmail}
      />
    </div>
  );
}
