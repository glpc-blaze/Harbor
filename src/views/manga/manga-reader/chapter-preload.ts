import { chapterPages } from "@/lib/manga/api";
import { downloadedPages } from "@/lib/manga-downloads";
import { pageHeadersFor } from "@/lib/manga/plugins/adapter";
import { cachedChapterImage, chapterImageBlob } from "./chapter-image-cache";
import { cachedMangaPage, isMangaUpscalerActive, upscaleMangaPage } from "@/lib/manga/upscale";
import { cachedBestPage, bestModelInstalled, preferredBestHeight, isBestUpscalerActive, upscaleBestPage } from "@/lib/manga/upscale/best";
import { nearestBestHeight } from "@/lib/manga/upscale/model";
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
  renderedWidth: number;
  dpr: number;
  valid: () => boolean;
};

/** Warm the next chapter's first three compressed images, then one eligible
 * enhanced page. No model downloads or model switches compete with the current
 * chapter. The normal reader and the remote publisher use the same cache IDs. */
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
  const key = `${mangaId}:${chapterId}:0`;
  const source = cachedChapterImage(first[0], pageHeadersFor(first[0]));
  if (!source) return;
  const bitmap = await createImageBitmap(source);
  let transferred = false;
  try {
    if (!valid() || !shouldUpscale({ naturalWidth: bitmap.width, naturalHeight: bitmap.height,
      renderedWidth: options.renderedWidth, dpr: options.dpr, maxPixels: MAX_GPU_PAGE_PIXELS })) return;
    if (options.quality === "best" && !isColorBitmap(bitmap)) {
      const height = nearestBestHeight(bitmap.height);
      // Avoid swapping the model while the foreground chapter is still reading.
      if (!isBestUpscalerActive() || preferredBestHeight() !== height || await cachedBestPage(key) || !await bestModelInstalled(height) || !valid()) return;
      await upscaleBestPage(key, source, height);
    } else {
      if (await cachedMangaPage(key) || !valid()) return;
      transferred = true;
      await upscaleMangaPage(key, bitmap);
    }
  } finally {
    if (!transferred) bitmap.close();
  }
}
