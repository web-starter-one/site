import type { PriceVariant, ProductKey } from "@/lib/products/keys";
import {
  UPSELL_1_KEY,
  UPSELL_2_KEY,
  FRONTEND_PRODUCT_KEY,
  isProductKey,
} from "@/lib/products/keys";

export type UpsellOfferReveal = {
  enabled: boolean;
  /** Seconds after mount before content below the VSL (and the sticky bar) appear. */
  delaySeconds: number;
};

/** Selects the page component in `app/order/[token]/page.tsx`. */
export type UpsellContentId = "upsell-1" | "upsell-2";

export type UpsellPageConfig = {
  token: string;
  key: ProductKey;
  variant: PriceVariant;
  offerReveal: UpsellOfferReveal;
  content: UpsellContentId;
};

// Opaque URL tokens — generated once, stored as constants, never at runtime.
export const UPSELL_1_ORDER_TOKEN = "k7m2qx";
export const UPSELL_2_ORDER_TOKEN = "n4wp8c";

export const UPSELL_PAGES: UpsellPageConfig[] = [
  {
    token: UPSELL_1_ORDER_TOKEN,
    key: UPSELL_1_KEY,
    variant: "upsell",
    // KIT-024: the template has no video, so the offer shows at once. A
    // site with a video sets the second its offer is named.
    offerReveal: {
      enabled: false,
      delaySeconds: 0,
    },
    content: "upsell-1",
  },
  {
    token: UPSELL_2_ORDER_TOKEN,
    key: UPSELL_2_KEY,
    variant: "upsell",
    offerReveal: {
      enabled: false,
      delaySeconds: 0,
    },
    content: "upsell-2",
  },
];

/**
 * Ordered post-checkout pages, keyed by the front-end product the buyer
 * purchased. A second front-end later adds another entry here — same
 * `/order/[token]` route.
 */
export const UPSELL_FLOWS: Partial<Record<ProductKey, readonly string[]>> = {
  [FRONTEND_PRODUCT_KEY]: [
    UPSELL_1_ORDER_TOKEN,
    UPSELL_2_ORDER_TOKEN,
  ],
};

export function upsellPageByToken(token: string): UpsellPageConfig | undefined {
  return UPSELL_PAGES.find((page) => page.token === token);
}

/** Reporting order for the current (main product) flow. Same product keys as before. */
export const UPSELL_SEQUENCE: UpsellPageConfig[] =
  UPSELL_FLOWS[FRONTEND_PRODUCT_KEY]!.map((token) => {
    const page = upsellPageByToken(token);
    if (!page) {
      throw new Error(`UPSELL_FLOWS references unknown token "${token}"`);
    }
    return page;
  });

export function flowTokensForOrigin(originKey: ProductKey): readonly string[] {
  return UPSELL_FLOWS[originKey] ?? [];
}

export function originProductKeyFromMetadata(
  metadata: Record<string, string> | null | undefined
): ProductKey {
  const raw = metadata?.frontend_product_key;
  if (raw && isProductKey(raw) && (UPSELL_FLOWS[raw]?.length ?? 0) > 0) {
    return raw;
  }
  return FRONTEND_PRODUCT_KEY;
}

export function firstOrderPathForOrigin(originKey: ProductKey): string {
  const tokens = flowTokensForOrigin(originKey);
  if (tokens.length === 0) return "/thank-you";
  return `/order/${tokens[0]}`;
}

export function nextHrefAfterToken(
  token: string,
  originKey: ProductKey,
  sessionId: string | null
): string {
  const tokens = flowTokensForOrigin(originKey);
  const idx = tokens.indexOf(token);
  const nextToken = idx >= 0 ? tokens[idx + 1] : undefined;
  if (!nextToken) {
    return sessionId
      ? `/thank-you?session_id=${encodeURIComponent(sessionId)}`
      : "/thank-you";
  }
  const path = `/order/${nextToken}`;
  return sessionId ? `${path}?session_id=${encodeURIComponent(sessionId)}` : path;
}

export function nextHrefAfterTokenForFlow(
  token: string,
  flow: { upsells: readonly string[] },
  sessionId: string | null
): string {
  const tokens = flow.upsells;
  const idx = tokens.indexOf(token);
  const nextToken = idx >= 0 ? tokens[idx + 1] : undefined;
  if (!nextToken) {
    return sessionId
      ? `/thank-you?session_id=${encodeURIComponent(sessionId)}`
      : "/thank-you";
  }
  const path = `/order/${nextToken}`;
  return sessionId ? `${path}?session_id=${encodeURIComponent(sessionId)}` : path;
}

export function isLastTokenInFlow(
  token: string,
  originKey: ProductKey
): boolean {
  const tokens = flowTokensForOrigin(originKey);
  return tokens.length > 0 && tokens[tokens.length - 1] === token;
}

export function isLastTokenInOfferFlow(
  token: string,
  flow: { upsells: readonly string[] }
): boolean {
  const tokens = flow.upsells;
  return tokens.length > 0 && tokens[tokens.length - 1] === token;
}

export function tokenBelongsToFlow(
  token: string,
  originKey: ProductKey
): boolean {
  return flowTokensForOrigin(originKey).includes(token);
}

export { UPSELL_1_KEY, UPSELL_2_KEY };
