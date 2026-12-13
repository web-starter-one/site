import { redirect } from "next/navigation";
import { kitConfig } from "@/kit.config";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCurrentUserAdmin } from "@/lib/admin/guard";
import { customerOwnsFrontendProduct } from "@/lib/checkout/owns-frontend-product";
import { getOfferFlowByPreviewCode } from "@/lib/offers/flows";
import PageViewTracker from "@/lib/tracking/page-view-tracker";
import SiteFooter from "@/components/site-footer";
import MetaPixelEvent from "@/components/meta-pixel-event";
import CheckoutPaymentStep from "../checkout-payment-step";

export default async function CheckoutPreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!kitConfig.selling) redirect("/");
  const { code } = await params;
  const flow = getOfferFlowByPreviewCode(code);

  // Unknown preview code -> redirect to /checkout with no error and nothing revealed
  if (!flow) {
    redirect("/checkout");
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();

  // Non-signed in visitor -> redirect to /checkout
  if (!data.user) {
    redirect("/checkout");
  }

  // Non-admin visitor -> redirect to /checkout
  const isAdmin = await isCurrentUserAdmin();
  if (!isAdmin) {
    redirect("/checkout");
  }

  const ownsMilk = await customerOwnsFrontendProduct(
    createAdminClient(),
    data.user.id
  );
  if (ownsMilk) {
    redirect("/members");
  }

  const search = await searchParams;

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
      <MetaPixelEvent
        event="CompleteRegistration"
        oncePerSessionKey={`meta_pixel_complete_registration_${data.user.id}`}
      />
      <CheckoutPaymentStep
        flow={flow}
        previewCode={code}
        searchParams={search}
      />
      <SiteFooter className="bg-white" bordered={false} quiet />
    </div>
  );
}
