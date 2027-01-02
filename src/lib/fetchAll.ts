export interface RangeQueryResult<T> {
  data: T[] | null;
  error: { message: string; code?: string } | null;
}

export interface RangeQueryable<T> {
  range(from: number, to: number): PromiseLike<RangeQueryResult<T>>;
}

/**
 * Fetches every row of a PostgREST query by paging in `pageSize` chunks so
 * results are never silently truncated at Supabase's 1000-row cap.
 * Callers MUST include a deterministic `.order()` ending with `.order('id')`.
 */
export async function fetchAllRows<T>(
  build: () => RangeQueryable<T>,
  pageSize = 1000
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await build().range(from, from + pageSize - 1);
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return out;
}
