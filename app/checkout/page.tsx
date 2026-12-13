import { redirect } from "next/navigation";
import { kitConfig } from "@/kit.config";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { customerOwnsFrontendProduct } from "@/lib/checkout/owns-frontend-product";
import { isCurrentUserAdmin } from "@/lib/admin/guard";
import PageViewTracker from "@/lib/tracking/page-view-tracker";
import SiteFooter from "@/components/site-footer";
import MetaPixelEvent from "@/components/meta-pixel-event";
import CheckoutPaymentStep from "./checkout-payment-step";
import CheckoutTemplatePreview from "./checkout-template-preview";

// KIT-023 (J49): the checkout is one page, the order form. A visitor does
// not sign in first. The buyer gives an email and pays, and the account is
// found or made from the purchase (lib/checkout/buyer.ts). A member who is
// already signed in pays on the same page with the account they have.
export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  if (!kitConfig.selling) {
    // KIT-022: while selling is off, the admin can still look at the
    // checkout with /checkout?preview=1. Everyone else goes to the front.
    const adminPreview = params.preview === "1" && (await isCurrentUserAdmin());
    if (!adminPreview) redirect("/");
    return <CheckoutTemplatePreview />;
  }
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();

  if (data.user) {
    const ownsMilk = await customerOwnsFrontendProduct(
      createAdminClient(),
      data.user.id
    );
    if (ownsMilk) {
      redirect("/members");
    }
  }

  return (
    <div
      className="flex min-h-dvh flex-1 flex-col bg-white"
      data-checkout-canvas={true}
    >
      <PageViewTracker />
      <MetaPixelEvent
        event="InitiateCheckout"
        oncePerSessionKey="meta_pixel_initiate_checkout"
        oncePerSessionTtlMs={30 * 60 * 1000}
      />
      {data.user ? (
        <MetaPixelEvent
          event="CompleteRegistration"
          oncePerSessionKey={`meta_pixel_complete_registration_${data.user.id}`}
        />
      ) : null}
      <CheckoutPaymentStep searchParams={params} collectEmail={!data.user} />
      <SiteFooter className="bg-white" bordered={false} quiet />
    </div>
  );
}
