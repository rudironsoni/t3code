/**
 * Rows for a side by side view: each change block puts its i-th deletion beside its i-th addition,
 * a longer side leaves the other empty, and a context row sits on both.
 */
export function pairSplitDiffRows<Row extends { readonly change: "context" | "add" | "delete" }>(
  rows: ReadonlyArray<Row>,
): ReadonlyArray<{ readonly left: Row | null; readonly right: Row | null }> {
  const pairs: Array<{ left: Row | null; right: Row | null }> = [];
  let index = 0;
  while (index < rows.length) {
    const row = rows[index]!;
    if (row.change === "context") {
      pairs.push({ left: row, right: row });
      index += 1;
      continue;
    }
    const deletions: Row[] = [];
    const additions: Row[] = [];
    for (; rows[index]?.change === "delete"; index += 1) deletions.push(rows[index]!);
    for (; rows[index]?.change === "add"; index += 1) additions.push(rows[index]!);
    for (let line = 0; line < Math.max(deletions.length, additions.length); line += 1) {
      pairs.push({ left: deletions[line] ?? null, right: additions[line] ?? null });
    }
  }
  return pairs;
}

/** Every place `query` appears in the lines, ignoring case, in reading order. */
export function findInDiffLines(
  lines: ReadonlyArray<string>,
  query: string,
): ReadonlyArray<{ readonly line: number; readonly start: number; readonly end: number }> {
  if (query.length === 0) return [];
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  return lines.flatMap((text, line) =>
    Array.from(text.matchAll(pattern), ({ index }) => ({
      line,
      start: index,
      end: index + query.length,
    })),
  );
}

interface SearchableDiffRow {
  readonly id: string;
  readonly kind: string;
  readonly content?: string | undefined;
  readonly fileId?: string | undefined;
}

/** One place the searched text appears in a diff's rows. */
export interface DiffRowMatch {
  readonly rowIndex: number;
  readonly rowId: string;
  readonly fileId: string | undefined;
  readonly start: number;
  readonly end: number;
}

const lastSearches = new WeakMap<
  ReadonlyArray<SearchableDiffRow>,
  { readonly query: string; readonly matches: ReadonlyArray<DiffRowMatch> }
>();

/** Every match in the rows' lines, folded files included; the last search of the rows is kept. */
export function findInDiffRows(
  rows: ReadonlyArray<SearchableDiffRow>,
  query: string,
): ReadonlyArray<DiffRowMatch> {
  const known = lastSearches.get(rows);
  if (known?.query === query) return known.matches;
  const lines = rows.flatMap((row, rowIndex) => (row.kind === "line" ? [{ row, rowIndex }] : []));
  const matches = findInDiffLines(
    lines.map(({ row }) => row.content ?? ""),
    query,
  ).map(({ line, start, end }) => {
    const { row, rowIndex } = lines[line]!;
    return { rowIndex, rowId: row.id, fileId: row.fileId, start, end };
  });
  lastSearches.set(rows, { query, matches });
  return matches;
}

/** The matches as the native diff surfaces draw them. */
export interface DiffSearchMarks {
  readonly rangesByRowId: Readonly<
    Record<string, ReadonlyArray<{ readonly start: number; readonly end: number }>>
  >;
  readonly currentRowId: string;
  readonly currentStart: number;
}

// A short query can match on every line; a view only draws marks near the one it shows.
const MARKED_MATCHES_EACH_WAY = 500;

export function diffSearchMarks(
  matches: ReadonlyArray<DiffRowMatch>,
  index: number,
): DiffSearchMarks {
  const rangesByRowId: Record<string, Array<{ start: number; end: number }>> = {};
  const nearby = matches.slice(
    Math.max(0, index - MARKED_MATCHES_EACH_WAY),
    Math.max(0, index) + MARKED_MATCHES_EACH_WAY,
  );
  for (const { rowId, start, end } of nearby) (rangesByRowId[rowId] ??= []).push({ start, end });
  return {
    rangesByRowId,
    currentRowId: matches[index]?.rowId ?? "",
    currentStart: matches[index]?.start ?? -1,
  };
}
