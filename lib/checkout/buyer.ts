import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { stripe } from "@/lib/stripe/server";

/**
 * KIT-023 (J49): the checkout takes an order without a sign-in. The buyer
 * gives an email and pays, and the account is found or made from the
 * purchase. This file is the one place that decides which account a paid
 * checkout belongs to.
 */

/**
 * httpOnly cookie set when a visitor who is not signed in starts a
 * checkout. It ties that checkout to the browser that started it.
 */
export const GUEST_CHECKOUT_COOKIE = "kit_checkout";

/** Mark on an account that was made by a purchase: the checkout that made it. */
const ACCOUNT_STAMP = "kit_checkout_session";

export type CheckoutBuyer = {
  customerId: string;
  /** The account was made by this very purchase. */
  accountCreated: boolean;
};

type SessionForBuyer = Pick<
  Stripe.Checkout.Session,
  "id" | "metadata" | "customer" | "customer_details" | "customer_email"
>;

export function normalizeEmail(value: string | null | undefined): string | null {
  const email = (value ?? "").trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

async function findCustomerIdByEmail(
  admin: SupabaseClient,
  email: string
): Promise<string | null> {
  const exact = await admin
    .from("customers")
    .select("id")
    .eq("email", email)
    .limit(1);
  if (exact.error) {
    throw new Error(`findCustomerIdByEmail: ${exact.error.message}`);
  }
  if (exact.data && exact.data.length > 0) return exact.data[0].id as string;

  // An older row may hold the address with capitals.
  const loose = await admin
    .from("customers")
    .select("id, email")
    .ilike("email", escapeLike(email))
    .limit(5);
  if (loose.error) return null;
  const match = (loose.data ?? []).find(
    (row) => typeof row.email === "string" && row.email.trim().toLowerCase() === email
  );
  return match ? (match.id as string) : null;
}

async function readBinding(
  admin: SupabaseClient,
  checkoutSessionId: string
): Promise<CheckoutBuyer | null> {
  const { data } = await admin
    .from("kit_checkout_buyers")
    .select("customer_id, account_created")
    .eq("stripe_checkout_session_id", checkoutSessionId)
    .maybeSingle();
  if (!data?.customer_id) return null;
  return {
    customerId: data.customer_id as string,
    accountCreated: data.account_created === true,
  };
}

/**
 * The account a checkout belongs to, or null when that is not known yet.
 * A checkout started by a signed-in member carries the account in its
 * metadata. A checkout started without a sign-in is tied to its account
 * after the payment (resolveCheckoutBuyer).
 */
export async function checkoutSessionCustomerId(
  admin: SupabaseClient,
  session: Pick<Stripe.Checkout.Session, "id" | "metadata">
): Promise<string | null> {
  const fromMetadata = session.metadata?.supabase_customer_id;
  if (fromMetadata) return fromMetadata;
  return (await readBinding(admin, session.id))?.customerId ?? null;
}

async function linkStripeCustomer(
  admin: SupabaseClient,
  customerId: string,
  stripeCustomerId: string
): Promise<void> {
  try {
    const { data: row } = await admin
      .from("customers")
      .select("stripe_customer_id")
      .eq("id", customerId)
      .maybeSingle();
    if (!row?.stripe_customer_id) {
      await admin
        .from("customers")
        .update({ stripe_customer_id: stripeCustomerId })
        .eq("id", customerId);
    }
    await stripe.customers.update(stripeCustomerId, {
      metadata: { supabase_customer_id: customerId },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`linkStripeCustomer ${stripeCustomerId}: ${message}`);
  }
}

/**
 * Finds the account for a paid checkout, or makes it from the purchase's
 * email. Safe to call more than once and from two places at the same
 * moment (the Stripe webhook and the buyer's return to the site): the
 * first to record the tie wins and both get the same answer.
 */
export async function resolveCheckoutBuyer(
  admin: SupabaseClient,
  session: SessionForBuyer
): Promise<CheckoutBuyer | null> {
  const fromMetadata = session.metadata?.supabase_customer_id;
  if (fromMetadata) return { customerId: fromMetadata, accountCreated: false };

  const known = await readBinding(admin, session.id);
  if (known) return known;

  const email = normalizeEmail(
    session.customer_details?.email ?? session.customer_email
  );
  if (!email) return null;

  let customerId = await findCustomerIdByEmail(admin, email);
  if (!customerId) {
    const made = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      app_metadata: { [ACCOUNT_STAMP]: session.id },
    });
    customerId = made.data?.user?.id ?? null;
    if (!customerId) {
      // The other caller made it in the same moment.
      customerId = await findCustomerIdByEmail(admin, email);
    }
    if (!customerId) {
      // The account exists but its customers row holds another address.
      // A sign-in link for the email names the account it belongs to. The
      // link itself is not used.
      try {
        const link = await admin.auth.admin.generateLink({
          type: "magiclink",
          email,
        });
        customerId = link.data?.user?.id ?? null;
      } catch {
        customerId = null;
      }
    }
  }
  if (!customerId) return null;

  // Made by this purchase? Read the mark, whoever made the account.
  let accountCreated = false;
  try {
    const { data } = await admin.auth.admin.getUserById(customerId);
    accountCreated = data?.user?.app_metadata?.[ACCOUNT_STAMP] === session.id;
  } catch {
    accountCreated = false;
  }

  // The database makes the customers row with the account. Backstop only.
  await admin
    .from("customers")
    .upsert({ id: customerId, email }, { onConflict: "id", ignoreDuplicates: true });

  await admin.from("kit_checkout_buyers").upsert(
    {
      stripe_checkout_session_id: session.id,
      customer_id: customerId,
      account_created: accountCreated,
    },
    { onConflict: "stripe_checkout_session_id", ignoreDuplicates: true }
  );

  const stripeCustomerId =
    typeof session.customer === "string"
      ? session.customer
      : session.customer?.id ?? null;
  if (stripeCustomerId) {
    await linkStripeCustomer(admin, customerId, stripeCustomerId);
  }

  return (await readBinding(admin, session.id)) ?? { customerId, accountCreated };
}

/**
 * Marks the one time a buyer is let in from a purchase. True only for the
 * first caller, and only for an account that this purchase made.
 */
export async function claimCheckoutSignIn(
  admin: SupabaseClient,
  checkoutSessionId: string
): Promise<boolean> {
  const { data, error } = await admin
    .from("kit_checkout_buyers")
    .update({ signed_in_at: new Date().toISOString() })
    .eq("stripe_checkout_session_id", checkoutSessionId)
    .eq("account_created", true)
    .is("signed_in_at", null)
    .select("stripe_checkout_session_id");
  if (error) return false;
  return Array.isArray(data) && data.length === 1;
}
