import { chapterPages } from "@/lib/manga/api";
import { downloadedPages } from "@/lib/manga-downloads";
import { pageHeadersFor } from "@/lib/manga/plugins/adapter";
import { cachedChapterImage, chapterImageBlob } from "./chapter-image-cache";
import { cachedMangaPage, isMangaUpscalerActive, upscaleMangaPage } from "@/lib/manga/upscale";
import {
  cachedBestPage,
  bestModelInstalled,
  downloadBestModel,
  prepareBestChapter,
  isBestUpscalerActive,
  upscaleBestPage,
} from "@/lib/manga/upscale/best";
import { planChapterBestHeight, type ChapterSample } from "@/lib/manga/upscale/chapter-model-plan";
import { shouldUpscale, MAX_GPU_PAGE_PIXELS } from "@/lib/manga/upscale/eligibility";
import { isColorBitmap } from "./manga-upscale";
import { PreparedChapters } from "@/lib/manga/prepared-chapters";
import { detectWebtoon, measureSpreadAspects } from "./reader-utils";
import type { MangaPage } from "@/lib/manga/plugins/adapter";

type PreparedChapter = { pages: MangaPage[]; autoLong: boolean; aspects?: number[] };
const preparedChapters = new PreparedChapters<PreparedChapter>();
const preparedKey = (profile: string, manga: string, chapter: string) =>
  JSON.stringify([profile, manga, chapter]);

export function takePreparedReaderChapter(
  profile: string,
  manga: string,
  chapter: string,
): PreparedChapter | undefined {
  const prepared = preparedChapters.take(preparedKey(profile, manga, chapter));
  const first = prepared?.pages[0];
  return first && cachedChapterImage(first.url, first.headers) ? prepared : undefined;
}

/** Warm compressed original bytes sequentially, always leaving slots for
 * foreground requests. Do not start another image after the byte budget. */
export async function warmReaderPages(
  pages: readonly MangaPage[],
  maxBytes: number,
  valid: () => boolean,
): Promise<string[]> {
  let bytes = 0;
  const warmed: string[] = [];
  for (const page of pages) {
    if (!valid() || bytes >= maxBytes) break;
    try {
      const blob = await chapterImageBlob(page.url, page.headers, {
        priority: "near",
        timeoutMs: 15_000,
      });
      bytes += blob.size;
      warmed.push(page.url);
    } catch {
      /* a speculative failure must not interrupt the reader */
    }
  }
  return warmed;
}
export async function loadReaderChapterUrls(chapterId: string): Promise<string[]> {
  return (await downloadedPages(chapterId)) ?? (await chapterPages(chapterId));
}

type PreloadOptions = {
  profileId: string;
  pageBudget: number;
  maxBytes: number;
  prepareSpreads: boolean;
  mangaId: string;
  chapterId: string;
  upscale: boolean;
  quality: "fast" | "best";
  autoDownload: boolean;
  renderedWidth: number;
  dpr: number;
  valid: () => boolean;
};

/** Warm a bounded adaptive window, sample up to three pages, then enhance
 * one eligible page. Best model jobs share one serialized worker with foreground
 * requests. Downloads obey the reader's existing auto-download preference. */
export async function preloadReaderChapter(options: PreloadOptions) {
  const { mangaId, chapterId, valid } = options;
  if (!valid()) return;
  const urls = await loadReaderChapterUrls(chapterId);
  const first = urls.slice(0, Math.min(12, Math.max(1, options.pageBudget)));
  await warmReaderPages(
    first.map((url) => ({ url, headers: pageHeadersFor(url) })),
    options.maxBytes,
    valid,
  );
  // Keep the first image hot if the later images have approached the budget.
  if (first[0]) cachedChapterImage(first[0], pageHeadersFor(first[0]));
  if (!valid() || !first[0]) return;
  // Resolve chapter metadata and reading layout before navigation. Keep this
  // independent of inference so slow model preparation cannot block opening.
  if (cachedChapterImage(first[0], pageHeadersFor(first[0]))) {
    const pages = urls.map((url) => {
      const headers = pageHeadersFor(url);
      return headers ? { url, headers } : { url };
    });
    void detectWebtoon(urls)
      .then((autoLong) => {
        if (!valid()) return;
        const key = preparedKey(options.profileId, mangaId, chapterId);
        preparedChapters.put(key, { pages, autoLong });
        if (!autoLong && options.prepareSpreads) {
          void measureSpreadAspects(urls, valid)
            .then((aspects) => {
              if (valid()) preparedChapters.put(key, { pages, autoLong, aspects });
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
  }
  if (!options.upscale || !isMangaUpscalerActive()) return;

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
      for (const url of first.slice(1, 3)) {
        if (!valid()) return;
        const blob = cachedChapterImage(url, pageHeadersFor(url));
        if (!blob) continue;
        try {
          const sample = await createImageBitmap(blob);
          try {
            samples.push({ height: sample.height, color: isColorBitmap(sample) });
          } finally {
            sample.close();
          }
        } catch {
          /* an unreadable sample does not block reading */
        }
      }
      const planned = planChapterBestHeight(samples);
      if (planned !== null && valid()) {
        height = prepareBestChapter(chapterKey, planned);
        if (options.autoDownload && !(await bestModelInstalled(height)) && valid()) {
          // Fetch model bytes ahead of navigation; never fetch for all-color chapters.
          await downloadBestModel(height).catch(() => {});
        }
      }
    }
    if (
      !valid() ||
      !shouldUpscale({
        naturalWidth: bitmap.width,
        naturalHeight: bitmap.height,
        renderedWidth: options.renderedWidth,
        dpr: options.dpr,
        maxPixels: MAX_GPU_PAGE_PIXELS,
      })
    )
      return;
    if (options.quality === "best" && !color && height !== null) {
      if ((await cachedBestPage(key)) || !valid()) return;
      if (isBestUpscalerActive() && (await bestModelInstalled(height)) && valid()) {
        await upscaleBestPage(key, source, height, true, valid);
        return;
      }
    }
    // Color, Fast preference, or unavailable Best model: use original pixels
    // with the light model, never stack a Best pass on its result.
    if ((await cachedMangaPage(key)) || !valid()) return;
    transferred = true;
    await upscaleMangaPage(key, bitmap, true, valid);
  } finally {
    if (!transferred) bitmap.close();
  }
}
