import { useEffect, useRef } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PAGE_SIZE, pageButtons, pageCount, pageFrom, rememberListSearch } from "../lib/paging";

/**
 * The page of a list, kept in the address (`?page=3`) so going back from a lead
 * returns to it. Put `scrollRef` on the scrolling box: a new page or sort
 * starts at the top.
 */
export function usePage(total: number) {
  const { pathname, search } = useLocation();
  const [params, setParams] = useSearchParams();
  const page = pageFrom(params.get("page"), total);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    rememberListSearch(pathname, search);
    scrollRef.current?.scrollTo({ top: 0 });
  }, [pathname, search]);
  function setPage(next: number) {
    setParams(
      (current) => {
        const updated = new URLSearchParams(current);
        if (next > 1) updated.set("page", String(next));
        else updated.delete("page");
        return updated;
      },
      { replace: true },
    );
  }
  const start = (page - 1) * PAGE_SIZE;
  return { page, setPage, start, end: Math.min(start + PAGE_SIZE, total), scrollRef };
}

const BUTTON =
  "flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg border px-2 text-[12px] font-medium tabular-nums disabled:cursor-default disabled:opacity-35";
const IDLE = "border-white/10 bg-white/[0.04] text-white/80 enabled:hover:border-white/25 enabled:hover:text-white";
const CURRENT = "border-sky-400/40 bg-sky-500/20 text-sky-50";

/** "1–50 of 12,698" and the page buttons, under a list. Nothing when it all fits on one page. */
export function Pager({ total, page, onPage }: { total: number; page: number; onPage: (page: number) => void }) {
  const pages = pageCount(total);
  if (pages === 1) return null;
  const first = (page - 1) * PAGE_SIZE + 1;
  return (
    <nav
      aria-label="Pages"
      className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#1c1c1e] px-4 py-2"
    >
      <span className="text-[12px] tabular-nums text-white/60">
        {first.toLocaleString()}–{Math.min(first + PAGE_SIZE - 1, total).toLocaleString()} of {total.toLocaleString()}
      </span>
      <div className="flex items-center gap-1">
        <button type="button" disabled={page === 1} onClick={() => onPage(page - 1)} className={`${BUTTON} ${IDLE}`}>
          <ChevronLeft size={14} aria-hidden /> Previous
        </button>
        {pageButtons(page, pages).map((n, i) =>
          n === null ? (
            <span key={`gap-${i}`} className="px-1 text-[12px] text-white/40">
              …
            </span>
          ) : (
            <button
              key={n}
              type="button"
              aria-label={`Page ${n}`}
              aria-current={n === page ? "page" : undefined}
              onClick={() => onPage(n)}
              className={`${BUTTON} ${n === page ? CURRENT : IDLE}`}
            >
              {n.toLocaleString()}
            </button>
          ),
        )}
        <button type="button" disabled={page === pages} onClick={() => onPage(page + 1)} className={`${BUTTON} ${IDLE}`}>
          Next <ChevronRight size={14} aria-hidden />
        </button>
      </div>
    </nav>
  );
}
