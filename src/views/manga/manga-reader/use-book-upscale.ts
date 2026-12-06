import { useEffect, useState } from "react";
import { cachedMangaPage } from "@/lib/manga/upscale";
import { cachedBestPage } from "@/lib/manga/upscale/best";
import { MANGA_PAGE_CACHED_EVENT, type MangaPageCachedDetail } from "@/lib/manga/upscale/events";
import { prefetchBestMangaPage, prefetchMangaPage } from "./manga-upscale";

type Options = {
  enabled: boolean;
  quality: "fast" | "best";
  mangaId: string;
  chapterId: string;
  pages: { url: string; headers?: Record<string, string> }[];
  visiblePages: readonly number[];
  autoDownload: boolean;
};

/** The desktop book reads the same persistent results as PageImage and the
 * phone. Only missing visible pages request inference; no remote is required. */
export function useBookUpscale({
  enabled,
  quality,
  mangaId,
  chapterId,
  pages,
  visiblePages,
  autoDownload,
}: Options): (string | null)[] | undefined {
  const scope = JSON.stringify([mangaId, chapterId, quality]);
  const visible = JSON.stringify(visiblePages);
  const [result, setResult] = useState<{ scope: string; urls: (string | null)[] } | null>(null);
  useEffect(() => {
    if (!enabled || !pages.length) return;
    let cancelled = false;
    const indices = (JSON.parse(visible) as number[]).filter((i) => i >= 0 && i < pages.length);
    const entries = new Map<number, { url: string; quality: "fast" | "best" }>();
    const attempted = new Set<number>();
    const key = (i: number) => `${mangaId}:${chapterId}:${i}`;
    let running = false,
      dirty = false;
    const emit = () => {
      if (!cancelled) setResult({ scope, urls: pages.map((_, i) => entries.get(i)?.url ?? null) });
    };
    async function refresh() {
      if (cancelled) return;
      if (running) {
        dirty = true;
        return;
      }
      running = true;
      try {
        for (const i of indices) {
          if (cancelled) break;
          const best = quality === "best" ? await cachedBestPage(key(i)) : null;
          const actual = best ? "best" : "fast";
          const blob = best ?? (await cachedMangaPage(key(i)));
          if (cancelled) break;
          const old = entries.get(i);
          if (blob && old?.quality !== actual) {
            entries.set(i, { url: URL.createObjectURL(blob), quality: actual });
            emit();
            if (old) URL.revokeObjectURL(old.url);
          }
          if ((quality === "best" ? !best : !blob) && !attempted.has(i)) {
            attempted.add(i);
            const p = pages[i];
            const valid = () => !cancelled;
            const job =
              quality === "best"
                ? prefetchBestMangaPage(p.url, p.headers, key(i), autoDownload, true, false, valid)
                : prefetchMangaPage(p.url, p.headers, key(i), false, valid);
            void job.then(refresh, () => {});
          }
        }
      } finally {
        running = false;
        if (dirty && !cancelled) {
          dirty = false;
          void refresh();
        }
      }
    }
    const onCached = (e: Event) => {
      if (indices.some((i) => key(i) === (e as CustomEvent<MangaPageCachedDetail>).detail?.key))
        void refresh();
    };
    window.addEventListener(MANGA_PAGE_CACHED_EVENT, onCached);
    emit();
    void refresh();
    return () => {
      cancelled = true;
      window.removeEventListener(MANGA_PAGE_CACHED_EVENT, onCached);
      for (const entry of entries.values()) URL.revokeObjectURL(entry.url);
    };
  }, [enabled, scope, visible, pages, quality, mangaId, chapterId, autoDownload]);
  return enabled && result?.scope === scope ? result.urls : undefined;
}
