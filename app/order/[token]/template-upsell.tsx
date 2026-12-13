"use client";

import Link from "next/link";
import Image from "next/image";
import { kitConfig } from "@/kit.config";
import { sellingHref } from "@/lib/kit/selling-href";
import StickyBuyBar from "@/app/sales-page/sticky-buy-bar";
import TemplatePlayer from "@/app/sales-page/template-player";
import styles from "@/app/sales-page/sales-page.module.css";
import SalesEngagementTracker from "@/app/sales-page/sales-engagement-tracker";
import PageViewTracker from "@/lib/tracking/page-view-tracker";
import type { UpsellOfferReveal } from "@/lib/upsell/config";
import type { TemplateUpsell } from "@/lib/sales/template-upsells";
import { useUpsellOffer, type UpsellOfferProduct } from "@/lib/upsell/use-upsell-offer";
import AcceptButton from "./accept-button";
import DeclineLink from "./decline-link";

/**
 * KIT-024 (J45, J48, J51): one page for every offer after the purchase, as
 * a generic template: the headline, the video's place, a letter with a
 * picture, then the offer. The words and pictures come from
 * lib/sales/template-upsells.ts. The video's place is the drawn player the
 * sales page uses. How the offer is accepted, declined and charged is
 * unchanged (lib/upsell/use-upsell-offer.ts).
 */

type Props = {
  token: string;
  checkoutSessionId: string;
  product: UpsellOfferProduct;
  nextHref: string;
  preview?: boolean;
  buyerFirstName?: string | null;
  offerReveal?: UpsellOfferReveal;
  content: TemplateUpsell;
};

/** Slot size for the offer cover and bonus thumbs (CSS displays 96px / 52px). */
const COVER = { width: 144, height: 193 } as const;

/** Past the masthead plus most of a 16:9 player on a phone. */
const STICKY_MIN_SCROLL_Y = 390;

export default function TemplateUpsell({
  token,
  checkoutSessionId,
  product,
  nextHref,
  preview = false,
  buyerFirstName = null,
  offerReveal,
  content,
}: Props) {
  const {
    status,
    priceLabel,
    offerRevealed,
    handleAccept,
    handleDecline,
    handleContinueAfterFailure,
    acceptDisabled,
  } = useUpsellOffer({
    token,
    checkoutSessionId,
    product,
    nextHref,
    preview,
    offerReveal,
    moneyFractionDigits: 0,
  });

  if (status === "failed") {
    return (
      <div className={`${styles.page} ${styles.upsellPage}`}>
        <main className={styles.main}>
          <div className={styles.watchMeta}>
            <p className={styles.desc}>
              We could not charge your saved card for this one. Your first
              order is safe either way.
            </p>
            <button
              type="button"
              onClick={handleContinueAfterFailure}
              className={`${styles.cta} ${styles.ui}`}
            >
              Continue
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className={`${styles.page} ${styles.upsellPage}`}>
      <PageViewTracker />
      <div className={styles.upsellMasthead}>
        <h1 className={styles.upsellHeadline}>
          {buyerFirstName ? (
            <>
              {buyerFirstName}, {content.headlineNamed}
            </>
          ) : (
            content.headlineFallback
          )}
        </h1>
      </div>

      <div className={styles.theater}>
        <div className={styles.player}>
          <TemplatePlayer time={content.videoTime} />
        </div>
        {/* Records the clicks on this page. The template has no video yet,
            so the video part finds nothing. */}
        <SalesEngagementTracker embedId={content.videoEmbedId} token={token} />
      </div>

      {offerRevealed ? (
        <>
          <main className={styles.main}>
            <article className={styles.article}>
              {content.letter.map((piece, index) => {
                if (piece.kind === "h2") {
                  return <h2 key={index}>{piece.text}</h2>;
                }
                if (piece.kind === "figure") {
                  return (
                    <figure className={styles.figure} key={index}>
                      <Image
                        className={styles.figureArt}
                        src={piece.src}
                        alt={piece.alt}
                        width={1360}
                        height={765}
                        unoptimized
                      />
                      <figcaption className={`${styles.figCaption} ${styles.ui}`}>
                        {piece.caption}
                      </figcaption>
                    </figure>
                  );
                }
                if (piece.kind === "strong") {
                  return (
                    <p key={index}>
                      <strong>{piece.text}</strong>
                    </p>
                  );
                }
                return (
                  <p
                    key={index}
                    className={piece.kind === "lead" ? styles.leadIn : undefined}
                  >
                    {piece.text}
                  </p>
                );
              })}
            </article>
            <div>
              <h2 className={styles.upsellH2}>{content.bridge}</h2>

              <section
                className={`${styles.offer} ${styles.upsellOfferBand}`}
                id="offer"
              >
                <div className={styles.offerInner}>
                  <div className={styles.offerCard} id="offer-card">
                    <div className={styles.offerHero}>
                      <div className={styles.cover}>
                        <Image
                          src={content.cover}
                          alt={product.name}
                          width={COVER.width}
                          height={COVER.height}
                          sizes="96px"
                          unoptimized
                        />
                      </div>
                      <div>
                        <h3>{product.name}</h3>
                        <p className={`${styles.tag} ${styles.ui}`}>
                          {content.tagline}
                        </p>
                        <p className={`${styles.val} ${styles.ui}`}>
                          <s>{content.regularAmount}</s> {content.regularLabel}
                        </p>
                      </div>
                    </div>

                    <div className={`${styles.stackLabel} ${styles.ui}`}>
                      PLUS GET {content.bonuses.length} FREE BONUSES
                    </div>

                    <div className={styles.stack}>
                      {content.bonuses.map((item, index) => (
                        <div className={styles.bonus} key={item.title}>
                          <span className={`${styles.btag} ${styles.ui}`}>
                            FREE BONUS #{index + 1}
                          </span>
                          <div className={styles.bBody}>
                            <div className={styles.mini}>
                              <Image
                                src={item.image}
                                alt={item.title}
                                width={COVER.width}
                                height={COVER.height}
                                sizes="96px"
                                unoptimized
                              />
                            </div>
                            <div>
                              <b className={styles.ui}>{item.title}</b>
                              <span>{item.body}</span>
                            </div>
                          </div>
                          <div className={`${styles.bval} ${styles.ui}`}>
                            <span>{item.value}</span>
                            <em>FREE TODAY</em>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className={styles.u1Price}>
                      <div className={styles.u1PriceStack}>
                        <span className={styles.u1PriceLabel}>GET</span>
                        <span className={styles.u1PriceName}>{product.name}</span>
                        <span className={styles.u1PriceSupport}>
                          {content.support}
                        </span>
                      </div>

                      <div className={styles.u1Plus}>
                        <span>PLUS</span>
                      </div>
                      <div className={styles.u1Bonuses}>
                        {content.bonuses.length} FREE BONUSES
                      </div>

                      <div className={styles.u1PriceCard}>
                        <span className={styles.u1PriceLabel}>TODAY FOR JUST</span>
                        <span className={styles.u1Was}>{content.regularAmount}</span>
                        <span className={styles.u1PriceNow}>{priceLabel}</span>
                        <span className={styles.u1Save}>{content.save}</span>
                      </div>

                      <AcceptButton
                        status={status}
                        disabled={acceptDisabled}
                        onAccept={handleAccept}
                      >
                        YES, ADD THIS TO MY ORDER!
                      </AcceptButton>

                      <div className={`${styles.trust} ${styles.ui}`}>
                        <span>Secure checkout</span>
                        <span>30-day money-back guarantee</span>
                      </div>
                    </div>

                    <div className={styles.guarantee}>
                      <div className={styles.gIc} aria-hidden="true">
                        <svg
                          width="26"
                          height="26"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z" />
                          <path d="M9 12l2.2 2.2L15.5 10" />
                        </svg>
                      </div>
                      <p>
                        <b className={styles.ui}>{content.guaranteeTitle}</b>
                        {content.guarantee}
                      </p>
                    </div>
                  </div>

                  <DeclineLink status={status} onDecline={handleDecline}>
                    {content.decline}
                  </DeclineLink>
                </div>
              </section>
            </div>

            <footer className={styles.footer}>
              <nav aria-label="Legal">
                <Link href={sellingHref("/terms")}>Terms</Link>
                <Link href={sellingHref("/privacy")}>Privacy</Link>
                <Link href={sellingHref("/refund-policy")}>Refund Policy</Link>
                <a href={`mailto:${kitConfig.supportEmail}`}>Contact</a>
              </nav>
              <div className={styles.cop}>
                &copy; {new Date().getFullYear()} {kitConfig.siteName}
              </div>
            </footer>
          </main>

          <StickyBuyBar
            productName={product.name}
            priceLabel={priceLabel}
            ctaLabel="Add to My Order"
            onCtaClick={handleAccept}
            ctaDisabled={acceptDisabled}
            enabled
            minScrollY={STICKY_MIN_SCROLL_Y}
            showOnceScrolled
            token={token}
          />
        </>
      ) : null}
    </div>
  );
}
