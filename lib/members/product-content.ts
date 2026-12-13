// What each product shows in the members area.
//
// KIT-028 (J55): the members area has one layout for every product. A
// product is a card on the members home, and a page with its videos and
// its companion materials. This file holds what the cards and the pages
// show. A site owner changes it into their own.
//
// The object key is the address of the product's page (/members/<key>) and
// matches public.products.key. The app is one of the products; it opens its
// own page.

import {
  BUMP_PRODUCT_KEY,
  UPSELL_1_KEY,
  UPSELL_2_KEY,
  FIRE_APP_PRODUCT_KEY,
  FRONTEND_PRODUCT_KEY,
  type ProductKey,
} from "@/lib/products/keys";
import { MEMBER_CATALOG } from "@/lib/products/member-catalog";

export type MemberVideo = {
  /** The small tag in front of the title, e.g. "Introduction". */
  label?: string;
  title: string;
  /**
   * The video's embed address from the video service the site uses: the
   * address that service gives for an iframe. Left empty, the page shows
   * the placeholder player.
   */
  src?: string;
};

/**
 * One line under "Companion Materials". Either an address to open, or a
 * file kept in the site's `downloads` folder, which only a member who owns
 * the product can open. `filename` is the name the member's download gets.
 */
export type MemberMaterial =
  | { label: string; href: string }
  | { label: string; file: string; filename?: string };

export type ProductContent = {
  productKey: ProductKey;
  productName: string;
  /** One short line under the name, saying what the product is. */
  summary: string;
  /** The card's picture, twice as wide as it is high. */
  thumbnail: string;
  /** Where the card opens when it is not /members/<key>. */
  href?: string;
  videos: MemberVideo[];
  materials: MemberMaterial[];
};

/** The video at the top of the members home. */
export const WELCOME_VIDEO: MemberVideo = {
  title: "Welcome video",
  src: "",
};

/** The picture on the app's page until a site puts its app there. */
export const APP_PLACEHOLDER_IMAGE = "/template/members/app-screen.svg";

const DEMO_FILE = "demo.pdf";

export const PRODUCT_CONTENT: Record<string, ProductContent> = {
  "main-product": {
    productKey: FRONTEND_PRODUCT_KEY,
    productName: MEMBER_CATALOG[FRONTEND_PRODUCT_KEY].title,
    summary: "Video training and the complete guide",
    thumbnail: "/template/members/product-1.svg",
    videos: [
      { label: "Introduction", title: "Start Here" },
      { label: "Main Training", title: "The Method, Step by Step" },
    ],
    materials: [
      {
        label: "The Complete Guide (PDF)",
        file: DEMO_FILE,
        filename: "The Complete Guide.pdf",
      },
      {
        label: "The Quick Start Checklist (PDF)",
        file: DEMO_FILE,
        filename: "The Quick Start Checklist.pdf",
      },
      {
        label: "The 7 Common Mistakes (PDF)",
        file: DEMO_FILE,
        filename: "The 7 Common Mistakes.pdf",
      },
      {
        label: "The Fix-It Guide (PDF)",
        file: DEMO_FILE,
        filename: "The Fix-It Guide.pdf",
      },
    ],
  },
  "app": {
    productKey: FIRE_APP_PRODUCT_KEY,
    productName: "Demo App",
    summary: "Your daily progress tracker",
    thumbnail: "/template/members/product-2.svg",
    href: "/members/app",
    videos: [],
    materials: [],
  },
  "order-bump": {
    productKey: BUMP_PRODUCT_KEY,
    productName: MEMBER_CATALOG[BUMP_PRODUCT_KEY].title,
    summary: "The fast track video and guide",
    thumbnail: "/template/members/product-3.svg",
    videos: [{ label: "Main Training", title: "The Fast Track" }],
    materials: [
      {
        label: "The Fast Track Guide (PDF)",
        file: DEMO_FILE,
        filename: "The Fast Track Guide.pdf",
      },
    ],
  },
  "upsell-1": {
    productKey: UPSELL_1_KEY,
    productName: MEMBER_CATALOG[UPSELL_1_KEY].title,
    summary: "The complete system, with workbook and templates",
    thumbnail: "/template/members/product-4.svg",
    videos: [
      { label: "Introduction", title: "How the System Works" },
      { label: "Main Training", title: "The Complete System" },
    ],
    materials: [
      {
        label: "The Fast-Start Workbook (PDF)",
        file: DEMO_FILE,
        filename: "The Fast-Start Workbook.pdf",
      },
      {
        label: "The Ready-Made Templates (PDF)",
        file: DEMO_FILE,
        filename: "The Ready-Made Templates.pdf",
      },
      {
        label: "The Answer Library (PDF)",
        file: DEMO_FILE,
        filename: "The Answer Library.pdf",
      },
    ],
  },
  "upsell-2": {
    productKey: UPSELL_2_KEY,
    productName: MEMBER_CATALOG[UPSELL_2_KEY].title,
    summary: "The swipe file, checklists and reference cards",
    thumbnail: "/template/members/product-5.svg",
    videos: [{ label: "Introduction", title: "How to Use the Pack" }],
    materials: [
      {
        label: "The Swipe File (PDF)",
        file: DEMO_FILE,
        filename: "The Swipe File.pdf",
      },
      {
        label: "The Checklist Pack (PDF)",
        file: DEMO_FILE,
        filename: "The Checklist Pack.pdf",
      },
      {
        label: "The Quick Reference Cards (PDF)",
        file: DEMO_FILE,
        filename: "The Quick Reference Cards.pdf",
      },
    ],
  },
};

/**
 * The order of the cards on the members home. The app comes second: it is
 * bundled with the main product (J56).
 */
export const MEMBERS_HOME_PRODUCTS: string[] = [
  "main-product",
  "app",
  "order-bump",
  "upsell-1",
  "upsell-2",
];

/** The address a material opens. A file goes through the members-only door. */
export function materialHref(
  slug: string,
  index: number,
  material: MemberMaterial
): string {
  if ("href" in material) return material.href;
  return `/members/download?product=${encodeURIComponent(slug)}&file=${index}`;
}
