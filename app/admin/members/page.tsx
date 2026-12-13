import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/guard";
import { resolveAdminDataMode } from "@/lib/admin/resolve-data-mode";
import { resolveAdminIncludeTest } from "@/lib/admin/include-test-server";
import { getMembersList, MEMBERS_LIST_LIMIT } from "@/lib/admin/members-list";
import AdminHeader from "../admin-header";

export const metadata: Metadata = {
  title: "Members",
};

export const dynamic = "force-dynamic";

function formatMoney(minorUnits: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: (currency || "usd").toUpperCase(),
  }).format(minorUnits / 100);
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    dateStyle: "medium",
    timeZone: "UTC",
  });
}

// KIT-008: the members table.
export default async function AdminMembersPage({
  searchParams,
}: {
  searchParams: Promise<{ data?: string; include_test?: string }>;
}) {
  const adminUser = await requireAdmin();
  const params = await searchParams;
  const mode = await resolveAdminDataMode(params.data);
  const includeTest = await resolveAdminIncludeTest(params.include_test);
  const data = await getMembersList(mode, includeTest);

  return (
    <div className="flex flex-1 flex-col px-4 py-7 tabular-nums sm:px-8 sm:py-8">
      <div className="mx-auto flex w-full min-w-0 max-w-[1240px] flex-col">
        <AdminHeader
          title="Members"
          section="members"
          mode={mode}
          includeTest={includeTest}
          email={adminUser.email}
        />

        <div className="mt-7 flex flex-col gap-7">
          <section className="flex flex-col gap-3.5">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-2xl font-semibold text-ink">Members</h2>
              <p className="text-sm text-muted">
                {data.total.toLocaleString("en-US")}{" "}
                {data.total === 1 ? "member" : "members"}
              </p>
            </div>

            {data.total > MEMBERS_LIST_LIMIT ? (
              <p className="text-sm text-muted">
                Showing the newest {MEMBERS_LIST_LIMIT}.
              </p>
            ) : null}

            <div className="overflow-hidden rounded-[14px] border border-border bg-surface">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse tabular-nums">
                  <thead>
                    <tr>
                      <th className="whitespace-nowrap border-b border-border px-3.5 py-2.5 text-left text-sm font-semibold text-muted">
                        Member
                      </th>
                      <th className="whitespace-nowrap border-b border-border px-3.5 py-2.5 text-left text-sm font-semibold text-muted">
                        Joined
                      </th>
                      <th className="whitespace-nowrap border-b border-border px-3.5 py-2.5 text-left text-sm font-semibold text-muted">
                        Products
                      </th>
                      <th className="whitespace-nowrap border-b border-border px-3.5 py-2.5 text-right text-sm font-semibold text-muted">
                        Spent
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="px-3.5 py-8 text-center text-base text-muted"
                        >
                          {data.error
                            ? "Something went wrong. Please try again."
                            : "No members yet."}
                        </td>
                      </tr>
                    ) : (
                      data.rows.map((row) => (
                        <tr
                          key={row.id}
                          className="border-b border-border last:border-b-0"
                        >
                          <td className="px-3.5 py-4">
                            <p className="text-base font-semibold text-ink">
                              {row.email}
                              {row.isAdmin ? (
                                <span className="font-normal text-muted">
                                  {" "}
                                  · Admin
                                </span>
                              ) : null}
                            </p>
                            {row.displayName ? (
                              <p className="text-sm text-muted">
                                {row.displayName}
                              </p>
                            ) : null}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-4 text-[15.5px] text-count-neutral">
                            {formatDate(row.joinedAt)}
                          </td>
                          <td className="px-3.5 py-4 text-[15.5px] text-count-neutral">
                            {row.products.length > 0
                              ? row.products.join(", ")
                              : "None"}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-4 text-right text-[15.5px] font-extrabold text-money-in">
                            {formatMoney(row.spentMinorUnits, row.currency)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
