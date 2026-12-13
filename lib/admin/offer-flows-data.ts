import { createAdminClient } from "@/lib/supabase/admin";
import {
  periodBounds,
  periodLabel,
  listProducts,
  listDashboardFacets,
  resolveCampaignIdsForAccount,
  getOfferFlowsPerformance,
  type DashboardFacets,
  type OfferFlowPerformance,
  type PeriodSelection,
  type UtmFilter,
} from "./metrics";
import type { AdminDataMode } from "./data-mode";
import { runWithIncludeTest } from "./include-test-server";
import { getDummyDashboardData } from "./dummy-data";

export type OfferFlowsPageData = {
  mode: AdminDataMode;
  periodText: string;
  facets: DashboardFacets;
  flows: OfferFlowPerformance[];
};

export async function getOfferFlowsPageData(
  mode: AdminDataMode,
  period: PeriodSelection,
  utm: UtmFilter,
  includeTest = false
): Promise<OfferFlowsPageData> {
  if (mode === "dummy") {
    const dummy = getDummyDashboardData(period, utm);
    return {
      mode: "dummy",
      periodText: dummy.periodText,
      facets: dummy.facets,
      flows: dummy.offerFlows,
    };
  }

  return runWithIncludeTest(includeTest, async () => {
    const admin = createAdminClient();
    const { since, until } = periodBounds(period);
    const periodText = periodLabel(period);

    const campaignIdsForAccount = await resolveCampaignIdsForAccount(admin, utm.adAccount);
    const scope = { campaignIdsForAccount };

    const products = await listProducts(admin);
    const [facets, flows] = await Promise.all([
      listDashboardFacets(admin, { period, utm }),
      getOfferFlowsPerformance(admin, products, since, until, utm, scope),
    ]);

    return {
      mode: "live",
      periodText,
      facets,
      flows,
    };
  });
}
