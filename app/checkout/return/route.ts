import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import type Stripe from "stripe";
import { kitConfig } from "@/kit.config";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { stripe } from "@/lib/stripe/server";
import { POST_PAYMENT_REDIRECT } from "@/lib/checkout/config";
import {
  GUEST_CHECKOUT_COOKIE,
  claimCheckoutSignIn,
  resolveCheckoutBuyer,
} from "@/lib/checkout/buyer";
import { finishSessionRedirect } from "@/lib/auth/finish-session-redirect";
import { persistCheckoutAttribution } from "@/lib/meta/checkout-attribution";
import { clientHintsFromRequest } from "@/lib/meta/capi";

/**
 * KIT-023 (J49): where the buyer comes back after paying.
 *
 * The checkout is one page and takes an order without a sign-in. Here the
 * account is found or made from the purchase, the buyer is let in, and the
 * page goes on to the first page after the purchase.
 *
 * Who is let in without a sign-in: only a buyer whose account this very
 * purchase made, in the browser that started the checkout, and only once.
 * A buyer whose email already had an account signs in first. Otherwise a
 * payment made with another person's email would open that person's
 * account.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const sessionId = searchParams.get("session_id");

  if (!kitConfig.selling || !sessionId) {
    return NextResponse.redirect(`${origin}/`);
  }

  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId);
  } catch {
    return NextResponse.redirect(`${origin}/checkout`);
  }
  if (session.payment_status !== "paid") {
    return NextResponse.redirect(`${origin}/checkout`);
  }

  const destination = `${POST_PAYMENT_REDIRECT}?session_id=${encodeURIComponent(
    session.id
  )}`;
  const toLogin = () =>
    NextResponse.redirect(
      `${origin}/login?next=${encodeURIComponent(destination)}`
    );

  const admin = createAdminClient();
  let buyer = null;
  try {
    buyer = await resolveCheckoutBuyer(admin, session);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`checkout return ${session.id}: ${message}`);
  }
  if (!buyer) return toLogin();
  const buyerId = buyer.customerId;
  const accountCreated = buyer.accountCreated;

  const startedWithoutSignIn = !session.metadata?.supabase_customer_id;
  const fileAttribution = async () => {
    if (!startedWithoutSignIn) return;
    await persistCheckoutAttribution(admin, {
      customerId: buyerId,
      stripeCheckoutSessionId: session.id,
      offerFlow: session.metadata?.offer_flow ?? null,
      salesPageVersion: session.metadata?.sales_page_version ?? null,
      ...clientHintsFromRequest(request),
    });
  };

  const supabase = await createClient();
  const { data: current } = await supabase.auth.getUser();

  if (current.user) {
    if (current.user.id !== buyerId) return toLogin();
    await fileAttribution();
    return NextResponse.redirect(`${origin}${destination}`);
  }

  const cookieStore = await cookies();
  const sameBrowser =
    cookieStore.get(GUEST_CHECKOUT_COOKIE)?.value === session.id;
  if (!accountCreated || !sameBrowser) return toLogin();
  if (!(await claimCheckoutSignIn(admin, session.id))) return toLogin();

  // The same server-side sign-in the setup page uses (api/setup/owner).
  const account = await admin.auth.admin.getUserById(buyerId);
  const email = account.data?.user?.email;
  if (!email) return toLogin();
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const hashed = link.data?.properties?.hashed_token;
  if (link.error || !hashed) return toLogin();

  const first = await supabase.auth.verifyOtp({ type: "email", token_hash: hashed });
  let signError = first.error;
  const emailOtp = link.data?.properties?.email_otp;
  if (signError && typeof emailOtp === "string" && emailOtp.length > 0) {
    const second = await supabase.auth.verifyOtp({
      type: "email",
      email,
      token: emailOtp,
    });
    signError = second.error;
  }
  if (signError) return toLogin();

  await fileAttribution();
  const { data: signedIn } = await supabase.auth.getUser();
  const response = await finishSessionRedirect(origin, destination, signedIn.user);
  response.cookies.delete(GUEST_CHECKOUT_COOKIE);
  return response;
}
