import { cookies } from "next/headers";
import { AsyncLocalStorage } from "node:async_hooks";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ADMIN_INCLUDE_TEST_COOKIE,
  normalizeIncludeTest,
  parseIncludeTestParam,
} from "./include-test";

const includeTestAls = new AsyncLocalStorage<{ includeTest: boolean }>();

/**
 * Precedence: explicit ?include_test= → cookie → off.
 */
export async function resolveAdminIncludeTest(
  param: string | undefined | null
): Promise<boolean> {
  const fromUrl = parseIncludeTestParam(param);
  if (fromUrl !== null) return fromUrl;

  const jar = await cookies();
  return normalizeIncludeTest(jar.get(ADMIN_INCLUDE_TEST_COOKIE)?.value);
}

export function runWithIncludeTest<T>(includeTest: boolean, fn: () => T): T {
  return includeTestAls.run({ includeTest }, fn);
}

export function includeTestRows(): boolean {
  return includeTestAls.getStore()?.includeTest === true;
}

type ReportingTable =
  | "events"
  | "purchases"
  | "checkout_attribution"
  | "fire_subscriptions";

/**
 * Live admin reads: same as admin.from(table), then after .select()
 * filters is_test = false unless Include test data is on.
 */
export function reportingFrom<Table extends ReportingTable>(
  admin: SupabaseClient,
  table: Table
) {
  const query = admin.from(table);
  const origSelect = query.select.bind(query);
  query.select = ((columns?: string, options?: object) => {
    const next = origSelect(columns, options);
    if (includeTestRows()) return next;
    return next.eq("is_test", false);
  }) as typeof query.select;
  return query;
}

export function withoutTestRows<T>(query: T): T {
  if (includeTestRows()) return query;
  return (query as { eq: (column: string, value: boolean) => T }).eq(
    "is_test",
    false
  );
}
