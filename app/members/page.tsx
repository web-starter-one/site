import { kitConfig } from "@/kit.config";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirectToLogin } from "@/lib/auth/redirect";
import PageViewTracker from "@/lib/tracking/page-view-tracker";
import { getMemberCatalogEntry } from "@/lib/products/member-catalog";
import {
  MEMBERS_DASHBOARD_ONE_TIME_PRODUCTS,
  formatWholeDollars,
} from "@/lib/members/dashboard-catalog";
import { getFireAppApiAccess } from "@/lib/members/app-access";
import {
  MEMBERS_HOME_PRODUCTS,
  PRODUCT_CONTENT,
  WELCOME_VIDEO,
} from "@/lib/members/product-content";
import { FIRE_APP_PRODUCT_KEY, FIRE_APP_TRIAL_DAYS } from "@/lib/checkout/config";
import {
  UPSELL_1_KEY,
  UPSELL_2_KEY,
  type ProductKey,
} from "@/lib/products/keys";
import {
  loadPrice,
  loadProductsByKeys,
  type ProductRow,
} from "@/lib/products/lookup";
import { isCurrentUserAdmin } from "@/lib/admin/guard";
import MemberVideoFrame from "./member-video";
import MembersDashboard, {
  type DashboardPlan,
  type DashboardProduct,
} from "./members-dashboard";
import styles from "./members-area.module.css";

// KIT-028 (J55): the members home. The greeting, the welcome video, then
// one card per product. What the cards show comes from
// lib/members/product-content.ts, so a new site shows its demo products
// before it has sold anything. The app is one of the cards.

const BUYABLE = new Set<string>(MEMBERS_DASHBOARD_ONE_TIME_PRODUCTS);

export default async function MembersPage({
  searchParams,
}: {
  searchParams: Promise<{ buy?: string; subscribe?: string; purchased?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();

  if (!data.user) {
    await redirectToLogin();
  }
  const user = data.user!;

  const admin = createAdminClient();
  const homeKeys = MEMBERS_HOME_PRODUCTS.flatMap((slug) => {
    const content = PRODUCT_CONTENT[slug];
    return content ? [content.productKey] : [];
  });

  const [
    { data: customerRow },
    { data: purchaseRows, error: purchasesError },
    productRows,
    upsell1Standard,
    upsell2Standard,
    fireAccessResult,
    { data: priorFireSubs },
    isAdmin,
  ] = await Promise.all([
    admin
      .from("customers")
      .select("display_name")
      .eq("id", user.id)
      .maybeSingle(),
    admin
      .from("purchases")
      .select("created_at, products(id, key)")
      .eq("customer_id", user.id)
      .eq("status", "succeeded")
      .order("created_at", { ascending: true }),
    loadProductsByKeys(admin, homeKeys).catch(() => null),
    loadPrice(admin, UPSELL_1_KEY, "standard").catch(() => null),
    loadPrice(admin, UPSELL_2_KEY, "standard").catch(() => null),
    getFireAppApiAccess(),
    admin
      .from("fire_subscriptions")
      .select("id")
      .eq("customer_id", user.id)
      .limit(1),
    isCurrentUserAdmin(),
  ]);

  const lookupFailed = Boolean(purchasesError) || productRows === null;

  const ownedIds = new Set<string>();
  for (const row of purchaseRows ?? []) {
    const product = row.products as unknown as { id: string } | null;
    if (product?.id) ownedIds.add(product.id);
  }

  const fireAccess = fireAccessResult.ok;

  // Standing decision: a signed-in member with zero purchases has no
  // reason to see an empty members home, so send them straight into
  // checkout. Admins and anyone with access to the app stay.
  if (kitConfig.selling && !lookupFailed && ownedIds.size === 0 && !fireAccess) {
    redirect("/checkout");
  }

  const byKey = new Map<ProductKey, ProductRow>(
    (productRows ?? []).map((row) => [row.key, row])
  );

  const products: DashboardProduct[] = MEMBERS_HOME_PRODUCTS.flatMap((slug) => {
    const content = PRODUCT_CONTENT[slug];
    if (!content) return [];
    const key = content.productKey;
    const row = byKey.get(key) ?? null;
    const isApp = key === FIRE_APP_PRODUCT_KEY;
    // A product the site has switched off is not shown. The app is not a
    // product row of its own while the monthly plan is off.
    if (!isApp && row && !row.is_active) return [];

    const owned = isApp
      ? fireAccess
      : isAdmin || (row ? ownedIds.has(row.id) : false);

    let state: DashboardProduct["state"] = "locked";
    if (owned) state = "open";
    else if (isApp && kitConfig.monthlyPlan) state = "subscribe";
    else if (!isApp && kitConfig.selling && row && BUYABLE.has(key)) state = "buy";

    const priceAmount =
      key === UPSELL_1_KEY
        ? (upsell1Standard?.price.amount ?? row?.price_amount ?? null)
        : key === UPSELL_2_KEY
          ? (upsell2Standard?.price.amount ?? row?.price_amount ?? null)
          : (row?.price_amount ?? null);

    return [
      {
        slug,
        summary: content.summary,
        title: content.productName,
        description: getMemberCatalogEntry(key).description,
        thumbnailSrc: content.thumbnail || row?.image_url || null,
        sheetImageSrc: row?.image_url?.trim() || null,
        href: content.href ?? `/members/${slug}`,
        openLabel: isApp ? "Open app" : "Open product",
        state,
        priceLabel:
          priceAmount !== null && row
            ? formatWholeDollars(priceAmount, row.currency)
            : null,
      },
    ];
  });

  const fireRow = byKey.get(FIRE_APP_PRODUCT_KEY) ?? null;
  const planEntry = getMemberCatalogEntry(FIRE_APP_PRODUCT_KEY);
  const plan: DashboardPlan = {
    title: fireRow?.name ?? planEntry.title,
    description: planEntry.description,
    imageSrc: fireRow?.is_active ? (fireRow.image_url?.trim() || null) : null,
    priceLabel: fireRow ? formatWholeDollars(fireRow.price_amount, fireRow.currency) : null,
    trialDays: FIRE_APP_TRIAL_DAYS,
    eligibleForTrial: (priorFireSubs?.length ?? 0) === 0,
  };

  const firstNameSource =
    customerRow?.display_name ??
    (user.user_metadata?.full_name as string | undefined) ??
    (user.user_metadata?.name as string | undefined) ??
    null;
  const firstName = firstNameSource?.trim().split(/\s+/)[0] || null;
  const greeting = firstName ? `Welcome back, ${firstName}` : "Welcome back";

  const buyParam = typeof params.buy === "string" ? params.buy : null;
  const initialBuySlug =
    buyParam && products.some((p) => p.slug === buyParam && p.state === "buy")
      ? buyParam
      : null;
  const initialSubscribe =
    kitConfig.monthlyPlan &&
    !fireAccess &&
    (params.subscribe === "1" || params.subscribe === "true");

  return (
    <div className={styles.main}>
      <PageViewTracker />
      <h1>{greeting}</h1>

      {lookupFailed ? (
        <div className={styles.notice}>
          <p>We couldn&apos;t load your products just now.</p>
          <p>Refresh the page, or reach out if this keeps happening.</p>
        </div>
      ) : (
        <>
          <MemberVideoFrame video={WELCOME_VIDEO} time="0:00 / 3:45" />
          <MembersDashboard
            products={products}
            plan={plan}
            initialBuySlug={initialBuySlug}
            initialSubscribe={initialSubscribe}
          />
        </>
      )}
    </div>
  );
}
