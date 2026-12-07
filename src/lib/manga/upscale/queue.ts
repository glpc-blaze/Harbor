import { UpscaleQueue, type UpscaleQueueState, type UpscaleJobInput } from "./queue-core";
import { gpuJobs } from "./gpu-scheduler";
import { setItemWithRecovery } from "@/lib/storage-recovery";

export const UPSCALE_QUEUE_KEY = "harbor.manga.upscale.queue.v1";
function restore(): UpscaleQueueState | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(UPSCALE_QUEUE_KEY) || "null");
    if (raw && Array.isArray(raw.jobs)) return raw;
  } catch {}
  return undefined;
}
export const chapterUpscaleQueue = new UpscaleQueue(
  (state) => setItemWithRecovery(UPSCALE_QUEUE_KEY, JSON.stringify(state)),
  async (job, valid, onProgress, onModel) => {
    const { preUpscaleChapter } = await import("./chapter");
    if (!job.offlineOnly) {
      const { initMangaSource, ensureMangaSources, listMangaSources } = await import("../sources");
      initMangaSource();
      await ensureMangaSources();
      if (job.sourceId && !listMangaSources().some((s) => s.id === job.sourceId)) {
        const { mangaDownloadStatus } = await import("../../manga-downloads");
        if (mangaDownloadStatus(job.chapterId).status !== "done")
          throw Error("Manga source is no longer available");
      }
    }
    await preUpscaleChapter(job.mangaId, job.chapterId, {
      quality: job.quality,
      autoDownload: job.autoDownload,
      sourceId: job.sourceId,
      offlineOnly: job.offlineOnly,
      isValid: valid,
      onProgress,
      onModel,
    });
  },
  restore(),
  () => gpuJobs.wake(),
);
export function enqueueChapterUpscale(input: UpscaleJobInput) {
  const id = chapterUpscaleQueue.enqueue(input);
  chapterUpscaleQueue.start();
  return id;
}
export function enqueueUpscaleJobs(inputs: readonly UpscaleJobInput[]) {
  const ids = chapterUpscaleQueue.enqueueMany(inputs);
  chapterUpscaleQueue.start();
  return ids;
}
export function startChapterUpscaleQueue() {
  chapterUpscaleQueue.start();
}
