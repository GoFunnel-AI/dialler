import { useCallback, useEffect, useRef, useState } from "react";

/** Rows drawn at first, and added each time the end comes into view. */
const STEP = 200;

/**
 * Draws a long table a piece at a time: the first rows now, more as the person
 * scrolls. Put `endRef` on an element after the last row. `resetKey` changing
 * (another list, another sort) starts again from the top rows.
 */
export function useGrowingRows(total: number, resetKey: string) {
  const [grown, setGrown] = useState({ key: resetKey, shown: STEP });
  const shown = grown.key === resetKey ? grown.shown : STEP;
  const observer = useRef<IntersectionObserver | null>(null);
  const grow = useRef(() => {});
  grow.current = () => {
    if (shown < total) setGrown({ key: resetKey, shown: shown + STEP });
  };
  useEffect(() => () => observer.current?.disconnect(), []);
  // `shown` in the deps gives the marker a new ref each step, so it is watched
  // again: a marker still in view after growing would report nothing new.
  const endRef = useCallback(
    (el: HTMLElement | null) => {
      observer.current?.disconnect();
      observer.current = null;
      if (!el) return;
      observer.current = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) grow.current();
        },
        { rootMargin: "800px" },
      );
      observer.current.observe(el);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shown, resetKey],
  );
  return { shown, more: shown < total, endRef };
}
