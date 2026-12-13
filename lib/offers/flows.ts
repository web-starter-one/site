// KIT-038: the labels of the four products are their names in kit.products.json.
import products from "@/kit.products.json";
import {
  BUMP_PRODUCT_KEY,
  UPSELL_1_KEY,
  UPSELL_2_KEY,
  FIRE_APP_PRODUCT_KEY,
  FRONTEND_PRODUCT_KEY,
  type ProductKey,
} from "@/lib/products/keys";
import {
  UPSELL_1_ORDER_TOKEN,
  UPSELL_2_ORDER_TOKEN,
} from "@/lib/upsell/config";

export type OfferFlowKey = "flow_1";

export type FlowOfferRole = "frontend" | "bump" | "upsell";

export type FlowOffer = {
  key: ProductKey;
  productKey: ProductKey;
  role: FlowOfferRole;
  label: string;
  token?: string;
};

export type OfferFlow = {
  key: OfferFlowKey;
  label: string;
  previewCode: string;
  bumps: readonly ProductKey[];
  upsells: readonly string[];
  offers: readonly FlowOffer[];
};

// Opaque 5-character preview codes — generated once, stored as constants,
// never derived from flow keys or order tokens.
export const FLOW_1_PREVIEW_CODE = "w3v9p";

export const ACTIVE_OFFER_FLOW_KEY: OfferFlowKey = "flow_1";

export const OFFER_FLOWS: Record<OfferFlowKey, OfferFlow> = {
  flow_1: {
    key: "flow_1",
    label: "Main Funnel",
    previewCode: FLOW_1_PREVIEW_CODE,
    bumps: [FIRE_APP_PRODUCT_KEY, BUMP_PRODUCT_KEY],
    upsells: [UPSELL_1_ORDER_TOKEN, UPSELL_2_ORDER_TOKEN],
    offers: [
      {
        key: FRONTEND_PRODUCT_KEY,
        productKey: FRONTEND_PRODUCT_KEY,
        role: "frontend",
        label: products[FRONTEND_PRODUCT_KEY].name,
      },
      {
        key: FIRE_APP_PRODUCT_KEY,
        productKey: FIRE_APP_PRODUCT_KEY,
        role: "bump",
        label: "Demo Monthly Plan",
      },
      {
        key: BUMP_PRODUCT_KEY,
        productKey: BUMP_PRODUCT_KEY,
        role: "bump",
        label: products[BUMP_PRODUCT_KEY].name,
      },
      {
        key: UPSELL_1_KEY,
        productKey: UPSELL_1_KEY,
        role: "upsell",
        label: products[UPSELL_1_KEY].name,
        token: UPSELL_1_ORDER_TOKEN,
      },
      {
        key: UPSELL_2_KEY,
        productKey: UPSELL_2_KEY,
        role: "upsell",
        label: products[UPSELL_2_KEY].name,
        token: UPSELL_2_ORDER_TOKEN,
      },
    ],
  },
};

export function isOfferFlowKey(value: unknown): value is OfferFlowKey {
  return typeof value === "string" && value in OFFER_FLOWS;
}

export function getOfferFlow(key: string | null | undefined): OfferFlow {
  if (key && isOfferFlowKey(key)) {
    return OFFER_FLOWS[key];
  }
  return OFFER_FLOWS[ACTIVE_OFFER_FLOW_KEY];
}

export function getOfferFlowByPreviewCode(
  code: string | null | undefined
): OfferFlow | undefined {
  if (!code) return undefined;
  const normalized = code.trim().toLowerCase();
  return Object.values(OFFER_FLOWS).find(
    (flow) => flow.previewCode === normalized
  );
}
