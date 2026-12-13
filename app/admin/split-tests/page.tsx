import { requireAdmin } from "@/lib/admin/guard";
import { type AdminDataMode } from "@/lib/admin/data-mode";
import { resolveAdminDataMode } from "@/lib/admin/resolve-data-mode";
import { resolveAdminIncludeTest, runWithIncludeTest } from "@/lib/admin/include-test-server";
import InfoTooltip from "@/app/admin/info-tooltip";
import {
  DUMMY_SAMPLE_TEST,
  getDummyAllSplitTestReports,
  getDummySplitTests,
} from "@/lib/split-tests/dummy-data";
import { parseSplitReportPeriod } from "@/lib/split-tests/period";
import { buildAllSplitTestReports } from "@/lib/split-tests/report";
import { listSplitTests } from "@/lib/split-tests/resolve";
import AdminHeader from "../admin-header";
import SplitTestPeriodFilter from "./period-filter";
import { SplitTestIndexCard } from "./report-sections";

export default async function AdminSplitTestsPage({
  searchParams,
}: {
  searchParams: Promise<{
    data?: string;
    include_test?: string;
    period?: string;
    from?: string;
    to?: string;
  }>;
}) {
  const admin_user = await requireAdmin();
  const params = await searchParams;
  const mode: AdminDataMode = await resolveAdminDataMode(params.data);
  const includeTest = await resolveAdminIncludeTest(params.include_test);
  const period = parseSplitReportPeriod({
    period: params.period,
    from: params.from,
    to: params.to,
  });

  const realTests = await listSplitTests();
  const tests =
    mode === "dummy" ? getDummySplitTests(realTests) : realTests;
  const reports =
    mode === "dummy"
      ? getDummyAllSplitTestReports(tests, period)
      : tests.length > 0
        ? await runWithIncludeTest(includeTest, () =>
            buildAllSplitTestReports(tests, period)
          )
        : [];
  const modeQuery = mode === "dummy" ? "?data=dummy" : "";

  return (
    <div className="flex flex-1 flex-col px-4 py-7 tabular-nums sm:px-8 sm:py-8">
      <div className="mx-auto flex w-full min-w-0 max-w-[1240px] flex-col gap-8">
        <AdminHeader
          title="Split Tests"
          section="split-tests"
          mode={mode}
          includeTest={includeTest}
          email={admin_user.email}
          titleExtra={
            <InfoTooltip text="Once a test is enabled, its versions and split are frozen. To change a test, create a new one." />
          }
        />

        <SplitTestPeriodFilter period={period} />

        {reports.length === 0 ? (
          <div className="rounded-[14px] border border-border bg-surface p-5">
            <p className="text-base text-muted">
              No split tests yet.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {reports.map((report) => (
              <SplitTestIndexCard
                key={report.test.id}
                report={report}
                modeQuery={
                  report.test.id === DUMMY_SAMPLE_TEST.id ||
                  mode === "dummy"
                    ? "?data=dummy"
                    : modeQuery
                }
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
