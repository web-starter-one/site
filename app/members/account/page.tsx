import { kitConfig } from "@/kit.config";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirectToLogin } from "@/lib/auth/redirect";
import PageViewTracker from "@/lib/tracking/page-view-tracker";
import SignOutButton from "../sign-out-button";
import ChangePasswordForm from "./change-password-form";
import ManageSubscriptionButton from "./manage-subscription-button";
import ProductImage from "../product-image";
import {
  fireSubscriptionDetailRows,
  type FireSubscriptionDetailRows,
} from "@/lib/subscriptions/fire-subscription";
import { resolveFirePlan } from "@/lib/subscriptions/fire-plan";
import { getMemberCatalogEntry } from "@/lib/products/member-catalog";
import {
  FIRE_APP_PRODUCT_KEY,
  FIRE_PRODUCT_KEYS,
  isProductKey,
} from "@/lib/products/keys";
import { ChevronRight } from "lucide-react";

type OwnedProduct = {
  id: string;
  key: string | null;
  name: string;
  imageUrl: string | null;
};

type BillingRow = {
  productName: string;
  billingReason: string | null;
  date: string;
  amount: number;
  currency: string;
};

function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(amount / 100);
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

const BILLING_REASON_LABELS: Record<string, string> = {
  trial_start: "Free trial started",
  subscription_create: "Subscription started",
  subscription_cycle: "Monthly renewal",
  subscription_update: "Plan upgrade",
};

function billingDescription(productName: string, billingReason: string | null) {
  if (!billingReason) return productName;
  const typeLabel = BILLING_REASON_LABELS[billingReason];
  if (!typeLabel) return productName;
  return `${productName}: ${typeLabel}`;
}

export default async function AccountPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();

  if (!data.user) {
    await redirectToLogin();
  }
  const user = data.user!;

  const admin = createAdminClient();
  const [{ data: purchaseRows }, { data: fireSubscription }, plan] = await Promise.all([
    admin
      .from("purchases")
      .select("amount, currency, created_at, billing_reason, products(id, key, name, image_url)")
      .eq("customer_id", user.id)
      .eq("status", "succeeded")
      .order("created_at", { ascending: false }),
    admin
      .from("fire_subscriptions")
      .select(
        "status, current_period_end, cancel_at_period_end, stripe_subscription_id, stripe_price_id"
      )
      .eq("customer_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    resolveFirePlan(admin, user.id),
  ]);

  const ownedById = new Map<string, OwnedProduct>();
  for (const row of purchaseRows ?? []) {
    const product = row.products as unknown as {
      id: string;
      key: string | null;
      name: string;
      image_url: string | null;
    } | null;
    if (product && !ownedById.has(product.id)) {
      // Fire App / Fire App Pro are one subscription, shown above as
      // "Your subscription". A trial-then-upgrade writes two purchase
      // rows; listing both here looks like two products.
      if (
        typeof product.key === "string" &&
        (FIRE_PRODUCT_KEYS as readonly string[]).includes(product.key)
      ) {
        continue;
      }
      ownedById.set(product.id, {
        id: product.id,
        key: typeof product.key === "string" ? product.key : null,
        name: product.name,
        imageUrl: product.image_url,
      });
    }
  }
  const ownedProducts = [...ownedById.values()];

  const billingRows: BillingRow[] = (purchaseRows ?? []).map((row) => ({
    productName:
      (row.products as unknown as { name: string } | null)?.name ?? "Unknown product",
    billingReason: (row.billing_reason as string | null) ?? null,
    date: row.created_at,
    amount: row.amount,
    currency: row.currency,
  }));

  let subscriptionDetails: FireSubscriptionDetailRows | null = null;
  if (fireSubscription) {
    const monthlyPriceLabel =
      plan.product && typeof plan.product.price_amount === "number"
        ? `${formatMoney(plan.product.price_amount, plan.product.currency)}/month`
        : "n/a/month";
    subscriptionDetails = fireSubscriptionDetailRows(
      fireSubscription,
      plan.planName ?? getMemberCatalogEntry(FIRE_APP_PRODUCT_KEY).title,
      monthlyPriceLabel
    );
  }

  // Default to showing the change-password form when we genuinely can't
  // tell — wrongly telling an email/password member "you sign in with
  // Google" would strand them with no way to change their password;
  // showing the form to a Google-only member in that same uncertain case
  // just means a submit that Supabase itself would reject.
  const hasPasswordIdentity =
    user.identities?.some((identity) => identity.provider === "email") ?? true;

  return (
    <div className="flex flex-1 flex-col px-4 py-8 sm:px-6 sm:py-10">
      <PageViewTracker />
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-8">
        <div>
          <h1 className="text-[24px] text-ink">Account</h1>
          <p className="mt-1 text-sm text-muted">
            Signed in as <span className="text-ink">{user.email}</span>
          </p>
        </div>

        {kitConfig.monthlyPlan && fireSubscription && subscriptionDetails ? (
          <section>
            <h2 className="text-[20px] text-ink">Your subscription</h2>
            <div className="mt-3 rounded-xl border border-border bg-surface p-4 sm:p-5">
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted">Plan:</dt>
                <dd className="text-ink">{subscriptionDetails.planName}</dd>
                <dt className="text-muted">Price:</dt>
                <dd className="text-ink">{subscriptionDetails.priceLabel}</dd>
                <dt className="text-muted">Status:</dt>
                <dd className="text-ink">{subscriptionDetails.statusLabel}</dd>
                {subscriptionDetails.dateRow ? (
                  <>
                    <dt className="text-muted">{subscriptionDetails.dateRow.label}:</dt>
                    <dd className="text-ink">{subscriptionDetails.dateRow.value}</dd>
                  </>
                ) : null}
              </dl>
              <p className="mt-2 text-sm text-muted">
                Cancel, update your card, or view invoices in Stripe&apos;s secure
                portal.
              </p>
              <ManageSubscriptionButton />
            </div>
          </section>
        ) : null}

        <section>
          <h2 className="text-[20px] text-ink">Your products</h2>
          {ownedProducts.length === 0 ? (
            <p className="mt-3 text-base text-muted">No products yet.</p>
          ) : (
            <ul className="mt-4 flex flex-col gap-3">
              {ownedProducts.map((product) => {
                const catalogKey = product.key;
                const title =
                  catalogKey && isProductKey(catalogKey)
                    ? getMemberCatalogEntry(catalogKey).title
                    : product.name;
                return (
                  <li
                    key={product.id}
                    className="flex items-center gap-3 rounded-xl border border-border bg-surface p-4"
                  >
                    <ProductImage
                      src={product.imageUrl}
                      alt={title}
                      className="h-12 w-12 flex-shrink-0"
                      sizes="48px"
                    />
                    <p className="min-w-0 truncate text-base font-semibold text-ink">
                      {product.name}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {billingRows.length > 0 ? (
          <details className="group">
            <summary className="inline-flex cursor-pointer list-none items-center gap-0.5 text-sm font-medium text-link underline underline-offset-2 transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
              <ChevronRight
                className="h-4 w-4 flex-shrink-0 transition-transform group-open:rotate-90"
                aria-hidden="true"
              />
              View billing history
            </summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-0 border-collapse text-sm">
                <thead>
                  <tr className="text-left text-muted">
                    <th className="pb-2 pr-3 font-normal">Date</th>
                    <th className="pb-2 pr-3 font-normal">Description</th>
                    <th className="pb-2 text-right font-normal">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {billingRows.map((row, index) => (
                    <tr
                      key={`${row.date}-${row.productName}-${index}`}
                      className="border-b border-border-strong last:border-b-0"
                    >
                      <td className="whitespace-nowrap py-2 pr-3 align-top text-muted">
                        {formatDate(row.date)}
                      </td>
                      <td className="py-2 pr-3 align-top text-ink">
                        {billingDescription(row.productName, row.billingReason)}
                      </td>
                      <td className="whitespace-nowrap py-2 text-right align-top tabular-nums text-ink">
                        {formatMoney(row.amount, row.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ) : null}

        <section>
          <h2 className="text-[20px] text-ink">Password</h2>
          <div className="mt-4">
            {hasPasswordIdentity ? (
              <ChangePasswordForm />
            ) : (
              <p className="text-base text-muted">
                You sign in with Google — there&apos;s no password to change here.
              </p>
            )}
          </div>
        </section>

        <SignOutButton variant="block" />
      </div>
    </div>
  );
}
