import type { UpsellContentId } from "@/lib/upsell/config";

/**
 * KIT-024 (J45, J48, J51): the two offers after the purchase as generic
 * templates. The words are example copy about no product in particular,
 * written to read like a real offer page. A site owner rewrites them and
 * swaps the pictures in /public/template for their own.
 */

/** One piece of the letter between the video and the offer. */
export type LetterPiece =
  | { kind: "lead"; text: string }
  | { kind: "p"; text: string }
  | { kind: "strong"; text: string }
  | { kind: "h2"; text: string }
  | { kind: "figure"; src: string; alt: string; caption: string };

export type TemplateUpsell = {
  /** Name the page's video is filed under in the site's own statistics. */
  videoEmbedId: string;
  /** What the drawn player's clock shows. */
  videoTime: string;
  /** After the buyer's first name: "Sam, your order is confirmed...". */
  headlineNamed: string;
  headlineFallback: string;
  /** The letter under the video: the reason for the offer, in the buyer's words. */
  letter: LetterPiece[];
  bridge: string;
  tagline: string;
  cover: string;
  regularAmount: string;
  regularLabel: string;
  support: string;
  save: string;
  bonuses: { title: string; body: string; value: string; image: string }[];
  guaranteeTitle: string;
  guarantee: string;
  decline: string;
};

export const TEMPLATE_UPSELLS: Record<UpsellContentId, TemplateUpsell> = {
  "upsell-1": {
    videoEmbedId: "template-offer-1",
    videoTime: "0:42 / 9:40",
    headlineNamed:
      "your order is confirmed. Before you go, watch this short video.",
    headlineFallback:
      "Your order is confirmed. Before you go, watch this short video.",
    letter: [
      { kind: "lead", text: "Your order went through, and your guide is waiting in the members area." },
      { kind: "p", text: "Before you open it, I want to show you something." },
      { kind: "p", text: "The guide you just got gives you the method." },
      { kind: "p", text: "It works. You will see that for yourself in the next few days." },
      { kind: "p", text: "But there is one thing a guide cannot do." },
      { kind: "strong", text: "It cannot keep you going after the first week." },
      { kind: "h2", text: "Where most people slow down" },
      { kind: "p", text: "Most people read the guide in one evening." },
      { kind: "p", text: "They try it once or twice, and it works." },
      { kind: "p", text: "Then life gets busy, and the guide sits there." },
      { kind: "p", text: "Not because the method failed." },
      { kind: "p", text: "Because nobody showed them what to do on day two, day five and day twenty." },
      {
        kind: "figure",
        src: "/template/figure-upsell-1.svg",
        alt: "Four weeks drawn as four rising steps, each with its own task",
        caption: "Four weeks, one clear task at a time.",
      },
      { kind: "p", text: "That gap is where most results are lost." },
      { kind: "h2", text: "The complete system closes that gap" },
      { kind: "p", text: "So I built the next step." },
      { kind: "p", text: "It takes the method from your guide and turns it into a day-by-day plan." },
      { kind: "p", text: "Short lessons you can watch in a few minutes." },
      { kind: "p", text: "One clear task for each day." },
      { kind: "p", text: "And a simple way to check your progress, so you always know it is working." },
      { kind: "p", text: "You do not have to plan anything." },
      { kind: "strong", text: "You open the next lesson and do what it says." },
      { kind: "h2", text: "Why I am offering it now" },
      { kind: "p", text: "This is the only page where you will see this price." },
      { kind: "p", text: "You are already a customer. I would rather give you my best price today than pay to find you again later." },
      { kind: "p", text: "Say yes below and it is added to your order with one click." },
      { kind: "p", text: "You do not need to enter your card again." },
    ],
    bridge: "Get the complete system and reach your result in half the time.",
    tagline: "The complete step-by-step system",
    cover: "/template/cover-upsell-1.svg",
    regularAmount: "$497",
    regularLabel: "regular price",
    support: "Every lesson, with lifetime access",
    save: "SAVE 60%",
    bonuses: [
      {
        title: "The Fast-Start Workbook",
        body: "Fill it in as you go and you always know your next step.",
        value: "$49 value",
        image: "/template/cover-upsell-1-bonus-1.svg",
      },
      {
        title: "The Ready-Made Templates",
        body: "Copy them, change the details, and you are done.",
        value: "$49 value",
        image: "/template/cover-upsell-1-bonus-2.svg",
      },
      {
        title: "The Answer Library",
        body: "Clear answers to the questions everybody asks along the way.",
        value: "$49 value",
        image: "/template/cover-upsell-1-bonus-3.svg",
      },
    ],
    guaranteeTitle: "30-day money-back guarantee",
    guarantee:
      "Try it for a full 30 days. If it is not for you, send one email and you get every cent back.",
    decline: "No thanks, I will pass on this one-time offer.",
  },
  "upsell-2": {
    videoEmbedId: "template-offer-2",
    videoTime: "0:18 / 4:05",
    headlineNamed: "one last thing. This goes hand in hand with what you just got.",
    headlineFallback:
      "One last thing. This goes hand in hand with what you just got.",
    letter: [
      { kind: "lead", text: "One last thing before you go to your members area." },
      { kind: "p", text: "You now have everything you need to do this yourself." },
      { kind: "p", text: "Some people enjoy building every piece from scratch." },
      { kind: "p", text: "Most people would rather skip that part and get to the result." },
      { kind: "strong", text: "This is for the second group." },
      { kind: "h2", text: "The part that takes the longest" },
      { kind: "p", text: "The method itself is quick." },
      { kind: "p", text: "What takes time is the setup." },
      { kind: "p", text: "Writing things out. Getting the wording right. Working out what goes where." },
      { kind: "p", text: "It is not hard. It is slow." },
      { kind: "p", text: "And it is the reason many people start a week later than they planned." },
      {
        kind: "figure",
        src: "/template/figure-upsell-2.svg",
        alt: "On the left a long list to build from scratch, on the right the same list already ticked off",
        caption: "Build every piece yourself, or start with all of it done.",
      },
      { kind: "h2", text: "Done for you" },
      { kind: "p", text: "So I packed up everything I use myself." },
      { kind: "p", text: "The examples that already work." },
      { kind: "p", text: "The checklists I follow." },
      { kind: "p", text: "The reference cards I keep beside me." },
      { kind: "p", text: "You copy them, change the details to fit you, and you are ready." },
      { kind: "strong", text: "What would take you a weekend takes about an hour." },
      { kind: "h2", text: "One click, and it is yours" },
      { kind: "p", text: "You will only see this offer on this page." },
      { kind: "p", text: "Say yes below and it is added to your order. You are not asked for your card again." },
    ],
    bridge: "Add the done-for-you pack and skip the setup.",
    tagline: "The done-for-you pack",
    cover: "/template/cover-upsell-2.svg",
    regularAmount: "$197",
    regularLabel: "regular price",
    support: "Ready to use the day you get it",
    save: "SAVE 50%",
    bonuses: [
      {
        title: "The Swipe File",
        body: "Proven examples you can adapt in minutes.",
        value: "$29 value",
        image: "/template/cover-upsell-2-bonus-1.svg",
      },
      {
        title: "The Checklist Pack",
        body: "One page for each step, so nothing gets missed.",
        value: "$29 value",
        image: "/template/cover-upsell-2-bonus-2.svg",
      },
      {
        title: "The Quick Reference Cards",
        body: "The whole method at a glance, to keep beside you.",
        value: "$29 value",
        image: "/template/cover-upsell-2-bonus-3.svg",
      },
    ],
    guaranteeTitle: "30-day money-back guarantee",
    guarantee:
      "Try it for a full 30 days. If it is not for you, send one email and you get every cent back.",
    decline: "No thanks, I do not need this.",
  },
};

/** Example prices for a site that has no products of its own yet. */
export const TEMPLATE_UPSELL_PRICES: Record<UpsellContentId, number> = {
  "upsell-1": 19700,
  "upsell-2": 9700,
};
