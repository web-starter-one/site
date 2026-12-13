"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { track } from "@/lib/tracking/track";
import styles from "./sales-page.module.css";

// In production: fire on the sales video's own CTA-timestamp event instead
// of a flat timer, once the real video is wired in.
export const CTA_TIMEOUT_MS = 240000;
export const V2_CTA_TIMEOUT_MS = 426000; // 7:06

const REVEAL_COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

type Props = {
  priceLabel: string;
  /** Defaults match the main product sales page. */
  productName?: string;
  ctaLabel?: string;
  href?: string;
  /**
   * When set, the CTA is a button (one-click upsell) instead of a Link.
   * Sales page omits this and keeps the /checkout link.
   */
  onCtaClick?: () => void;
  ctaDisabled?: boolean;
  /**
   * When false, the bar stays hidden (upsell pre-reveal). Sales page
   * leaves this unset so the bar can activate on its own.
   */
  enabled?: boolean;
  /**
   * Upsell: omit the product title line so the bar doesn't repeat the
   * page H1. Shows price + guarantee only.
   */
  priceOnly?: boolean;
  /** Optional product cover thumbnail on the left of the bar. */
  thumbSrc?: string;
  /**
   * Upsell: don't raise the bar until the reader has scrolled at least
   * this many pixels (keeps it off the first screen under the video).
   */
  minScrollY?: number;
  /** Sales-page buy-click tracking. Omit on other callers. */
  buyControl?: string;
  /** Order page token for order_sticky_bar_shown tracking. */
  token?: string;
  /**
   * Upsell: once minScrollY is met, show the bar immediately (and keep
   * it up while reading the product). Still hides while #offer-card is
   * on screen. Sales page leaves this unset and uses offer-near / timeout.
   */
  showOnceScrolled?: boolean;
  /** Flat timeout before reveal in ms (default CTA_TIMEOUT_MS). */
  timeoutMs?: number;
  /** If true, show sticky bar immediately on mount (e.g. returning visitor). */
  initialVisible?: boolean;
  /** First-party cookie name to set (30 days) when the bar is revealed. */
  rememberRevealCookie?: string | null;
};

export default function StickyBuyBar({
  priceLabel,
  productName = "Demo Main Product",
  ctaLabel = "Get instant access",
  href = "/checkout",
  onCtaClick,
  ctaDisabled = false,
  enabled = true,
  priceOnly = false,
  thumbSrc,
  minScrollY = 0,
  showOnceScrolled = false,
  buyControl,
  token,
  timeoutMs = CTA_TIMEOUT_MS,
  initialVisible = false,
  rememberRevealCookie = null,
}: Props) {
  const [visible, setVisible] = useState(initialVisible);
  const [scrollOk, setScrollOk] = useState(minScrollY <= 0);
  const activatedRef = useRef(false);
  const offerCardInViewRef = useRef(false);
  const mountTimeRef = useRef<number>(Date.now());
  const triggerRef = useRef<"scroll" | "timeout" | "initial">(
    initialVisible ? "initial" : "scroll"
  );
  const shownTrackedRef = useRef<boolean>(false);
  const rememberRevealCookieRef = useRef(rememberRevealCookie);
  rememberRevealCookieRef.current = rememberRevealCookie;

  function persistRevealCookie() {
    const name = rememberRevealCookieRef.current;
    if (!name) return;
    document.cookie = `${name}=1; path=/; max-age=${REVEAL_COOKIE_MAX_AGE}; SameSite=Lax`;
  }

  useEffect(() => {
    if (!enabled || minScrollY <= 0) {
      setScrollOk(minScrollY <= 0);
      return;
    }
    const check = () => {
      const ok = window.scrollY >= minScrollY;
      setScrollOk(ok);
      if (showOnceScrolled && ok && !offerCardInViewRef.current) {
        setVisible(true);
        persistRevealCookie();
      }
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, [enabled, minScrollY, showOnceScrolled]);

  // Mirrors the mockup's own vanilla-JS behavior 1:1: the bar appears once
  // the reader nears the offer section OR after a flat delay, whichever
  // comes first; it tucks away again while the offer card's own CTA is
  // on screen (so two identical buttons never stack), and comes back once
  // that card scrolls past.
  useEffect(() => {
    if (!enabled) {
      setVisible(false);
      activatedRef.current = false;
      offerCardInViewRef.current = false;
      return;
    }

    const show = () => {
      if (!offerCardInViewRef.current) {
        setVisible(true);
        persistRevealCookie();
      }
    };

    if (initialVisible) {
      show();
    }

    const offerEl = document.getElementById("offer");
    const offerCardEl = document.getElementById("offer-card");

    let offerObserver: IntersectionObserver | undefined;
    // Upsell with showOnceScrolled arms from scroll alone — skip the
    // offer-near observer so a collapsed layout can't raise the bar on
    // the first screen.
    if (offerEl && !showOnceScrolled) {
      offerObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              triggerRef.current = "scroll";
              show();
              offerObserver?.disconnect();
            }
          });
        },
        { rootMargin: "0px 0px -35% 0px" }
      );
      offerObserver.observe(offerEl);
    }

    const timeoutId = showOnceScrolled || initialVisible
      ? undefined
      : window.setTimeout(() => {
          triggerRef.current = "timeout";
          show();
        }, timeoutMs);

    let cardObserver: IntersectionObserver | undefined;
    if (offerCardEl) {
      cardObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              activatedRef.current = true;
              offerCardInViewRef.current = true;
              setVisible(false);
            } else if (activatedRef.current || showOnceScrolled) {
              offerCardInViewRef.current = false;
              if (showOnceScrolled) {
                if (window.scrollY >= minScrollY) setVisible(true);
              } else {
                setVisible(true);
              }
            }
          });
        },
        { threshold: 0.5 }
      );
      cardObserver.observe(offerCardEl);
    }

    return () => {
      offerObserver?.disconnect();
      cardObserver?.disconnect();
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, [enabled, showOnceScrolled, minScrollY, timeoutMs, initialVisible]);

  const showBar = Boolean(visible && enabled && scrollOk);

  useEffect(() => {
    if (!showBar || shownTrackedRef.current) return;
    shownTrackedRef.current = true;
    if (token) {
      track("order_sticky_bar_shown", { token });
    } else {
      const seconds_since_landing = Math.max(
        0,
        Math.round((Date.now() - mountTimeRef.current) / 1000)
      );
      track("sales_sticky_bar_shown", {
        trigger: triggerRef.current,
        seconds_since_landing,
      });
    }
  }, [showBar, token]);

  return (
    <div
      className={`${styles.stickyCta} ${showBar ? styles.stickyCtaShow : ""}`}
      role="region"
      aria-label={ctaLabel}
      aria-hidden={!showBar}
    >
      {thumbSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumbSrc}
          alt=""
          width={40}
          height={54}
          className={styles.stickyThumb}
        />
      ) : null}
      <div className={styles.sTxt}>
        {priceOnly ? (
          <>
            <b className={styles.ui}>{priceLabel}</b>
            <span className={styles.ui}>30-day money-back guarantee</span>
          </>
        ) : (
          <>
            <b className={styles.ui}>
              {thumbSrc ? null : (
                <span className={styles.sTxtLead}>Get the </span>
              )}
              {productName}
            </b>
            <span className={styles.ui}>
              <span className={styles.sTxtPrice}>{priceLabel}</span>
              {" "}&middot; 30-day guarantee
            </span>
          </>
        )}
      </div>
      {onCtaClick ? (
        <button
          type="button"
          className={`${styles.stickyCtaAction} ${styles.ui}`}
          onClick={onCtaClick}
          disabled={ctaDisabled}
          tabIndex={showBar ? 0 : -1}
          {...(buyControl ? { "data-buy-control": buyControl } : {})}
        >
          {ctaLabel}
        </button>
      ) : (
        <Link
          href={href}
          className={styles.ui}
          tabIndex={showBar ? 0 : -1}
          {...(buyControl ? { "data-buy-control": buyControl } : {})}
        >
          {ctaLabel}
        </Link>
      )}
    </div>
  );
}
