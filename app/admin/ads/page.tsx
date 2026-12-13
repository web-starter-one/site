import { requireAdmin } from "@/lib/admin/guard";
import { getAdsDashboardData } from "@/lib/admin/ads-dashboard";
import {
  DEFAULT_VISIBLE_COLS,
  normalizeAdsSelection,
  parseConditionFilters,
  parseVisibleCols,
  type AdsColumnKey,
} from "@/lib/admin/ads-shared";
import { resolveAdminDataMode } from "@/lib/admin/resolve-data-mode";
import { resolveAdminIncludeTest } from "@/lib/admin/include-test-server";
import AdminHeader from "../admin-header";
import AdsChart from "./ads-chart";
import AdsFilters from "./ads-filters";
import AdsSummary from "./ads-summary";
import AdsTable from "./ads-table";

export default async function AdminAdsPage({
  searchParams,
}: {
  searchParams: Promise<{
    period?: string;
    from?: string;
    to?: string;
    adAccount?: string;
    campaign?: string;
    adset?: string;
    ad?: string;
    salesPage?: string;
    delivery?: string;
    level?: string;
    data?: string;
    include_test?: string;
    view?: string;
    cols?: string;
    sort?: string;
    dir?: string;
    q?: string;
    cf?: string;
    page?: string;
    pageSize?: string;
  }>;
}) {
  const admin_user = await requireAdmin();
  const params = await searchParams;
  const mode = await resolveAdminDataMode(params.data);
  const includeTest = await resolveAdminIncludeTest(params.include_test);
  const selection = normalizeAdsSelection(params);

  const data = await getAdsDashboardData(mode, selection, includeTest);

  const visibleCols: AdsColumnKey[] = parseVisibleCols(params.cols) ?? DEFAULT_VISIBLE_COLS;
  const sort = params.sort || "spend";
  const dir = params.dir === "asc" ? "asc" : "desc";
  const search = params.q ?? "";
  const conditions = parseConditionFilters(params.cf);
  const page = Math.max(1, Number(params.page) || 1);
  const pageSize = [25, 50, 100].includes(Number(params.pageSize))
    ? Number(params.pageSize)
    : 25;

  return (
    <div className="flex flex-1 flex-col px-4 py-7 tabular-nums sm:px-8 sm:py-8">
      <div className="mx-auto flex w-full min-w-0 max-w-[1240px] flex-col">
        <AdminHeader
          title="Advertising"
          section="ads"
          mode={mode}
          includeTest={includeTest}
          email={admin_user.email}
        />

        <div>
          <AdsFilters
            period={selection.period}
            adAccount={selection.adAccount}
            campaign={selection.campaign}
            adset={selection.adset}
            ad={selection.ad}
            salesPage={selection.salesPage}
            delivery={selection.delivery}
            adAccountOptions={data.facets.adAccounts}
            campaignOptions={data.facets.campaigns}
            adsetOptions={data.facets.adsets}
            adOptions={data.facets.ads}
            salesPageOptions={data.facets.salesPages}
          />
        </div>

        <div className="mt-7 flex flex-col gap-7">
          <AdsSummary summary={data.summary} adSpendAvailable={data.adSpendAvailable} />
          <AdsChart series={data.dailySeries} adSpendAvailable={data.adSpendAvailable} />
          <AdsTable
            data={data}
            visibleCols={visibleCols}
            sort={sort}
            dir={dir}
            search={search}
            conditions={conditions}
            page={page}
            pageSize={pageSize}
          />
        </div>
      </div>
    </div>
  );
}
