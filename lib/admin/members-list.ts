import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminDataMode } from "@/lib/admin/data-mode";

// KIT-008: the admin's members table. One row per customer, newest first.

export const MEMBERS_LIST_LIMIT = 200;

export type MemberRow = {
  id: string;
  email: string;
  displayName: string | null;
  isAdmin: boolean;
  joinedAt: string;
  products: string[];
  spentMinorUnits: number;
  currency: string;
};

export type MembersList = {
  total: number;
  rows: MemberRow[];
  error: boolean;
};

const DUMMY_ROWS: MemberRow[] = [
  {
    id: "dummy-member-1",
    email: "alex@example.com",
    displayName: "Alex Morgan",
    isAdmin: false,
    joinedAt: "2026-12-08T09:12:00.000Z",
    products: ["Demo Main Product", "Demo Order Bump"],
    spentMinorUnits: 11400,
    currency: "usd",
  },
  {
    id: "dummy-member-2",
    email: "sam@example.com",
    displayName: "Sam Lee",
    isAdmin: false,
    joinedAt: "2026-12-06T16:40:00.000Z",
    products: ["Demo Main Product"],
    spentMinorUnits: 3700,
    currency: "usd",
  },
  {
    id: "dummy-member-3",
    email: "jordan@example.com",
    displayName: null,
    isAdmin: false,
    joinedAt: "2026-12-03T11:05:00.000Z",
    products: ["Demo Main Product", "Demo Order Bump", "Demo Upsell 1"],
    spentMinorUnits: 31100,
    currency: "usd",
  },
  {
    id: "dummy-member-4",
    email: "taylor@example.com",
    displayName: "Taylor Kim",
    isAdmin: false,
    joinedAt: "2026-11-29T20:31:00.000Z",
    products: [],
    spentMinorUnits: 0,
    currency: "usd",
  },
  {
    id: "dummy-member-5",
    email: "owner@example.com",
    displayName: "Site Owner",
    isAdmin: true,
    joinedAt: "2026-11-20T08:00:00.000Z",
    products: [],
    spentMinorUnits: 0,
    currency: "usd",
  },
];

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export async function getMembersList(
  mode: AdminDataMode,
  includeTest: boolean,
): Promise<MembersList> {
  if (mode === "dummy") {
    return { total: DUMMY_ROWS.length, rows: DUMMY_ROWS, error: false };
  }

  const admin = createAdminClient();

  let countQuery = admin
    .from("customers")
    .select("id", { count: "exact", head: true });
  if (!includeTest) countQuery = countQuery.eq("is_test", false);
  const counted = await countQuery;

  let rowsQuery = admin
    .from("customers")
    .select("id, email, display_name, is_admin, created_at")
    .order("created_at", { ascending: false })
    .limit(MEMBERS_LIST_LIMIT);
  if (!includeTest) rowsQuery = rowsQuery.eq("is_test", false);
  const listed = await rowsQuery;

  if (counted.error || listed.error || !listed.data) {
    return { total: 0, rows: [], error: true };
  }

  const rows: MemberRow[] = listed.data.map((customer) => ({
    id: customer.id as string,
    email: customer.email as string,
    displayName: (customer.display_name as string | null) ?? null,
    isAdmin: customer.is_admin === true,
    joinedAt: customer.created_at as string,
    products: [],
    spentMinorUnits: 0,
    currency: "usd",
  }));

  const byId = new Map(rows.map((row) => [row.id, row]));
  const seenCurrency = new Set<string>();

  for (const ids of chunk([...byId.keys()], 100)) {
    const { data: purchases, error } = await admin
      .from("purchases")
      .select("customer_id, amount, currency, created_at, products(name)")
      .eq("status", "succeeded")
      .in("customer_id", ids)
      .order("created_at", { ascending: true });
    if (error || !purchases) {
      return { total: counted.count ?? rows.length, rows, error: true };
    }
    for (const purchase of purchases) {
      const row = byId.get(purchase.customer_id as string);
      if (!row) continue;
      row.spentMinorUnits += (purchase.amount as number) ?? 0;
      if (!seenCurrency.has(row.id)) {
        row.currency = (purchase.currency as string) || "usd";
        seenCurrency.add(row.id);
      }
      const product = purchase.products as unknown as { name?: string } | null;
      const name = product?.name;
      if (name && !row.products.includes(name)) row.products.push(name);
    }
  }

  return { total: counted.count ?? rows.length, rows, error: false };
}
