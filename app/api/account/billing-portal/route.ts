import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe/server";

export const runtime = "nodejs";

// Creates a Stripe Billing Portal session for the signed-in member and
// returns its URL. Cancel / update card / invoices all live in Stripe's
// hosted portal — this route only hands off. Requires a Billing Portal
// configuration in the Stripe Dashboard (test mode for local/testing).
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;

  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: customer } = await admin
    .from("customers")
    .select("stripe_customer_id")
    .eq("id", user.id)
    .maybeSingle();

  if (!customer?.stripe_customer_id) {
    return NextResponse.json(
      { error: "No Stripe customer on this account." },
      { status: 400 }
    );
  }

  const { data: subscription } = await admin
    .from("fire_subscriptions")
    .select("id")
    .eq("customer_id", user.id)
    .limit(1)
    .maybeSingle();

  if (!subscription) {
    return NextResponse.json(
      { error: "No Fire App subscription to manage." },
      { status: 404 }
    );
  }

  const origin = new URL(request.url).origin;

  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: customer.stripe_customer_id,
      return_url: `${origin}/members/account`,
    });
    return NextResponse.json({ url: session.url });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("Billing Portal session failed:", message);
    return NextResponse.json(
      {
        error:
          "Could not open the subscription portal. Check that Billing Portal is enabled in the Stripe Dashboard.",
      },
      { status: 502 }
    );
  }
}
