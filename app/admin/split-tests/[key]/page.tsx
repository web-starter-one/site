import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin/guard";
import { type AdminDataMode } from "@/lib/admin/data-mode";
import { resolveAdminDataMode } from "@/lib/admin/resolve-data-mode";
import { resolveAdminIncludeTest, runWithIncludeTest } from "@/lib/admin/include-test-server";
import {
  DUMMY_SAMPLE_TEST,
  getDummySplitTestReport,
} from "@/lib/split-tests/dummy-data";
import { parseSplitReportPeriod } from "@/lib/split-tests/period";
import { buildSplitTestReport } from "@/lib/split-tests/report";
import { getSplitTestByKey } from "@/lib/split-tests/resolve";
import AdminHeader from "../../admin-header";
import SplitTestPeriodFilter from "../period-filter";
import { SplitTestDetailReport } from "../report-sections";

export default async function AdminSplitTestDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{
    period?: string;
    from?: string;
    to?: string;
    data?: string;
    include_test?: string;
  }>;
}) {
  const admin_user = await requireAdmin();
  const { key: rawKey } = await params;
  const key = decodeURIComponent(rawKey);
  const sp = await searchParams;
  const period = parseSplitReportPeriod({
    period: sp.period,
    from: sp.from,
    to: sp.to,
  });
  const mode: AdminDataMode = await resolveAdminDataMode(sp.data);
  const includeTest = await resolveAdminIncludeTest(sp.include_test);

  const realTest = await getSplitTestByKey(key);
  const isFabricatedDummy =
    !realTest && mode === "dummy" && key === DUMMY_SAMPLE_TEST.key;
  const test = realTest ?? (isFabricatedDummy ? DUMMY_SAMPLE_TEST : null);
  if (!test) notFound();

  const report =
    mode === "dummy"
      ? getDummySplitTestReport(test, period)
      : await runWithIncludeTest(includeTest, () =>
          buildSplitTestReport(test, period)
        );

  return (
    <div className="flex flex-1 flex-col px-4 py-7 tabular-nums sm:px-8 sm:py-8">
      <div className="mx-auto flex w-full min-w-0 max-w-[1240px] flex-col gap-8">
        <AdminHeader
          title={test.name}
          section="split-tests"
          mode={mode}
          includeTest={includeTest}
          email={admin_user.email}
        />

        <SplitTestDetailReport
          report={report}
          mode={mode}
          showToggle={!isFabricatedDummy}
          filters={<SplitTestPeriodFilter period={period} />}
        />
      </div>
    </div>
  );
}
