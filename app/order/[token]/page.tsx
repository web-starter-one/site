import { notFound, redirect } from "next/navigation";
import { kitConfig } from "@/kit.config";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCurrentUserAdmin } from "@/lib/admin/guard";
import { getCurrentMemberInfo } from "@/lib/members/current-member";
import {
  nextHrefAfterTokenForFlow,
  originProductKeyFromMetadata,
  upsellPageByToken,
} from "@/lib/upsell/config";
import {
  ACTIVE_OFFER_FLOW_KEY,
  getOfferFlow,
} from "@/lib/offers/flows";
import { MEMBER_CATALOG } from "@/lib/products/member-catalog";
import { loadPrice } from "@/lib/products/lookup";
import { verifyUpsellContext } from "@/lib/upsell/context";
import { redirectToLogin } from "@/lib/auth/redirect";
import {
  TEMPLATE_UPSELLS,
  TEMPLATE_UPSELL_PRICES,
} from "@/lib/sales/template-upsells";
import TemplateUpsell from "./template-upsell";

/** First word of the member display name, title-cased. Null if missing. */
function buyerFirstName(displayName: string | null | undefined): string | null {
  const first = displayName?.trim().split(/\s+/)[0];
  if (!first) return null;
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

export default async function OrderTokenPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ session_id?: string; preview?: string }>;
}) {
  const { token } = await params;
  const { session_id: sessionId, preview: previewParam } = await searchParams;

  const page = upsellPageByToken(token);

  if (!kitConfig.selling) {
    // KIT-024: while selling is off, the admin can still look at each
    // offer with /order/<token>?preview=1. Everyone else goes to the front.
    const adminPreview = previewParam === "1" && (await isCurrentUserAdmin());
    if (!adminPreview || !page) redirect("/");
    return <TemplateLook token={token} />;
  }

  if (!page) {
    notFound();
  }

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();

  if (!userData.user) {
    await redirectToLogin();
  }
  const user = userData.user!;

  // Real buyers still need a verified, just-completed paid checkout.
  // Admins may open the page cold for design preview — that path never
  // gets a checkoutSessionId the accept API would charge against.
  const context = await verifyUpsellContext(sessionId, user.id);
  const isAdmin = await isCurrentUserAdmin();
  if (!context && !isAdmin) {
    redirect("/members");
  }

  const preview = !context;
  const flowKey = context?.metadata?.offer_flow || ACTIVE_OFFER_FLOW_KEY;
  const flow = getOfferFlow(flowKey);

  if (!preview && !flow.upsells.includes(token)) {
    notFound();
  }

  const { key, variant, content, offerReveal } = page;
  const admin = createAdminClient();
  const loaded = await loadPrice(admin, key, variant);

  const nextHref = nextHrefAfterTokenForFlow(
    token,
    flow,
    preview ? null : context!.checkoutSessionId
  );

  // A misconfigured entry (missing key/variant, product deactivated)
  // shouldn't dead-end the buyer — skip straight to the next page instead.
  if (
    !loaded?.product.is_active ||
    typeof loaded.price.amount !== "number"
  ) {
    console.error(
      `Order page "${token}" ("${key}", ${variant}) has no matching priced row in public.products — skipping rather than showing another product's price.`
    );
    redirect(nextHref);
  }

  const displayName = MEMBER_CATALOG[key].title;
  const productProp = {
    name: displayName,
    offerName: loaded.product.name,
    productKey: key,
    priceVariant: variant,
    priceAmount: loaded.price.amount,
    currency: loaded.price.currency,
  };
  // Preview never sends a session id — the accept handler refuses any
  // request without a verified paid checkout, so this stays a no-op
  // even if the client were altered.
  const checkoutSessionId = context?.checkoutSessionId ?? "";

  const memberInfo = await getCurrentMemberInfo();
  const firstName = buyerFirstName(memberInfo?.name);

  const shared = {
    token,
    checkoutSessionId,
    product: productProp,
    nextHref,
    preview,
    buyerFirstName: firstName,
    offerReveal,
  };

  // KIT-024: every offer shows on the one template page.
  return <TemplateUpsell {...shared} content={TEMPLATE_UPSELLS[content]} />;
}

/**
 * KIT-024 (J45): an offer after the purchase as the admin sees it while
 * selling is off. It shows the site's own product when it has one, and the
 * example product otherwise. Nothing is charged or recorded as a sale:
 * with `preview` the page never gets a checkout to charge against, and
 * both buttons only lead on to the next page of the look.
 */
async function TemplateLook({ token }: { token: string }) {
  const page = upsellPageByToken(token)!;
  const flow = getOfferFlow(ACTIVE_OFFER_FLOW_KEY);

  let priceAmount = TEMPLATE_UPSELL_PRICES[page.content];
  let currency = "usd";
  let offerName = MEMBER_CATALOG[page.key].title;
  try {
    const loaded = await loadPrice(createAdminClient(), page.key, page.variant);
    if (loaded?.product.is_active && typeof loaded.price.amount === "number") {
      priceAmount = loaded.price.amount;
      currency = loaded.price.currency;
      offerName = loaded.product.name;
    }
  } catch {
    // A site without its products yet shows the example.
  }

  const next = nextHrefAfterTokenForFlow(token, flow, null);
  const memberInfo = await getCurrentMemberInfo();

  return (
    <TemplateUpsell
      token={token}
      checkoutSessionId=""
      product={{
        name: MEMBER_CATALOG[page.key].title,
        offerName,
        productKey: page.key,
        priceVariant: page.variant,
        priceAmount,
        currency,
      }}
      nextHref={`${next}${next.includes("?") ? "&" : "?"}preview=1`}
      preview
      buyerFirstName={buyerFirstName(memberInfo?.name)}
      offerReveal={{ enabled: false, delaySeconds: 0 }}
      content={TEMPLATE_UPSELLS[page.content]}
    />
  );
}
