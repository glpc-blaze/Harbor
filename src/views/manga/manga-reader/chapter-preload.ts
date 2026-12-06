import { chapterPages } from "@/lib/manga/api";
import { downloadedPages } from "@/lib/manga-downloads";
import { pageHeadersFor } from "@/lib/manga/plugins/adapter";
import { cachedChapterImage, chapterImageBlob } from "./chapter-image-cache";
import { cachedMangaPage, isMangaUpscalerActive, upscaleMangaPage } from "@/lib/manga/upscale";
import { cachedBestPage, bestModelInstalled, downloadBestModel, prepareBestChapter, isBestUpscalerActive, upscaleBestPage } from "@/lib/manga/upscale/best";
import { planChapterBestHeight, type ChapterSample } from "@/lib/manga/upscale/chapter-model-plan";
import { shouldUpscale, MAX_GPU_PAGE_PIXELS } from "@/lib/manga/upscale/eligibility";
import { isColorBitmap } from "./manga-upscale";

export const NEXT_CHAPTER_PRELOAD_PAGES = 3;
export async function loadReaderChapterUrls(chapterId: string): Promise<string[]> {
  return (await downloadedPages(chapterId)) ?? (await chapterPages(chapterId));
}

type PreloadOptions = {
  mangaId: string;
  chapterId: string;
  upscale: boolean;
  quality: "fast" | "best";
  autoDownload: boolean;
  renderedWidth: number;
  dpr: number;
  valid: () => boolean;
};

/** Warm three compressed pages, sample their color and dimensions, then enhance
 * one eligible page. Best model jobs share one serialized worker with foreground
 * requests. Downloads obey the reader's existing auto-download preference. */
export async function preloadReaderChapter(options: PreloadOptions) {
  const { mangaId, chapterId, valid } = options;
  if (!valid()) return;
  const urls = await loadReaderChapterUrls(chapterId);
  const first = urls.slice(0, NEXT_CHAPTER_PRELOAD_PAGES);
  for (const url of first) {
    if (!valid()) return;
    await chapterImageBlob(url, pageHeadersFor(url), { priority: "near", timeoutMs: 15_000 }).catch(() => {});
  }
  if (!valid() || !options.upscale || !first[0] || !isMangaUpscalerActive()) return;

  const chapterKey = `${mangaId}:${chapterId}`;
  const key = `${chapterKey}:0`;
  const source = cachedChapterImage(first[0], pageHeadersFor(first[0]));
  if (!source) return;
  const bitmap = await createImageBitmap(source);
  let transferred = false;
  try {
    if (!valid()) return;
    let height: number | null = null;
    let color = false;
    if (options.quality === "best") {
      color = isColorBitmap(bitmap);
      const samples: ChapterSample[] = [{ height: bitmap.height, color }];
      for (const url of first.slice(1)) {
        if (!valid()) return;
        const blob = cachedChapterImage(url, pageHeadersFor(url));
        if (!blob) continue;
        try {
          const sample = await createImageBitmap(blob);
          try { samples.push({ height: sample.height, color: isColorBitmap(sample) }); }
          finally { sample.close(); }
        } catch { /* an unreadable sample does not block reading */ }
      }
      const planned = planChapterBestHeight(samples);
      if (planned !== null && valid()) {
        height = prepareBestChapter(chapterKey, planned);
        if (options.autoDownload && !await bestModelInstalled(height) && valid()) {
          // Fetch model bytes ahead of navigation; never fetch for all-color chapters.
          await downloadBestModel(height).catch(() => {});
        }
      }
    }
    if (!valid() || !shouldUpscale({ naturalWidth: bitmap.width, naturalHeight: bitmap.height,
      renderedWidth: options.renderedWidth, dpr: options.dpr, maxPixels: MAX_GPU_PAGE_PIXELS })) return;
    if (options.quality === "best" && !color && height !== null) {
      if (await cachedBestPage(key) || !valid()) return;
      if (isBestUpscalerActive() && await bestModelInstalled(height) && valid()) {
        await upscaleBestPage(key, source, height, true, valid);
        return;
      }
    }
    // Color, Fast preference, or unavailable Best model: use original pixels
    // with the light model, never stack a Best pass on its result.
    if (await cachedMangaPage(key) || !valid()) return;
    transferred = true;
    await upscaleMangaPage(key, bitmap);
  } finally {
    if (!transferred) bitmap.close();
  }
}
