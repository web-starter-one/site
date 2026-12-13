import { NextResponse } from "next/server";
import { kitConfig } from "@/kit.config";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe/server";
import { EXCLUDED_PAYMENT_METHOD_TYPES } from "@/lib/stripe/payment-methods";
import { CHECKOUT_RETURN_PATH, FRONTEND_PRODUCT_KEY } from "@/lib/checkout/config";
import { GUEST_CHECKOUT_COOKIE } from "@/lib/checkout/buyer";
import { customerOwnsFrontendProduct } from "@/lib/checkout/owns-frontend-product";
import { loadProductByKey } from "@/lib/products/lookup";
import { ensureStripeCustomer } from "@/lib/stripe/ensure-customer";
import {
  attributionToStripeMetadata,
  readAttributionFromCookies,
} from "@/lib/tracking/attribution";
import { persistCheckoutAttribution } from "@/lib/meta/checkout-attribution";
import { clientHintsFromRequest } from "@/lib/meta/capi";
import { stripeChargeDescription } from "@/lib/stripe/merchant-label";
import { testStripeMetadata, isAnalyticsTestContext } from "@/lib/tracking/test-context";
import {
  ACTIVE_OFFER_FLOW_KEY,
  getOfferFlowByPreviewCode,
  type OfferFlowKey,
} from "@/lib/offers/flows";
import { isCurrentUserAdmin } from "@/lib/admin/guard";
import { SALES_PAGE_VERSION_COOKIE } from "@/lib/tracking/cookies";
import { DEFAULT_SALES_PAGE_VERSION_STAMP } from "@/lib/sales-pages/versions";

// Creates the Checkout Session that /checkout's custom Elements-based
// checkout (checkout-form.tsx and friends) confirms client-side. This is
// the only place that decides what can possibly be charged — the base
// price and the bump price both come straight from public.products (via
// their Stripe price ids), never from anything the browser sends. The
// browser can only toggle the bump's quantity between 0 and 1 on the
// optional_item already defined here; it can't add a different product
// or change a price.
export async function POST(request: Request) {
  if (!kitConfig.selling) { return NextResponse.json({ error: "Not available." }, { status: 404 }); }
  try {
    const supabase = await createClient();
    const { data: userData } = await supabase.auth.getUser();
    // KIT-023 (J49): the order form takes an order without a sign-in, so
    // there may be no account yet. The account is then found or made from
    // the purchase (lib/checkout/buyer.ts).
    const user = userData.user;

    const admin = createAdminClient();

    const product = await loadProductByKey(admin, FRONTEND_PRODUCT_KEY);

    if (!product) {
      return NextResponse.json(
        { error: "Required product is missing from public.products" },
        { status: 500 }
      );
    }

    if (user) {
      const alreadyOwns = await customerOwnsFrontendProduct(admin, user.id);
      if (alreadyOwns) {
        return NextResponse.json(
          { error: "Already purchased", redirectTo: "/members" },
          { status: 409 }
        );
      }
    }

    let stripeCustomerId: string | null = user
      ? await ensureStripeCustomer(admin, {
          id: user.id,
          email: user.email,
          user_metadata: user.user_metadata,
        })
      : null;

    const { origin } = new URL(request.url);

    // Determine offer flow: active flow by default; signed-in admin may preview via previewCode
    let previewCode: string | undefined;
    try {
      const body = await request.clone().json().catch(() => null);
      if (body && typeof body.previewCode === "string") {
        previewCode = body.previewCode;
      }
    } catch {}

    if (!previewCode) {
      const referer = request.headers.get("referer");
      if (referer) {
        try {
          const pathname = new URL(referer).pathname;
          const match = pathname.match(/^\/checkout\/([a-z0-9]{5})$/i);
          if (match) {
            previewCode = match[1];
          }
        } catch {}
      }
    }

    let flowKey: OfferFlowKey = ACTIVE_OFFER_FLOW_KEY;
    if (previewCode) {
      const adminCheck = await isCurrentUserAdmin();
      if (adminCheck) {
        const previewFlow = getOfferFlowByPreviewCode(previewCode);
        if (previewFlow) {
          flowKey = previewFlow.key;
        }
      }
    }

    // Stamps the session with this browser's visitor id + UTM tags +
    // Meta ad object IDs, purely so the webhook — which runs
    // server-to-server with no cookies of its own — can attach the same
    // attribution to the purchase_completed event it records once this
    // session is paid. Doesn't affect what's charged or how.
    const attribution = attributionToStripeMetadata(await readAttributionFromCookies());
    const testMeta = testStripeMetadata(
      await isAnalyticsTestContext({ customerId: user?.id ?? null })
    );
    const accountMeta: Record<string, string> = user
      ? { supabase_customer_id: user.id }
      : {};

    const cookieStore = await cookies();
    const salesPageVersion =
      cookieStore.get(SALES_PAGE_VERSION_COOKIE)?.value?.trim() ||
      DEFAULT_SALES_PAGE_VERSION_STAMP;

    // Without a sign-in Stripe makes the customer from the buyer's email,
    // so the card can still be kept for the offers after the purchase.
    const createSessionParams = (customerId: string | null) => ({
      ui_mode: "elements" as const,
      mode: "payment" as const,
      excluded_payment_method_types: EXCLUDED_PAYMENT_METHOD_TYPES,
      ...(customerId
        ? { customer: customerId }
        : { customer_creation: "always" as const }),
      line_items: [{ price: product.stripe_default_price_id, quantity: 1 }],
      payment_intent_data: {
        setup_future_usage: "off_session" as const,
        description: stripeChargeDescription([product.name]),
        metadata: {
          ...accountMeta,
          offer_flow: flowKey,
          sales_page_version: salesPageVersion,
          ...testMeta,
        },
      },
      metadata: {
        ...accountMeta,
        frontend_product_key: FRONTEND_PRODUCT_KEY,
        offer_flow: flowKey,
        sales_page_version: salesPageVersion,
        ...attribution,
        ...testMeta,
      },
      return_url: `${origin}${CHECKOUT_RETURN_PATH}?session_id={CHECKOUT_SESSION_ID}`,
    });

    let session;
    try {
      session = await stripe.checkout.sessions.create(createSessionParams(stripeCustomerId));
    } catch (err: unknown) {
      const isMissingCustomer =
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        (err as { code: string }).code === "resource_missing" &&
        "param" in err &&
        (err as { param: string }).param === "customer";

      if (isMissingCustomer && user) {
        console.warn(
          `Stored Stripe customer ${stripeCustomerId} not found in Stripe. Creating fresh customer for user ${user.id}...`
        );
        const freshCustomer = await stripe.customers.create({
          email: user.email ?? undefined,
          metadata: {
            supabase_customer_id: user.id,
            ...testMeta,
          },
        });
        stripeCustomerId = freshCustomer.id;
        await admin
          .from("customers")
          .update({ stripe_customer_id: stripeCustomerId })
          .eq("id", user.id);

        session = await stripe.checkout.sessions.create(createSessionParams(stripeCustomerId));
      } else {
        throw err;
      }
    }

    // Meta CAPI prep: snapshot _fbp/_fbc + first-party UTMs against this
    // session. Never blocks checkout — missing cookies or DB errors are
    // logged and ignored (see persistCheckoutAttribution).
    // A checkout without a sign-in has no account to file this under yet;
    // it is written when the buyer comes back (app/checkout/return/route.ts).
    if (session.id && user) {
      await persistCheckoutAttribution(admin, {
        customerId: user.id,
        stripeCheckoutSessionId: session.id,
        offerFlow: flowKey,
        salesPageVersion,
        ...clientHintsFromRequest(request),
      });
    }

    const response = NextResponse.json({ clientSecret: session.client_secret });
    if (!user && session.id) {
      // Ties this checkout to the browser that started it. Only this
      // browser may change the order or be let in after paying.
      response.cookies.set(GUEST_CHECKOUT_COOKIE, session.id, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24,
      });
    }
    return response;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Could not create checkout session";
    console.error("Error in /api/checkout/session:", err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
