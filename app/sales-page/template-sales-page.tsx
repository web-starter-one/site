import Image from "next/image";
import Link from "next/link";
import MetaPixelEvent from "@/components/meta-pixel-event";
import PageViewTracker from "@/lib/tracking/page-view-tracker";
import { kitConfig } from "@/kit.config";
import { sellingHref } from "@/lib/kit/selling-href";
import { CHECKOUT_PREVIEW } from "@/app/checkout/checkout-preview-paths";
import styles from "./sales-page.module.css";
import VideoMeta from "./video-meta";
import CommentsWidget from "./comments-widget";
import StickyBuyBar from "./sticky-buy-bar";
import SalesHeader from "./sales-header";
import SalesEngagementTracker from "./sales-engagement-tracker";
import TemplatePlayer from "./template-player";

/**
 * KIT-018 (J45): the sales page as a generic template.
 * KIT-021 (J48): it reads like a real sales page. The words are a complete
 * example sales letter about no product in particular, and every place for
 * a picture holds an example picture from /public/template. A site owner
 * rewrites the words and swaps the pictures for their own.
 * KIT-034 (J64): the template comes in two layouts. "video" has the video
 * player on top and the comments under it. "letter" has neither: a
 * headline, a subheadline, then the same copy. The letter has no site
 * header either (J73), and it is modeled on the sales page of the
 * Automatic Clients funnel (J75; see the note in sales-page.module.css).
 */

export type TemplateSalesPageProps = {
  isLoggedIn: boolean;
  isAdmin: boolean;
  priceLabel: string;
  productName: string;
  soraVariable?: string;
  sourceSerifVariable?: string;
  /** The typeface of the letter page's headline. */
  barlowVariable?: string;
  /** Light, or dark in the style of a video site. */
  theme?: "light" | "dark";
  /** With the video and the comments, or as a letter without them. */
  layout?: "video" | "letter";
  /** Extra settings for the sticky bar (version 2 shows it differently). */
  stickyBar?: {
    timeoutMs?: number;
    initialVisible?: boolean;
    rememberRevealCookie?: string | null;
  };
};

const BONUSES = [
  // KIT-034 (J79): the first bonus is the app that comes with the product.
  {
    tag: "FREE BONUS #1",
    name: "The Demo App",
    text: "Your daily progress tracker, on your phone and your computer.",
    value: "$47 value",
    cover: "/template/cover-bonus-1.svg",
  },
  {
    tag: "FREE BONUS #2",
    name: "The 7 Common Mistakes",
    text: "The mistakes that hold most people back, and how to skip them.",
    value: "$19 value",
    cover: "/template/cover-bonus-2.svg",
  },
  {
    tag: "FREE BONUS #3",
    name: "The Fix-It Guide",
    text: "What to do when something does not go to plan.",
    value: "$19 value",
    cover: "/template/cover-bonus-3.svg",
  },
];

const QUESTIONS = [
  {
    q: "How long does it take to see a result?",
    a: "Most people see a first result within a few days. The guide shows you exactly what to do first.",
  },
  {
    q: "Do I need any experience?",
    a: "No. The guide starts from zero and takes you through every step in plain words.",
  },
  {
    q: "What do I need to get started?",
    a: "About twenty minutes and what you already have at home. There is nothing else to buy.",
  },
  {
    q: "How do I get access?",
    a: "Right after checkout you get a login to the members area, where everything is waiting for you.",
  },
  {
    q: "What if it does not work for me?",
    a: "You are covered by the 30-day money-back guarantee. Send one email and you get a full refund.",
  },
];

const HEADLINE = "How One Small Change Finally Got Me the Result I Wanted";

// KIT-034 (J78): the old way against the new way. The old way has more
// steps and spells out how much work it is; the new way has few.
const OLD_WAY = [
  "Buy another course",
  "Watch hours of videos",
  "Buy the tools they recommend",
  "Follow every step exactly",
  "Guess at the part nobody explains",
  "Work twice as hard",
];
const NEW_WAY = [
  "Fix the one missing piece",
  "Do the three steps in order",
  "See the result the first time",
];

function OldWayNewWay() {
  return (
    <figure className={`${styles.figure} ${styles.ways}`}>
      <div className={styles.waysGrid}>
        <div className={`${styles.way} ${styles.wayOld}`}>
          <div className={styles.wayHead}>
            <span>The old way</span>
            <b>Doing It the Hard Way</b>
            <span>More work, same result</span>
          </div>
          <ol className={styles.waySteps}>
            {OLD_WAY.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <div className={styles.wayArrow} aria-hidden="true" />
          <div className={styles.wayEnd}>No result. Start over.</div>
        </div>
        <div className={`${styles.way} ${styles.wayNew}`}>
          <div className={styles.wayHead}>
            <span>The new way</span>
            <b>The Simple Method</b>
            <span>Three steps, in order</span>
          </div>
          <ol className={styles.waySteps}>
            {NEW_WAY.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <div className={styles.wayArrow} aria-hidden="true" />
          <div className={styles.wayEnd}>The result you wanted</div>
        </div>
      </div>
      <figcaption className={`${styles.figCaption} ${styles.ui}`}>
        What most people do, and what happens when you fix the one missing piece.
      </figcaption>
    </figure>
  );
}

function Figure({ src, alt, caption }: { src: string; alt: string; caption: string }) {
  return (
    <figure className={styles.figure}>
      <Image
        className={styles.figureArt}
        src={src}
        alt={alt}
        width={1360}
        height={765}
        unoptimized
      />
      <figcaption className={`${styles.figCaption} ${styles.ui}`}>{caption}</figcaption>
    </figure>
  );
}

export default function TemplateSalesPage({
  isLoggedIn,
  isAdmin,
  priceLabel,
  productName,
  soraVariable = "",
  sourceSerifVariable = "",
  barlowVariable = "",
  theme = "light",
  layout = "video",
  stickyBar,
}: TemplateSalesPageProps) {
  const cta = "Get instant access";
  // KIT-033 (J63): the example comments and the example count are part of
  // the template like everything else on it. They show until the site
  // puts its own in their place.
  const showExamples = true;
  // KIT-022: while selling is off only the admin sees this page, and the
  // buy buttons lead on to the checkout's own template.
  const checkoutHref = kitConfig.selling ? "/checkout" : CHECKOUT_PREVIEW;
  const themeClass = theme === "dark" ? styles.pageDark : "";
  const layoutClass = layout === "letter" ? styles.pageLetter : "";
  return (
    <div
      className={`${styles.page} ${themeClass} ${layoutClass} ${soraVariable} ${sourceSerifVariable} ${barlowVariable}`}
    >
      <PageViewTracker />
      {/* Records which sections were seen and the clicks on the buy buttons.
          The template has no video yet, so the video part finds nothing. */}
      <SalesEngagementTracker embedId="template" />
      <MetaPixelEvent event="ViewContent" />

      {layout === "video" ? (
        <>
          <SalesHeader isLoggedIn={isLoggedIn} isAdmin={isAdmin} />
          <div className={styles.theater}>
            <div className={styles.player}>
              <TemplatePlayer />
            </div>
          </div>
        </>
      ) : (
        /* PRE-HEADLINE / HEADLINE / SUBHEADLINE. No site header on the letter. */
        <header className={styles.letterHero}>
          <div className={styles.letterHeroInner}>
            <p className={styles.letterPre}>
              <span>For anyone who has tried everything and still has not got the result...</span>
            </p>
            <h1 className={styles.letterHeadline}>
              How <span className={styles.letterMark}>One Small Change</span> Finally Got Me{" "}
              <span className={styles.letterMark}>the Result I Wanted</span>
            </h1>
            <p className={styles.letterSub}>
              The One Small Thing Every Guide Leaves Out, And{" "}
              <span className={styles.letterUnderline}>The Three Steps That Fix It</span>, Even If
              Nothing Has Worked For You Before
            </p>
          </div>
        </header>
      )}

      <main className={styles.main}>
        {layout === "video" ? (
          <>
            {/* TITLE / CHANNEL */}
            <div className={styles.watchMeta}>
              <h1 className={styles.vtitle}>{HEADLINE}</h1>
              <VideoMeta showExamples={showExamples} />
            </div>

            {/* COMMENTS */}
            <CommentsWidget examples={showExamples} />
          </>
        ) : null}

        {/* ARTICLE */}
        <article className={styles.article}>
          <p className={styles.leadIn}>A year ago I almost gave up.</p>
          <p>I had tried everything.</p>
          <p>The courses. The tools. The advice from people who made it look easy.</p>
          <p>I did what they said, step by step.</p>
          <p>And I still could not get the result I wanted.</p>
          <p>Maybe you know the feeling.</p>
          <p>You put in the hours.</p>
          <p>You follow the instructions.</p>
          <p>And somehow it still does not work for you the way it works for them.</p>
          <p>For a long time I thought the problem was me.</p>
          <p>
            <strong>It was not.</strong>
          </p>

          <h2 data-track-section="story">The real reason it was not working</h2>
          <p>One evening I was ready to quit for good.</p>
          <p>Before I did, I sat down and went back through everything I had tried.</p>
          <p>Every guide. Every video. Every note I had taken.</p>
          <p>That is when I saw it.</p>
          <p>
            <span className={styles.hl}>Every one of them left out the same small thing.</span>
          </p>
          <p>Not because it was a secret.</p>
          <p>
            Because the people teaching it had done it for so long that they no longer noticed
            they were doing it.
          </p>
          <p>To them it was obvious.</p>
          <p>To a beginner it was invisible.</p>

          <OldWayNewWay />

          <p>Without that one piece, nothing else works the way it should.</p>
          <p>You can work twice as hard and get the same result.</p>
          <p>You can buy better tools and get the same result.</p>
          <p>
            <strong>With it, everything else starts to work.</strong>
          </p>

          <h2>The small change that fixed it</h2>
          <p>The next morning I tried it.</p>
          <p>It took about ten minutes.</p>
          <p>I did not expect much.</p>
          <p>But the result was better than anything I had managed in months.</p>
          <p>I tried it again the next day.</p>
          <p>Same thing.</p>
          <p>By the end of the week I knew it was not luck.</p>
          <p>Here is what surprised me most.</p>
          <p>It is not complicated.</p>
          <p>You do not need special tools.</p>
          <p>You do not need more time.</p>
          <p>
            <span className={styles.hl}>You only need to do three things in the right order.</span>
          </p>

          <Figure
            src="/template/figure-2.svg"
            alt="Three steps in a row: start here, do this next, see the result"
            caption="The whole method comes down to three simple steps."
          />

          <p>Do them out of order and you are back where you started.</p>
          <p>
            <span className={styles.hl}>Do them in order and it works the first time.</span>
          </p>
          <p>That is the part nobody had told me.</p>

          <h2>What happened next</h2>
          <p>I showed it to a friend who was stuck in the same place.</p>
          <p>She got it on her second try.</p>
          <p>Then I showed a few more people.</p>
          <p>Different ages. Different starting points. Some of them complete beginners.</p>
          <p>It worked for them too.</p>

          <Figure
            src="/template/figure-3.svg"
            alt="A bar chart with three low bars before and three rising bars after"
            caption="Before and after the change."
          />

          <p>That is when I decided to write it all down.</p>
          <p>Every step.</p>
          <p>Every mistake I made along the way, so you can skip them.</p>
          <p>In plain words, with nothing left out this time.</p>

          <h2>What you need to get started</h2>
          <p>You do not need experience.</p>
          <p>You do not need expensive equipment.</p>
          <p>You need about twenty minutes and the willingness to try it once.</p>
          <p>I put the whole method into one short guide you can follow the same day you get it.</p>
          <p>
            <strong>And you can start right now.</strong>
          </p>
        </article>

        {/* BRIDGE */}
        <section className={styles.bridge}>
          <h2>
            The simple method that finally makes it work,{" "}
            <span className={styles.bridgeOrange}>even if nothing else has.</span>
          </h2>
        </section>

        {/* OFFER */}
        <section className={styles.offer} id="offer">
          <div className={styles.offerCard} id="offer-card" data-track-section="offer">
            <div className={styles.offerHero}>
              <div className={styles.cover} aria-hidden="true">
                <Image src="/template/cover-main.svg" alt="" width={96} height={128} unoptimized />
              </div>
              <div>
                <h3>{productName}</h3>
                <p className={`${styles.tag} ${styles.ui}`}>
                  The complete step-by-step guide to getting the result, even if nothing has
                  worked for you before.
                </p>
                <p className={`${styles.val} ${styles.ui}`}>
                  <s>$49 value</s>
                </p>
              </div>
            </div>

            <div className={`${styles.stackLabel} ${styles.ui}`}>YOU ALSO GET 3 FREE BONUSES</div>

            <div className={styles.stack} data-track-section="bonuses">
              {BONUSES.map((bonus) => (
                <div className={styles.bonus} key={bonus.tag}>
                  <span className={`${styles.btag} ${styles.ui}`}>{bonus.tag}</span>
                  <div className={styles.bBody}>
                    <div className={styles.mini} aria-hidden="true">
                      <Image src={bonus.cover} alt="" width={52} height={69} unoptimized />
                    </div>
                    <div>
                      <b className={styles.ui}>{bonus.name}</b>
                      <span>{bonus.text}</span>
                    </div>
                  </div>
                  <div className={`${styles.bval} ${styles.ui}`}>
                    <s>{bonus.value}</s>
                    <em>FREE TODAY</em>
                  </div>
                </div>
              ))}
            </div>

            <div className={styles.priceBlock}>
              <div className={`${styles.totline} ${styles.ui}`}>
                Total value: <s>$134</s>
              </div>
              <div className={`${styles.today} ${styles.ui}`}>GET EVERYTHING FOR</div>
              <div className={`${styles.now} ${styles.ui}`}>{priceLabel}</div>
              <div className={styles.note}>One payment. Yours to keep.</div>
            </div>

            <Link
              className={`${styles.cta} ${styles.ui}`}
              href={checkoutHref}
              id="cta-main"
              data-buy-control="offer_card"
            >
              {cta}
            </Link>

            <div className={`${styles.trust} ${styles.ui}`}>
              <span>Secure checkout</span>
              <span>30-day money-back guarantee</span>
            </div>

            <div className={styles.guarantee} data-track-section="guarantee">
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
                <b className={styles.ui}>30-day money-back guarantee</b>
                Try it for a full 30 days. If it is not for you, send one email and you get
                every cent back.
              </p>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className={styles.faq}>
          <h2 className={styles.ui}>Questions people ask</h2>
          {QUESTIONS.map((item) => (
            <details key={item.q}>
              <summary className={styles.ui}>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </section>

        {/* FINAL CTA */}
        <section className={styles.finalCta} data-track-section="final_cta">
          <p>
            You can keep doing what you have been doing. Or you can try the one change that
            made the difference.
          </p>
          <Link
            className={`${styles.cta} ${styles.ui}`}
            href={checkoutHref}
            data-buy-control="final_cta"
          >
            {cta} for {priceLabel}
          </Link>
        </section>

        <footer className={styles.footer}>
          <nav aria-label="Legal">
            <Link href={sellingHref("/terms")}>Terms</Link>
            <Link href={sellingHref("/privacy")}>Privacy</Link>
            <Link href={sellingHref("/refund-policy")}>Refund Policy</Link>
          </nav>
          <div className={styles.cop}>
            &copy; {new Date().getFullYear()} {kitConfig.siteName}
          </div>
        </footer>
      </main>

      <StickyBuyBar
        priceLabel={priceLabel}
        productName={productName}
        ctaLabel={cta}
        href={checkoutHref}
        buyControl="sticky_bar"
        {...stickyBar}
      />
    </div>
  );
}
