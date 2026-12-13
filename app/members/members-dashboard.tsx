"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PurchaseSheet from "@/components/purchase-sheet";
import { track } from "@/lib/tracking/track";
import styles from "./members-area.module.css";

// KIT-028 (J55): the product cards on the members home, one under the
// other: the picture, the name, one line saying what it is, and what the
// member can do with it. A product the member owns opens. One they do not own can be
// bought from here while the site is selling; otherwise it is locked. The
// app is one of the cards.

export type DashboardProduct = {
  slug: string;
  title: string;
  /** One short line under the name. */
  summary: string;
  description: string;
  /** The card's picture. */
  thumbnailSrc: string | null;
  /** The product's own picture, for the purchase sheet. */
  sheetImageSrc: string | null;
  href: string;
  openLabel: string;
  state: "open" | "buy" | "subscribe" | "locked";
  /** Whole dollars, e.g. "$97". Null when the site has no price for it. */
  priceLabel: string | null;
};

/** The monthly plan, shown on the app's card while the plan is on. */
export type DashboardPlan = {
  title: string;
  description: string;
  imageSrc: string | null;
  /** The monthly price, e.g. "$9". */
  priceLabel: string | null;
  trialDays: number;
  /** False when the member has had the plan before (no second trial). */
  eligibleForTrial: boolean;
};

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="10" width="16" height="12" rx="2" fill="currentColor" />
      <path
        d="M8 10V7a4 4 0 0 1 8 0v3"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
    </svg>
  );
}

export default function MembersDashboard({
  products,
  plan,
  initialBuySlug,
  initialSubscribe,
}: {
  products: DashboardProduct[];
  plan: DashboardPlan;
  initialBuySlug: string | null;
  initialSubscribe: boolean;
}) {
  const router = useRouter();
  const [openedBySlug, setOpenedBySlug] = useState<Record<string, boolean>>({});
  const [buySlug, setBuySlug] = useState<string | null>(initialBuySlug);
  const [subscribeOpen, setSubscribeOpen] = useState(initialSubscribe);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [buySuccess, setBuySuccess] = useState(false);
  const [subscribeSuccess, setSubscribeSuccess] = useState<
    null | "trial" | "paid"
  >(null);

  useEffect(() => {
    setBuySlug(initialBuySlug);
    setSubscribeOpen(initialSubscribe);
    setBuySuccess(false);
    setSubscribeSuccess(null);
    if (initialBuySlug) {
      try {
        track("members_buy_sheet_opened", { product_key: initialBuySlug });
      } catch {}
    }
    if (initialSubscribe) {
      try {
        track("members_fire_sheet_opened");
      } catch {}
    }
  }, [initialBuySlug, initialSubscribe]);

  const buyProduct = buySlug
    ? products.find((p) => p.slug === buySlug) ?? null
    : null;
  const appProduct = products.find((p) => p.state === "subscribe") ?? null;

  const clearQuery = useCallback(() => {
    router.replace("/members", { scroll: false });
  }, [router]);

  function closeBuy() {
    const wasSuccess = buySuccess;
    setBuySlug(null);
    setBuySuccess(false);
    setError(null);
    clearQuery();
    if (wasSuccess) router.refresh();
  }

  function closeSubscribe() {
    const wasSuccess = subscribeSuccess !== null;
    setSubscribeOpen(false);
    setSubscribeSuccess(null);
    setError(null);
    clearQuery();
    if (wasSuccess) router.refresh();
  }

  async function openCheckoutFallback(slug: string) {
    const response = await fetch("/api/members/product-checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug }),
    });
    const data = (await response.json().catch(() => null)) as {
      url?: string;
      error?: string;
    } | null;
    if (data?.url) {
      window.location.assign(data.url);
      return;
    }
    setError(data?.error ?? "Could not open checkout.");
    setBusy(false);
  }

  async function handleBuyConfirm() {
    if (!buyProduct) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/members/product-purchase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: buyProduct.slug }),
      });
      const data = (await response.json().catch(() => null)) as {
        purchased?: boolean;
        alreadyOwned?: boolean;
        reason?: string;
        error?: string;
      } | null;

      if (data?.purchased || data?.alreadyOwned) {
        setOpenedBySlug((prev) => ({ ...prev, [buyProduct.slug]: true }));
        setBusy(false);
        setBuySuccess(true);
        try {
          track("members_buy_completed", { product_key: buyProduct.slug });
        } catch {}
        clearQuery();
        return;
      }

      if (
        data?.reason === "charge_failed" ||
        data?.reason === "no_card" ||
        data?.reason === "not_completed" ||
        response.status === 402
      ) {
        try {
          track("members_buy_failed", {
            product_key: buyProduct.slug,
            reason: data?.reason ?? "charge_failed",
          });
        } catch {}
        await openCheckoutFallback(buyProduct.slug);
        return;
      }

      try {
        track("members_buy_failed", {
          product_key: buyProduct.slug,
          reason: data?.error ?? "failed",
        });
      } catch {}
      setError(data?.error ?? "Could not complete purchase.");
      setBusy(false);
    } catch {
      try {
        track("members_buy_failed", {
          product_key: buyProduct.slug,
          reason: "exception",
        });
      } catch {}
      setError("Could not complete purchase.");
      setBusy(false);
    }
  }

  async function handleSubscribeConfirm() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/members/plan-subscribe", {
        method: "POST",
      });
      const data = (await response.json().catch(() => null)) as {
        started?: boolean;
        alreadyActive?: boolean;
        trial?: boolean;
        reason?: string;
        error?: string;
      } | null;

      if (data?.started || data?.alreadyActive) {
        if (appProduct) {
          setOpenedBySlug((prev) => ({ ...prev, [appProduct.slug]: true }));
        }
        setBusy(false);
        setSubscribeSuccess(data.trial === true ? "trial" : "paid");
        try {
          track("members_fire_subscribed", { trial: data.trial === true });
        } catch {}
        clearQuery();
        return;
      }

      setError(data?.error ?? "Could not start the plan.");
      setBusy(false);
    } catch {
      setError("Could not start the plan.");
      setBusy(false);
    }
  }

  const monthly = plan.priceLabel ? `${plan.priceLabel} a month` : "the monthly price";

  return (
    <>
      <ol className={styles.list}>
        {products.map((product) => {
          const state = openedBySlug[product.slug] ? "open" : product.state;
          return (
            <li className={styles.card} key={product.slug}>
              <span className={styles.thumb}>
                {product.thumbnailSrc ? (
                  <Image
                    src={product.thumbnailSrc}
                    alt=""
                    fill
                    sizes="(min-width: 681px) 304px, 100vw"
                    unoptimized={product.thumbnailSrc.endsWith(".svg")}
                  />
                ) : null}
              </span>
              <div className={styles.copy}>
                <h2>{product.title}</h2>
                <p className={styles.summary}>{product.summary}</p>
                {state === "open" ? (
                  <Link
                    className={styles.action}
                    href={product.href}
                    onClick={() => {
                      try {
                        track("members_product_opened", {
                          product_key: product.slug,
                          owned: true,
                        });
                      } catch {}
                    }}
                  >
                    {product.openLabel}
                  </Link>
                ) : state === "buy" ? (
                  <button
                    type="button"
                    className={styles.action}
                    onClick={() => {
                      setError(null);
                      setBuySuccess(false);
                      setBuySlug(product.slug);
                      try {
                        track("members_buy_sheet_opened", {
                          product_key: product.slug,
                        });
                      } catch {}
                    }}
                  >
                    Buy
                  </button>
                ) : state === "subscribe" ? (
                  <button
                    type="button"
                    className={styles.action}
                    onClick={() => {
                      setError(null);
                      setSubscribeSuccess(null);
                      setSubscribeOpen(true);
                      try {
                        track("members_fire_sheet_opened");
                      } catch {}
                    }}
                  >
                    {plan.eligibleForTrial ? "Start free trial" : "Subscribe"}
                  </button>
                ) : (
                  <p className={styles.locked}>
                    <LockIcon />
                    Locked
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {buyProduct ? (
        <PurchaseSheet
          open={Boolean(buySlug)}
          onClose={closeBuy}
          title={buyProduct.title}
          description={buyProduct.description}
          priceAmount={buyProduct.priceLabel ?? ""}
          priceSuffix=" one time"
          thumbnailSrc={buyProduct.sheetImageSrc}
          thumbnailAlt={buyProduct.title}
          ctaLabel="Get instant access"
          finePrint="Delivered instantly to your members area. Billed to your card on file."
          busy={busy}
          error={error}
          onConfirm={handleBuyConfirm}
          success={
            buySuccess
              ? {
                  headline: "Purchase successful",
                  detail: buyProduct.title,
                  body: "It is in your members area now.",
                  ctaLabel: "Open it now",
                  onCta: () => {
                    router.push(buyProduct.href);
                  },
                }
              : null
          }
        />
      ) : null}

      {appProduct ? (
        <PurchaseSheet
          open={subscribeOpen}
          onClose={closeSubscribe}
          title={plan.title}
          description={plan.description}
          priceAmount={plan.eligibleForTrial ? "$0" : (plan.priceLabel ?? "")}
          priceSuffix={plan.eligibleForTrial ? " today" : "/month"}
          thumbnailSrc={plan.imageSrc}
          thumbnailAlt={plan.title}
          ctaLabel={
            plan.eligibleForTrial
              ? `Try it free for ${plan.trialDays} days`
              : `Subscribe for ${monthly}`
          }
          finePrint={
            plan.eligibleForTrial
              ? `Free for ${plan.trialDays} days, then ${monthly}. Cancel anytime. Billed to your card on file.`
              : "Billed to your card on file. Cancel anytime."
          }
          busy={busy}
          error={error}
          onConfirm={handleSubscribeConfirm}
          success={
            subscribeSuccess === "trial"
              ? {
                  headline: "Your free trial has started",
                  body: `You have full access for ${plan.trialDays} days. After that it is ${monthly} unless you cancel.`,
                  ctaLabel: appProduct.openLabel,
                  onCta: () => {
                    router.push(appProduct.href);
                  },
                }
              : subscribeSuccess === "paid"
                ? {
                    headline: "You're subscribed",
                    body: "You have full access.",
                    ctaLabel: appProduct.openLabel,
                    onCta: () => {
                      router.push(appProduct.href);
                    },
                  }
                : null
          }
        />
      ) : null}
    </>
  );
}
