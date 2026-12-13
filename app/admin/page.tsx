import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/guard";
import { getDashboardData } from "@/lib/admin/dashboard-data";
import { resolveAdminDataMode } from "@/lib/admin/resolve-data-mode";
import { resolveAdminIncludeTest } from "@/lib/admin/include-test-server";
import { parsePeriodSelection, type UtmFilter } from "@/lib/admin/metrics";
import AdminFilters from "./admin-filters";
import AdminHeader from "./admin-header";
import {
  BumpPerformanceSection,
  ByTrafficSourceSection,
  FireAppSubscriptionsSection,
  FunnelSection,
  OfferFlowsSection,
  TopKpiRowSection,
} from "./dashboard-sections";
import RecentOrdersSection from "./recent-orders-section";
import TrendsSection from "./trends-section";
import { kitConfig } from "@/kit.config";
import { withoutMonthlyPlan } from "@/lib/admin/monthly-plan-view";
import { ACTIVE_OFFER_FLOW_KEY } from "@/lib/offers/flows";

/** Matches H1 + section nav — one name for this page. */
export const metadata: Metadata = {
  title: "Dashboard",
};

function filterParam(value: string | undefined): string | null {
  return value && value !== "all" ? value : null;
}

export default async function AdminPage({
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
    period: params.period,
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

  const data = await getDashboardData(mode, period, utm, includeTest);

  return (
    <div className="flex flex-1 flex-col px-4 py-7 tabular-nums sm:px-8 sm:py-8">
      <div className="mx-auto flex w-full min-w-0 max-w-[1240px] flex-col">
        <AdminHeader
          title="Dashboard"
          section="dashboard"
          mode={mode}
          includeTest={includeTest}
          email={admin_user.email}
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
          <TopKpiRowSection
            oneTime={data.oneTimeRevenue}
            kpis={data.kpis}
          />
          <FunnelSection funnel={data.funnel} />
          <BumpPerformanceSection cards={withoutMonthlyPlan(data.offerCards)} />
          <OfferFlowsSection
            flows={(data.offerFlows.filter((f) => f.flowKey === ACTIVE_OFFER_FLOW_KEY).length > 0
              ? data.offerFlows.filter((f) => f.flowKey === ACTIVE_OFFER_FLOW_KEY)
              : data.offerFlows.slice(0, 1)
            ).map((f) => ({ ...f, rows: withoutMonthlyPlan(f.rows) }))}
          />
          <ByTrafficSourceSection
            result={data.byTrafficSource}
            currency={data.oneTimeRevenue.currency}
            adSpendAvailable={data.adSpendAvailable}
          />
          <FireAppSubscriptionsSection
            stats={data.subscriptions}
            customerValue={data.customerValue}
            cacMinorUnits={data.kpis.cacMinorUnits}
            adSpendAvailable={data.adSpendAvailable}
            monthlyPlan={kitConfig.monthlyPlan}
          />
          <TrendsSection
            showMrr={kitConfig.monthlyPlan}
            mrrWeekly={data.trends.mrrWeekly}
            newCustomersWeekly={data.trends.newCustomersWeekly}
            profitWeekly={data.trends.profitWeekly}
            cumulativeProfitPerCustomerWeekly={data.trends.cumulativeProfitPerCustomerWeekly}
            costTrackingAvailable={data.trends.costTrackingAvailable}
          />
          <RecentOrdersSection orders={data.recentOrders} periodText={data.periodText} />
        </div>
      </div>
    </div>
  );
}
