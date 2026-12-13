"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { track } from "@/lib/tracking/track";
import { getActiveVideoTime } from "@/lib/tracking/video-state";
import type { UpsellOfferReveal } from "@/lib/upsell/config";

export type UpsellOfferProduct = {
  name: string;
  offerName: string;
  productKey: string;
  priceVariant: string;
  priceAmount: number;
  currency: string;
};

export type UpsellOfferStatus = "idle" | "processing" | "failed";

export function formatUpsellMoney(
  amount: number,
  currency: string,
  fractionDigits?: number
) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    ...(fractionDigits === undefined
      ? {}
      : {
          minimumFractionDigits: fractionDigits,
          maximumFractionDigits: fractionDigits,
        }),
  }).format(amount / 100);
}

function stripLeftoverStripeUi() {
  document
    .querySelectorAll(
      'iframe[name^="__privateStripe"], iframe[src*="js.stripe.com"]'
    )
    .forEach((el) => el.remove());
}

function offerStartsRevealed(revealEnabled: boolean, delaySeconds: number) {
  if (!revealEnabled) return true;
  if (delaySeconds <= 0) return true;
  return false;
}

function revealStartStorageKey(token: string) {
  return `upsell-offer-reveal-start:${token}`;
}

function readRevealStartMs(token: string): number | null {
  try {
    const raw = sessionStorage.getItem(revealStartStorageKey(token));
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeRevealStartMs(token: string, startMs: number) {
  try {
    sessionStorage.setItem(revealStartStorageKey(token), String(startMs));
  } catch {
    // Storage blocked — the in-page timer still runs for this visit.
  }
}

export function useUpsellOffer({
  token,
  checkoutSessionId,
  product,
  nextHref,
  preview = false,
  offerReveal,
  moneyFractionDigits,
}: {
  token: string;
  checkoutSessionId: string;
  product: UpsellOfferProduct;
  nextHref: string;
  preview?: boolean;
  offerReveal?: UpsellOfferReveal;
  moneyFractionDigits?: number;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<UpsellOfferStatus>("idle");
  const revealEnabled = offerReveal?.enabled ?? false;
  const delaySeconds = offerReveal?.delaySeconds ?? 0;
  const [offerRevealed, setOfferRevealed] = useState(() =>
    offerStartsRevealed(revealEnabled, delaySeconds)
  );

  const priceLabel = formatUpsellMoney(
    product.priceAmount,
    product.currency,
    moneyFractionDigits
  );

  useEffect(() => {
    track("upsell_viewed", {
      product_key: product.productKey,
      price_variant: product.priceVariant,
      product_name: product.offerName,
      token,
      ...(checkoutSessionId ? { checkout_session_id: checkoutSessionId } : {}),
    });
    // Only ever needs to fire once, when this specific page first renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    stripLeftoverStripeUi();
    const poll = window.setInterval(stripLeftoverStripeUi, 400);
    const stop = window.setTimeout(() => window.clearInterval(poll), 4000);
    return () => {
      window.clearInterval(poll);
      window.clearTimeout(stop);
    };
  }, []);

  useEffect(() => {
    if (offerStartsRevealed(revealEnabled, delaySeconds)) {
      setOfferRevealed(true);
      return;
    }

    const delayMs = delaySeconds * 1000;
    let startMs = readRevealStartMs(token);
    if (startMs === null) {
      startMs = Date.now();
      writeRevealStartMs(token, startMs);
    }

    const remainingMs = delayMs - (Date.now() - startMs);
    if (remainingMs <= 0) {
      setOfferRevealed(true);
      return;
    }

    const id = window.setTimeout(() => setOfferRevealed(true), remainingMs);
    return () => window.clearTimeout(id);
  }, [revealEnabled, delaySeconds, token]);

  const pageLoadTimeRef = useRef<number>(Date.now());
  const offerRevealedTrackedRef = useRef<boolean>(false);
  const revealTimeRef = useRef<number | null>(null);

  useEffect(() => {
    if (!offerRevealed || offerRevealedTrackedRef.current) return;
    offerRevealedTrackedRef.current = true;
    revealTimeRef.current = Date.now();

    const seconds_since_page_load = Math.max(
      0,
      Math.round((Date.now() - pageLoadTimeRef.current) / 1000)
    );
    const video_time = getActiveVideoTime();

    track("order_offer_revealed", {
      token,
      seconds_since_page_load,
      video_time,
    });
  }, [offerRevealed, token]);

  async function handleAccept() {
    // The admin's look never charges. Yes leads on to the next page, the
    // way it does after a real charge (KIT-024).
    if (preview) {
      router.push(nextHref);
      return;
    }

    const video_time_at_click = getActiveVideoTime();
    const seconds_since_reveal =
      revealTimeRef.current !== null
        ? Math.max(0, Math.round((Date.now() - revealTimeRef.current) / 1000))
        : 0;

    // Records the buyer's choice the moment they make it — separate
    // from purchase_completed, which only fires later (from the Stripe
    // webhook) if the charge actually succeeds.
    track("upsell_accepted", {
      product_key: product.productKey,
      price_variant: product.priceVariant,
      product_name: product.offerName,
      token,
      ...(checkoutSessionId ? { checkout_session_id: checkoutSessionId } : {}),
      video_time_at_click,
      seconds_since_reveal,
    });
    setStatus("processing");
    try {
      const res = await fetch("/api/upsell/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, checkoutSessionId }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.accepted) {
        router.push(nextHref);
        return;
      }

      setStatus("failed");
    } catch {
      setStatus("failed");
    }
  }

  function handleDecline() {
    const video_time_at_click = getActiveVideoTime();
    const seconds_since_reveal =
      revealTimeRef.current !== null
        ? Math.max(0, Math.round((Date.now() - revealTimeRef.current) / 1000))
        : 0;

    track("upsell_declined", {
      product_key: product.productKey,
      price_variant: product.priceVariant,
      product_name: product.offerName,
      token,
      ...(checkoutSessionId ? { checkout_session_id: checkoutSessionId } : {}),
      video_time_at_click,
      seconds_since_reveal,
    });
    router.push(nextHref);
  }

  // Continue after a failed charge — not a decline; do not fire one.
  function handleContinueAfterFailure() {
    router.push(nextHref);
  }

  return {
    status,
    priceLabel,
    offerRevealed,
    handleAccept,
    handleDecline,
    handleContinueAfterFailure,
    acceptDisabled: status === "processing",
  };
}
