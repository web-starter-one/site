import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ownerExists } from "@/lib/kit/owner";
import { kitConfig } from "@/kit.config";
import localFont from "next/font/local";
import type { Metadata } from "next";
import { FRONTEND_PRODUCT_KEY } from "@/lib/checkout/config";
import { MEMBER_CATALOG } from "@/lib/products/member-catalog";
import { loadProductByKey } from "@/lib/products/lookup";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isCurrentUserAdmin } from "@/lib/admin/guard";
import {
  getActiveSalesPageVersion,
  getSalesPageVersionByStamp,
} from "@/lib/sales-pages/versions";
import {
  SALES_PAGE_ADMIN_PREVIEW_COOKIE,
  V2_STICKY_BAR_REVEALED_COOKIE,
} from "@/lib/tracking/cookies";
import SalesPageVideo from "./sales-page/v1/sales-page";
import SalesPageVideoDark from "./sales-page/v2/sales-page";
import SalesPageLetter from "./sales-page/letter/sales-page";

// Self-hosted latin files — same weights/variables as the old next/font/google setup.
const sora = localFont({
  src: [
    { path: "./fonts/sora-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/sora-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/sora-latin-700-normal.woff2", weight: "700", style: "normal" },
    { path: "./fonts/sora-latin-800-normal.woff2", weight: "800", style: "normal" },
  ],
  variable: "--font-sora",
  display: "swap",
});

const sourceSerif4 = localFont({
  src: [
    {
      path: "./fonts/source-serif-4-latin-400-normal.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "./fonts/source-serif-4-latin-600-normal.woff2",
      weight: "600",
      style: "normal",
    },
  ],
  variable: "--font-source-serif",
  display: "swap",
});

// KIT-034 (J75): the letter page sets its headline in Barlow, the typeface
// of the sales page it is modeled on.
const barlow = localFont({
  src: [
    { path: "./fonts/barlow-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/barlow-latin-800-normal.woff2", weight: "800", style: "normal" },
  ],
  variable: "--font-barlow",
  display: "swap",
});

// KIT-018 (J45): the template's title. A site owner replaces it with their headline.
const HOME_TITLE = kitConfig.siteName;

export const metadata: Metadata = {
  title: {
    absolute: HOME_TITLE,
  },
  openGraph: {
    title: HOME_TITLE,
  },
  twitter: {
    title: HOME_TITLE,
  },
};

export const dynamic = "force-dynamic";

function formatMoney(amountMinorUnits: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(amountMinorUnits / 100);
}

async function getProduct() {
  const admin = createAdminClient();
  const product = await loadProductByKey(admin, FRONTEND_PRODUCT_KEY);
  return product?.is_active ? product : null;
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ preview?: string; version?: string }>;
}) {
  if (!(await ownerExists())) redirect("/setup");
  // KIT-019, KIT-034: the admin picks the page to look at with version=1
  // (video), 2 (video, dark) or 3 (letter).
  const { preview, version } = await searchParams;
  if (!kitConfig.selling) {
    // KIT-018: while selling is off, the admin can still look at the sales
    // page with /?preview=1. Everyone else goes to the members area or login.
    const adminPreview = preview === "1" && (await isCurrentUserAdmin());
    if (!adminPreview) {
      const signedInClient = await createClient();
      const { data: signedIn } = await signedInClient.auth.getUser();
      redirect(signedIn.user ? "/members" : "/login");
    }
  }
  const [product, supabase, isAdmin, cookieStore] = await Promise.all([
    getProduct(),
    createClient(),
    isCurrentUserAdmin(),
    cookies(),
  ]);
  const { data: userData } = await supabase.auth.getUser();
  const isLoggedIn = Boolean(userData.user);

  // A site without its product yet shows the demo price.
  const priceLabel = product
    ? formatMoney(product.price_amount, product.currency)
    : formatMoney(3700, "usd");
  const productName = product?.name ?? MEMBER_CATALOG[FRONTEND_PRODUCT_KEY].title;

  // Determine active vs preview version:
  // If an admin has activated a preview code, render that version.
  // Otherwise render the active version (v1).
  const previewCookie = cookieStore.get(SALES_PAGE_ADMIN_PREVIEW_COOKIE)?.value;
  let renderVersionKey = getActiveSalesPageVersion().key;

  if (isAdmin && previewCookie) {
    const previewVersion = getSalesPageVersionByStamp(previewCookie);
    if (previewVersion) {
      renderVersionKey = previewVersion.key;
    }
  }
  if (isAdmin && (version === "1" || version === "2")) {
    renderVersionKey = version === "2" ? "v2" : "v1";
  }

  // KIT-034 (J64): which page is drawn. Visitors get the one the site chose
  // in kit.config.ts. Version 2 (an admin's preview) is always the dark
  // video page, and the admin's version=1, 2 or 3 picks one to look at.
  let look: "video" | "video-dark" | "letter" = kitConfig.salesPage;
  if (renderVersionKey === "v2") look = "video-dark";
  if (isAdmin && version === "1") look = "video";
  if (isAdmin && version === "3") look = "letter";

  const v2StickyBarRevealed =
    cookieStore.get(V2_STICKY_BAR_REVEALED_COOKIE)?.value === "1";

  const props = {
    isLoggedIn,
    isAdmin,
    priceLabel,
    productName,
    soraVariable: sora.variable,
    sourceSerifVariable: sourceSerif4.variable,
    barlowVariable: barlow.variable,
  };

  if (look === "letter") return <SalesPageLetter {...props} />;

  if (look === "video-dark") {
    return (
      <SalesPageVideoDark
        {...props}
        initialStickyBarVisible={!isAdmin && v2StickyBarRevealed}
      />
    );
  }

  return <SalesPageVideo {...props} />;
}
