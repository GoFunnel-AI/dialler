/** Rows on one page of a list. */
export const PAGE_SIZE = 50;

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}

/** The page to show for what the address says: a list that got shorter shows its last page. */
export function pageFrom(param: string | null, total: number): number {
  const asked = Number(param);
  if (!Number.isInteger(asked) || asked < 1) return 1;
  return Math.min(asked, pageCount(total));
}

/** First, last, and the pages around the current one; null is a gap ("…"). */
export function pageButtons(page: number, pages: number): (number | null)[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const from = Math.max(2, Math.min(page - 1, pages - 4));
  const to = Math.min(pages - 1, Math.max(page + 1, 5));
  const middle = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return [1, ...(from > 2 ? [null] : []), ...middle, ...(to < pages - 1 ? [null] : []), pages];
}

/** Each list's last page and sort, so the link back from a lead returns to them. */
const lastSearch = new Map<string, string>();

export function rememberListSearch(path: string, search: string): void {
  lastSearch.set(path, search);
}

export function listPathWithSearch(path: string): string {
  return path + (lastSearch.get(path) ?? "");
}
