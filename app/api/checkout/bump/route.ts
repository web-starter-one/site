import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { kitConfig } from "@/kit.config";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe/server";
import { BUMP_PRODUCT_KEY } from "@/lib/checkout/config";
import { GUEST_CHECKOUT_COOKIE } from "@/lib/checkout/buyer";
import { loadProductByKey } from "@/lib/products/lookup";
import { setCheckoutPaymentDescription } from "@/lib/stripe/merchant-label";
import {
  ACTIVE_OFFER_FLOW_KEY,
  getOfferFlow,
} from "@/lib/offers/flows";

// Adds or removes the checkout-time bump ("Add to your order") as a
// real line item on an in-progress Checkout Session. This is the
// server side of checkout-bump-offer.tsx's checkout.runServerUpdate()
// call — Stripe's documented mechanism for dynamically changing line
// items on an "elements" Checkout Session (there's no client-only way
// to add a brand-new line item; only quantity changes on an item that
// already exists can be done purely client-side).
//
// Per Stripe's own guidance for this endpoint: never trust session
// state the browser sends. The browser only ever says "on" or "off" —
// the price, and confirmation that this session actually belongs to
// the requesting user, are both re-derived here from Stripe's and our
// own records.
export async function POST(request: Request) {
  if (!kitConfig.selling) {
    return NextResponse.json({ error: "Not available." }, { status: 404 });
  }
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;

  const body = await request.json().catch(() => null);
  const checkoutSessionId =
    typeof body?.checkoutSessionId === "string" ? body.checkoutSessionId : null;
  const add = body?.add === true;

  if (!checkoutSessionId) {
    return NextResponse.json({ error: "Missing checkoutSessionId" }, { status: 400 });
  }

  let session;
  try {
    session = await stripe.checkout.sessions.retrieve(checkoutSessionId);
  } catch {
    return NextResponse.json({ error: "Checkout session not found" }, { status: 404 });
  }

  // A session id alone proves nothing. A checkout started by a signed-in
  // member must carry that member's id in the metadata stamped at
  // creation. A checkout started without a sign-in (KIT-023) carries no
  // account, and must be the one named in this browser's own cookie, set
  // when the checkout was created.
  const sessionAccountId = session.metadata?.supabase_customer_id ?? null;
  const cookieStore = await cookies();
  const ownsSession = sessionAccountId
    ? user?.id === sessionAccountId
    : cookieStore.get(GUEST_CHECKOUT_COOKIE)?.value === session.id;
  if (!ownsSession) {
    return NextResponse.json({ error: "Checkout session not found" }, { status: 404 });
  }

  if (session.status !== "open") {
    return NextResponse.json(
      { error: "This checkout session is no longer open" },
      { status: 409 }
    );
  }

  const flowKey = session.metadata?.offer_flow || ACTIVE_OFFER_FLOW_KEY;
  const flow = getOfferFlow(flowKey);
  if (flow.bumps.length === 0) {
    return NextResponse.json(
      { error: "Bumps are not enabled for this checkout" },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const bumpProduct = await loadProductByKey(admin, BUMP_PRODUCT_KEY);

  if (!bumpProduct?.is_active) {
    return NextResponse.json({ error: "This offer is no longer available" }, { status: 404 });
  }

  const existingLineItems = await stripe.checkout.sessions.listLineItems(
    checkoutSessionId,
    { limit: 100 }
  );

  // Retransmitting the full line item array is how Stripe's update API
  // works here — existing items are kept by referencing their `id`
  // only (no price/quantity, so they're left exactly as they are); the
  // bump is the only item ever added fresh (by price, no id) or left
  // out entirely (to remove it).
  const keptItems = existingLineItems.data
    .filter((item) => item.price?.id !== bumpProduct.stripe_default_price_id)
    .map((item) => ({ id: item.id }));

  const newLineItems = add
    ? [...keptItems, { price: bumpProduct.stripe_default_price_id, quantity: 1 }]
    : keptItems;

  try {
    await stripe.checkout.sessions.update(checkoutSessionId, {
      line_items: newLineItems,
    });
    await setCheckoutPaymentDescription(checkoutSessionId);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error(
      `Failed to update bump on checkout session ${checkoutSessionId}:`,
      message
    );
    return NextResponse.json({ error: "Could not update your order" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
