import type { PostgrestError } from "@supabase/supabase-js";

export interface PagedQueryOptions {
  /** Number of rows to request per page. Defaults to 1000 (Supabase PostgREST default maximum). */
  pageSize?: number;
  /** Maximum total rows to fetch across all pages. Defaults to 50000. */
  maxRows?: number;
}

export interface RangeQueryable<T> {
  range(
    from: number,
    to: number
  ): PromiseLike<{ data: T[] | null; error: PostgrestError | null }>;
}

/**
 * Fetch rows from a PostgREST query across multiple pages using .range().
 * Supabase/PostgREST silently truncates query results at 1,000 rows, even
 * when .limit(N) is called with a higher number.
 *
 * This helper calls .range(from, to) in chunks of pageSize (default 1000)
 * until a page returns fewer than the requested page size or maxRows is reached.
 */
export async function fetchPaged<T = Record<string, unknown>>(
  query: RangeQueryable<T>,
  options: PagedQueryOptions = {}
): Promise<{ data: T[]; error: PostgrestError | null }> {
  const pageSize = options.pageSize ?? 1000;
  const maxRows = options.maxRows ?? 50000;
  const rows: T[] = [];
  let from = 0;

  while (from < maxRows) {
    const to = Math.min(from + pageSize - 1, maxRows - 1);
    const { data, error } = await query.range(from, to);
    if (error) {
      return { data: rows, error };
    }
    if (!data || data.length === 0) {
      break;
    }
    rows.push(...data);
    if (data.length < to - from + 1) {
      break;
    }
    from += pageSize;
  }

  return { data: rows, error: null };
}
