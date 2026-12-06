export type ReadingPosition = { page: number; fraction: number };

/** Portable reading anchor: the point at the center of the viewport, in
 * source-page coordinates, independent of display size and zoom. */
export function readingFraction(center: number, start: number, size: number): number {
  return size > 0 ? Math.max(0, Math.min(1, (center - start) / size)) : 0;
}

/** Locate the page nearest the viewport center, even when it is in a gap. */
export function viewportReadingPosition(
  root: HTMLElement,
  pages: readonly (HTMLElement | null)[],
  horizontal: boolean,
  rtl = false,
): ReadingPosition | undefined {
  if (!pages.length) return undefined;
  const offset = Math.abs(horizontal ? root.scrollLeft : root.scrollTop);
  const extent = horizontal
    ? root.scrollWidth - root.clientWidth
    : root.scrollHeight - root.clientHeight;
  if (offset <= 2) return { page: 0, fraction: horizontal && rtl ? 1 : 0 };
  if (offset >= extent - 2) return { page: pages.length - 1, fraction: horizontal && rtl ? 0 : 1 };
  const bounds = root.getBoundingClientRect();
  const center = horizontal ? bounds.left + bounds.width / 2 : bounds.top + bounds.height / 2;
  let best: ReadingPosition | undefined;
  let distance = Infinity;
  for (let page = 0; page < pages.length; page++) {
    const el = pages[page];
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    const start = horizontal ? rect.left : rect.top;
    const size = horizontal ? rect.width : rect.height;
    if (size <= 0) continue;
    const gap = Math.max(start - center, center - start - size, 0);
    if (gap < distance) {
      distance = gap;
      best = { page, fraction: Math.round(readingFraction(center, start, size) * 1000) / 1000 };
      if (gap === 0) break;
    }
  }
  return best;
}

export function centeredScrollOffset(
  scroll: number,
  viewportStart: number,
  viewportSize: number,
  pageStart: number,
  pageSize: number,
  fraction: number,
  min: number,
  max: number,
): number {
  const point = Math.max(0, Math.min(1, fraction));
  return Math.max(
    min,
    Math.min(max, scroll + pageStart - viewportStart + point * pageSize - viewportSize / 2),
  );
}
