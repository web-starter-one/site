"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { StripeCheckoutElementsValue } from "@stripe/react-stripe-js/checkout";
import type { BumpOrderArm } from "@/lib/split-tests/types";
import { formatMoney, type CheckoutProductSummary } from "./checkout-types";
import { FIRE_APP_TRIAL_DAYS } from "@/lib/checkout/config";
import { track } from "@/lib/tracking/track";
import CheckoutBumpCard from "./checkout-bump-card";
import CheckoutAddedItem from "./checkout-added-item";

// Coordinates both checkout-time bumps as a sequential reveal — one
// offer card on screen at a time. Order comes from the bump-order
// split test (fire-first = Fire App trial then order bump; shortcut-first
// = reversed). Whichever bumps have already been added show above as
// compact, removable rows; the next not-yet-added bump (if any) shows
// below as its own offer card; once both are added, nothing renders
// here at all.
//
// The two bumps still work exactly as they did before this rework:
// - order bump is a real line item on the Checkout Session, added or
//   removed via checkout.runServerUpdate() + app/api/checkout/bump —
//   Stripe's documented mechanism for changing line items in "elements"
//   mode. What actually gets charged always comes from Stripe's own
//   session state; the optimistic override below only ever affects
//   what's drawn on screen while that server call is in flight.
// - The Fire App trial can't be a session line item at all (Stripe
//   doesn't allow mixing a subscription price with one-time prices in
//   one Checkout Session), so selecting it only ever sets local state
//   here; app/checkout/checkout-payment-panel.tsx starts the actual
//   trial subscription server-side after the main payment succeeds,
//   gated the same way the one-click upsells are. It was already
//   instant (no network round trip) and stays that way unchanged.
export default function CheckoutBumps({
  bump,
  fireApp,
  bumpOrder,
  checkout,
  fireAppSelected,
  onFireAppChange,
  onBumpBusyChange,
  onBumpTotalDeltaChange,
}: {
  bump: CheckoutProductSummary | null;
  fireApp: CheckoutProductSummary | null;
  bumpOrder: BumpOrderArm;
  checkout: StripeCheckoutElementsValue;
  fireAppSelected: boolean;
  onFireAppChange: (selected: boolean) => void;
  // Bubbled up so the pay button (rendered in a sibling component) can
  // block a real charge from confirming against a total Stripe hasn't
  // actually settled yet — see checkout-payment-panel.tsx.
  onBumpBusyChange: (busy: boolean) => void;
  onBumpTotalDeltaChange: (deltaMinorUnits: number) => void;
}) {
  const fireFirst = bumpOrder !== "shortcut-first";
  // Which direction (if any) is currently confirming in the
  // background — not just whether *something* is pending, since the
  // optimistic swap means the "Add" card can reappear while an
  // in-flight Remove is still settling, and it shouldn't claim to be
  // "Adding…" when it's actually the tail end of a removal.
  const [bumpPendingAction, setBumpPendingAction] = useState<
    "add" | "remove" | null
  >(null);
  const bumpPending = bumpPendingAction !== null;
  const [bumpError, setBumpError] = useState<string | null>(null);
  // Optimistic override for whether the order bump bump reads as
  // "added" — independent of what checkout.lineItems (Stripe's own,
  // server-confirmed session mirror) currently says. `null` means
  // "trust the server," which is the normal, settled state; it's only
  // ever non-null for the brief window between a click and that
  // click's background update either confirming (cleared back to
  // null, since the server now agrees) or failing (flipped back to
  // the pre-click value, since nothing actually changed server-side).
  const [bumpOptimisticAdded, setBumpOptimisticAdded] = useState<
    boolean | null
  >(null);

  // Matched by name rather than a price id — the client-side session
  // object doesn't expose price ids on line items, only names/amounts,
  // and this line item's name comes straight from the Stripe Price's
  // Product name, which is the same "name" column public.products
  // already stores it under.
  const bumpLineItem = bump
    ? checkout.lineItems.find((item) => item.name === bump.name) ?? null
    : null;
  const bumpAddedOnServer = Boolean(bumpLineItem);
  const bumpAdded = bumpOptimisticAdded ?? bumpAddedOnServer;

  async function setBumpLineItem(add: boolean) {
    if (!bump) return;
    // 1. Draw the new state immediately — the card/added-row swap and
    // the total both react to this on the very next render, before
    // anything has gone over the network.
    setBumpOptimisticAdded(add);
    setBumpPendingAction(add ? "add" : "remove");
    setBumpError(null);
    onBumpBusyChange(true);
    onBumpTotalDeltaChange(add ? bump.priceAmount : -bump.priceAmount);
    try {
      // 2. Make it real in the background. This is the unchanged,
      // still fully server-confirmed path: Stripe's own SDK relays our
      // call to app/api/checkout/bump, which re-verifies ownership and
      // re-derives the price before touching the live Checkout
      // Session — nothing about what gets charged is decided here.
      const result = await checkout.runServerUpdate(async () => {
        const res = await fetch("/api/checkout/bump", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ checkoutSessionId: checkout.id, add }),
        });
        if (!res.ok) {
          const responseBody = await res.json().catch(() => ({}));
          throw new Error(responseBody.error ?? "Could not update your order.");
        }
      });
      if (result.type === "error") {
        // The session never actually changed — revert the guess and
        // surface the same error styling the Payment Element's own
        // declined-card retry already uses.
        setBumpOptimisticAdded(!add);
        setBumpError(result.error.message);
      } else {
        // Server confirmed exactly what was already drawn — drop the
        // override so this goes back to trusting checkout.lineItems
        // directly instead of diverging from Stripe's state forever.
        setBumpOptimisticAdded(null);
        // Tracked here rather than optimistically at click time — this
        // is the point where Stripe's own session has actually
        // confirmed the line item change, not just where the UI guessed
        // it would.
        try {
          track(add ? "bump_added" : "bump_removed", {
            product_key: bump.key,
            product_name: bump.name,
            position: fireFirst ? "second" : "first",
            arm: bumpOrder,
            checkout_session_id: checkout.id,
          });
        } catch {}
      }
    } catch (err) {
      setBumpOptimisticAdded(!add);
      setBumpError(
        err instanceof Error ? err.message : "Could not update your order."
      );
    } finally {
      setBumpPendingAction(null);
      onBumpBusyChange(false);
      // Whether the call succeeded or failed, the visible state now
      // matches the (possibly unchanged) server total, so there's no
      // remaining gap to account for.
      onBumpTotalDeltaChange(0);
    }
  }

  // The one not-yet-added offer currently on screen, if any — the same
  // condition the nextOffer JSX below uses, kept as its own value so the
  // view-tracking effect can key off it directly.
  const visibleOffer = fireFirst
    ? fireApp && !fireAppSelected
      ? fireApp
      : bump && !bumpAdded
        ? bump
        : null
    : bump && !bumpAdded
      ? bump
      : fireApp && !fireAppSelected
        ? fireApp
        : null;
  const visibleOfferKey = visibleOffer?.key ?? null;

  // Fires once each time a *different* bump card actually appears —
  // including the optimistic instant swap from Fire App to order bump,
  // since that's the real moment the buyer sees it, not just re-firing
  // on every render of the same still-visible card.
  useEffect(() => {
    if (visibleOffer) {
      const position =
        visibleOffer.key === (fireFirst ? fireApp?.key : bump?.key)
          ? "first"
          : "second";
      try {
        track("bump_viewed", {
          product_key: visibleOffer.key,
          product_name: visibleOffer.name,
          position,
          arm: bumpOrder,
          checkout_session_id: checkout.id,
        });
      } catch {}
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleOfferKey]);

  // The Fire App bump is a pure local toggle (see the note on
  // fireAppSelected above) — there's no server confirmation step to
  // hook into, so the click itself is the "confirmed" outcome.
  function handleFireAppAdd() {
    if (!fireApp) return;
    try {
      track("bump_added", {
        product_key: fireApp.key,
        product_name: fireApp.name,
        position: fireFirst ? "first" : "second",
        arm: bumpOrder,
        checkout_session_id: checkout.id,
      });
    } catch {}
    onFireAppChange(true);
  }

  function handleFireAppRemove() {
    if (!fireApp) return;
    try {
      track("bump_removed", {
        product_key: fireApp.key,
        product_name: fireApp.name,
        position: fireFirst ? "first" : "second",
        arm: bumpOrder,
        checkout_session_id: checkout.id,
      });
    } catch {}
    onFireAppChange(false);
  }

  const fireAppAddedRow =
    fireApp && fireAppSelected ? (
      <CheckoutAddedItem
        key="fireApp"
        name={`${fireApp.name}, ${FIRE_APP_TRIAL_DAYS}-day trial`}
        priceLabel={`${formatMoney(0, fireApp.currency)} today`}
        pending={false}
        onRemove={handleFireAppRemove}
      />
    ) : null;

  const bumpAddedRow =
    bump && bumpAdded ? (
      <CheckoutAddedItem
        key="bump"
        name={bump.name}
        // bumpLineItem can still be null here for the brief window
        // right after an optimistic Add, before Stripe's session has
        // actually confirmed it — fall back to the known single-unit
        // price (quantity is always 1) rather than reading a line
        // item that doesn't exist yet.
        priceLabel={
          bumpLineItem?.total.amount ??
          formatMoney(bump.priceAmount, bump.currency)
        }
        pending={bumpPending}
        onRemove={() => setBumpLineItem(false)}
      />
    ) : null;

  const addedRows: ReactNode[] = fireFirst
    ? [fireAppAddedRow, bumpAddedRow].filter(Boolean)
    : [bumpAddedRow, fireAppAddedRow].filter(Boolean);

  const fireAppOffer =
    fireApp && !fireAppSelected ? (
      <CheckoutBumpCard
        product={fireApp}
        priceLabel={`${formatMoney(0, fireApp.currency)} today`}
        // KIT-022 (J45): the words about the product come from its own
        // description. The terms of the trial are added here.
        description={[
          fireApp.description,
          `Try it free for ${FIRE_APP_TRIAL_DAYS} days. Then ${formatMoney(
            fireApp.priceAmount,
            fireApp.currency
          )} a month. Cancel anytime.`,
        ]
          .filter(Boolean)
          .join(" ")}
        addLabel="Yes, I'll Try It FREE"
        disabled={false}
        addingLabel={false}
        onAdd={handleFireAppAdd}
      />
    ) : null;

  const bumpOffer =
    bump && !bumpAdded ? (
      <CheckoutBumpCard
        product={bump}
        priceLabel={formatMoney(bump.priceAmount, bump.currency)}
        // KIT-022 (J45): the card shows the product's own description.
        addLabel="Yes, Add to My Order"
        disabled={bumpPending}
        addingLabel={bumpPendingAction === "add"}
        onAdd={() => setBumpLineItem(true)}
      />
    ) : null;

  // Only the earliest not-yet-added offer is ever shown, so the page
  // never stacks two bump cards and the pay button stays reachable
  // without much scrolling. Order follows bumpOrder from the split test.
  const nextOffer = fireFirst
    ? (fireAppOffer ?? bumpOffer)
    : (bumpOffer ?? fireAppOffer);

  if (addedRows.length === 0 && !nextOffer && !bumpError) {
    return null;
  }

  return (
    <div className="flex w-full flex-col gap-3">
      {addedRows.length > 0 && (
        <div className="flex flex-col gap-2">{addedRows}</div>
      )}
      {nextOffer}
      {/* Rendered here rather than inside either card so a failed
          Remove (which reverts back to the added-row, not the offer
          card) still has somewhere to show its error — the same
          message either direction of a failed update produces. */}
      {bumpError && (
        <p className="text-sm text-error" role="alert">
          {bumpError}
        </p>
      )}
    </div>
  );
}
