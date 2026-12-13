import type { User } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { stripe } from "@/lib/stripe/server";
import { stripePersonName } from "@/lib/stripe/merchant-label";
import {
  TEST_METADATA_KEY,
  testStripeMetadata,
} from "@/lib/tracking/test-context";

type EnsureStripeCustomerUser = {
  id: string;
  email?: string | null;
  user_metadata?: User["user_metadata"];
};

function nameFromUserMetadata(
  metadata: User["user_metadata"] | undefined
): string | null {
  if (!metadata || typeof metadata !== "object") return null;
  return stripePersonName(
    typeof metadata.full_name === "string" ? metadata.full_name : null,
    typeof metadata.name === "string" ? metadata.name : null
  );
}

/**
 * One Stripe customer per app user. Match key is user id + metadata, not
 * email (Stripe allows duplicate emails). Does not merge existing orphan
 * test customers.
 */
export async function ensureStripeCustomer(
  admin: SupabaseClient,
  user: EnsureStripeCustomerUser
): Promise<string> {
  const { data: customerRow, error: readError } = await admin
    .from("customers")
    .select("email, stripe_customer_id, display_name, is_admin, is_test")
    .eq("id", user.id)
    .maybeSingle();

  if (readError) {
    throw new Error(`ensureStripeCustomer read: ${readError.message}`);
  }

  const name = stripePersonName(
    customerRow?.display_name,
    nameFromUserMetadata(user.user_metadata)
  );

  const isTestBuyer =
    customerRow?.is_admin === true || customerRow?.is_test === true;
  const testMeta = testStripeMetadata(isTestBuyer);

  if (customerRow?.stripe_customer_id) {
    await fillStripeCustomerNameIfEmpty(customerRow.stripe_customer_id, name);
    await stampTestOnStripeCustomer(
      customerRow.stripe_customer_id,
      isTestBuyer
    );
    return customerRow.stripe_customer_id;
  }

  const email = customerRow?.email ?? user.email ?? undefined;

  // Durable backstop: create succeeded / upsert failed after Stripe's
  // 24h idempotency window. Search is not a substitute for the idempotency
  // key on create.
  const foundId = await searchStripeCustomerByUserId(user.id);
  const stripeCustomerId =
    foundId ??
    (
      await stripe.customers.create(
        {
          email,
          ...(name ? { name } : {}),
          metadata: { supabase_customer_id: user.id, ...testMeta },
        },
        { idempotencyKey: `kit-customer:${user.id}` }
      )
    ).id;

  if (foundId) {
    await fillStripeCustomerNameIfEmpty(stripeCustomerId, name);
    await stampTestOnStripeCustomer(stripeCustomerId, isTestBuyer);
  }

  const { error: upsertError } = await admin.from("customers").upsert(
    {
      id: user.id,
      email: customerRow?.email ?? user.email ?? "",
      stripe_customer_id: stripeCustomerId,
    },
    { onConflict: "id" }
  );

  if (upsertError) {
    const { data: again } = await admin
      .from("customers")
      .select("stripe_customer_id")
      .eq("id", user.id)
      .maybeSingle();
    if (again?.stripe_customer_id) {
      await fillStripeCustomerNameIfEmpty(again.stripe_customer_id, name);
      return again.stripe_customer_id;
    }
    throw new Error(`ensureStripeCustomer upsert: ${upsertError.message}`);
  }

  return stripeCustomerId;
}

async function stampTestOnStripeCustomer(
  stripeCustomerId: string,
  isTest: boolean
): Promise<void> {
  if (!isTest) return;
  try {
    const customer = await stripe.customers.retrieve(stripeCustomerId);
    if (customer.deleted) return;
    if (customer.metadata?.[TEST_METADATA_KEY] === "true") return;
    await stripe.customers.update(stripeCustomerId, {
      metadata: { ...customer.metadata, ...testStripeMetadata(true) },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(
      `stampTestOnStripeCustomer ${stripeCustomerId}:`,
      message
    );
  }
}

export async function syncStripeCustomerName(
  admin: SupabaseClient,
  user: EnsureStripeCustomerUser
): Promise<void> {
  try {
    const { data: customerRow } = await admin
      .from("customers")
      .select("stripe_customer_id, display_name")
      .eq("id", user.id)
      .maybeSingle();
    if (!customerRow?.stripe_customer_id) return;
    const name = stripePersonName(
      customerRow.display_name,
      nameFromUserMetadata(user.user_metadata)
    );
    await fillStripeCustomerNameIfEmpty(customerRow.stripe_customer_id, name);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`syncStripeCustomerName ${user.id}:`, message);
  }
}

async function fillStripeCustomerNameIfEmpty(
  stripeCustomerId: string,
  name: string | null
): Promise<void> {
  if (!name) return;
  try {
    const customer = await stripe.customers.retrieve(stripeCustomerId);
    if (customer.deleted) return;
    if (customer.name?.trim()) return;
    await stripe.customers.update(stripeCustomerId, { name });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(
      `fillStripeCustomerNameIfEmpty ${stripeCustomerId}:`,
      message
    );
  }
}

async function searchStripeCustomerByUserId(
  userId: string
): Promise<string | null> {
  try {
    const found = await stripe.customers.search({
      query: `metadata['supabase_customer_id']:'${userId}'`,
      limit: 1,
    });
    return found.data[0]?.id ?? null;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(
      `ensureStripeCustomer: Stripe customer search failed for ${userId}:`,
      message
    );
    return null;
  }
}
