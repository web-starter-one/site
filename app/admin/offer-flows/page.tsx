import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/guard";
import { resolveAdminDataMode } from "@/lib/admin/resolve-data-mode";
import { resolveAdminIncludeTest } from "@/lib/admin/include-test-server";
import { parsePeriodSelection, type UtmFilter } from "@/lib/admin/metrics";
import AdminFilters from "../admin-filters";
import AdminHeader from "../admin-header";
import { withoutMonthlyPlan } from "@/lib/admin/monthly-plan-view";
import InfoTooltip from "@/app/admin/info-tooltip";
import { OfferFlowsCards } from "../dashboard-sections";
import { getOfferFlowsPageData } from "@/lib/admin/offer-flows-data";

export const metadata: Metadata = {
  title: "Offer Flows",
};

function filterParam(value: string | undefined): string | null {
  return value && value !== "all" ? value : null;
}

export default async function AdminOfferFlowsPage({
  searchParams,
}: {
  searchParams: Promise<{
    period?: string;
    from?: string;
    to?: string;
    source?: string;
    adAccount?: string;
    campaign?: string;
    adset?: string;
    ad?: string;
    salesPage?: string;
    data?: string;
    include_test?: string;
  }>;
}) {
  const admin_user = await requireAdmin();
  const params = await searchParams;

  const period = parsePeriodSelection({
    period: params.period ?? "all",
    from: params.from,
    to: params.to,
  });
  const utm: UtmFilter = {
    source: filterParam(params.source),
    medium: null,
    campaign: filterParam(params.campaign),
    content: filterParam(params.adset),
    term: filterParam(params.ad),
    adAccount: filterParam(params.adAccount),
    salesPage: filterParam(params.salesPage),
  };
  const mode = await resolveAdminDataMode(params.data);
  const includeTest = await resolveAdminIncludeTest(params.include_test);

  const data = await getOfferFlowsPageData(mode, period, utm, includeTest);

  return (
    <div className="flex flex-1 flex-col px-4 py-7 tabular-nums sm:px-8 sm:py-8">
      <div className="mx-auto flex w-full min-w-0 max-w-[1240px] flex-col">
        <AdminHeader
          title="Offer Flows"
          section="offer-flows"
          mode={mode}
          includeTest={includeTest}
          email={admin_user.email}
          titleExtra={
            <InfoTooltip text="Performance by offer flow: take-rate is distinct takers ÷ distinct flow buyers with a succeeded front-end purchase in the period. Revenue is that product's money from the flow's checkouts (Monthly Plan: subscription collections). Revenue Per Buyer is revenue divided by flow buyers." />
          }
        />

        <div>
          <AdminFilters
            period={period}
            source={utm.source}
            adAccount={utm.adAccount}
            campaign={utm.campaign}
            adset={utm.content}
            ad={utm.term}
            salesPage={utm.salesPage}
            sourceFieldLabel="Traffic source"
            sourceOptions={data.facets.sources}
            adAccountOptions={data.facets.adAccounts}
            campaignOptions={data.facets.campaigns}
            adsetOptions={data.facets.adsets}
            adOptions={data.facets.ads}
            salesPageOptions={data.facets.salesPages}
            showRefresh
          />
        </div>

        <div className="mt-7 flex flex-col gap-7">
          <OfferFlowsCards
            flows={data.flows.map((f) => ({ ...f, rows: withoutMonthlyPlan(f.rows) }))}
          />
        </div>
      </div>
    </div>
  );
}
