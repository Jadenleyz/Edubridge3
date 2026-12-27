import { describe, expect, it } from 'vitest';
import { fetchAllRows, type RangeQueryable } from '../fetchAll';

function makeFakeBuilder<T>(
  allRows: T[],
  failOnFrom?: number
): { build: () => RangeQueryable<T>; ranges: Array<[number, number]> } {
  const ranges: Array<[number, number]> = [];
  return {
    ranges,
    build: () => ({
      async range(from: number, to: number) {
        ranges.push([from, to]);
        if (failOnFrom !== undefined && from === failOnFrom) {
          return { data: null, error: { message: 'Query failed' } };
        }
        return { data: allRows.slice(from, to + 1), error: null };
      },
    }),
  };
}

describe('fetchAllRows', () => {
  it('loads multiple pages until a short page is returned', async () => {
    const rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }];
    const { build, ranges } = makeFakeBuilder(rows);

    const result = await fetchAllRows(build, 2);

    expect(result).toEqual(rows);
    expect(ranges).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ]);
  });

  it('handles an exact multiple of pageSize by fetching the trailing empty page and stopping', async () => {
    const rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
    const { build, ranges } = makeFakeBuilder(rows);

    const result = await fetchAllRows(build, 2);

    expect(result).toEqual(rows);
    expect(ranges).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ]);
  });

  it('returns an empty array when the query matches zero rows', async () => {
    const { build, ranges } = makeFakeBuilder([]);

    const result = await fetchAllRows(build, 2);

    expect(result).toEqual([]);
    expect(ranges).toEqual([[0, 1]]);
  });

  it('throws an Error when a page returns an error', async () => {
    const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const { build } = makeFakeBuilder(rows, 2);

    await expect(fetchAllRows(build, 2)).rejects.toThrow('Query failed');
  });
});
