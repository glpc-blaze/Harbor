import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { recordMangaProgress } from "@/lib/manga-progress";
import { setMangaReading } from "@/lib/manga-reading-state";
import { activeMangaSourceId } from "@/lib/manga/sources";
import type { MangaChapter } from "@/lib/manga/api";
import type { ReadingPosition } from "@/lib/manga/reading-position";

const COMPLETED_BOTTOM_PX = 8;

type Args = {
  pid: string;
  manga: { id: string; title: string; cover?: string };
  chapter: MangaChapter;
  label: string;
  total: number;
  currentPage: number;
  index: number;
  loading: boolean;
  failed: boolean;
  paged: boolean;
  book: boolean;
  horizontal?: boolean;
  readingPosition?: ReadingPosition;
  resumeReady?: boolean;
  settled: RefObject<boolean>;
  scrollRef: RefObject<HTMLDivElement | null>;
  disabled?: boolean;
  isDisabled?: () => boolean;
  onCompleted?: () => void;
};

export function useReaderProgress(a: Args): (page: number, lastVisiblePage?: number) => void {
  const {
    pid,
    manga,
    chapter,
    label,
    total,
    currentPage,
    index,
    loading,
    failed,
    paged,
    book,
    horizontal = false,
    readingPosition,
    resumeReady = true,
    settled,
    scrollRef,
    disabled,
    isDisabled,
    onCompleted,
  } = a;

  const blockedRef = useRef(() => Boolean(disabled || isDisabled?.()));
  blockedRef.current = () => Boolean(disabled || isDisabled?.());
  const onCompletedRef = useRef(onCompleted);
  onCompletedRef.current = onCompleted;
  const completedKeyRef = useRef<string | null>(null);
  const completedStateRef = useRef(false);
  const liveRef = useRef({ loading, failed, total, currentPage, paged, book, settled: false });
  liveRef.current = {
    loading,
    failed,
    total,
    currentPage,
    paged,
    book,
    settled: settled.current && resumeReady,
  };
  const idsRef = useRef({ mangaId: manga.id, chapterId: chapter.id });
  idsRef.current = { mangaId: manga.id, chapterId: chapter.id };

  const isCompleteNow = (page?: number, lastVisiblePage?: number) => {
    const s = liveRef.current;
    if (s.loading || s.failed || s.total === 0 || !s.settled) return false;
    const at = page ?? s.currentPage;
    if (s.book) return (lastVisiblePage ?? at + 1) >= s.total;
    if (s.paged) return at >= s.total;
    if (at < s.total - 1) return false;
    const root = scrollRef.current;
    if (!root) return false;
    return horizontal
      ? Math.abs(root.scrollLeft) + root.clientWidth >= root.scrollWidth - COMPLETED_BOTTOM_PX
      : root.scrollTop + root.clientHeight >= root.scrollHeight - COMPLETED_BOTTOM_PX;
  };

  const fireCompleted = (page?: number, lastVisiblePage?: number): boolean => {
    if (blockedRef.current()) return false;
    const ids = idsRef.current;
    const key = `${ids.mangaId}|${ids.chapterId}`;
    if (completedKeyRef.current !== key) {
      completedKeyRef.current = key;
      completedStateRef.current = false;
    }
    const done = isCompleteNow(page, lastVisiblePage);
    const was = completedStateRef.current;
    completedStateRef.current = done;
    if (done && !was) onCompletedRef.current?.();
    return done && !was;
  };

  useEffect(() => {
    if (disabled) return;
    const root = scrollRef.current;
    if (!root) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const s = liveRef.current;
        if (s.paged || s.book || !s.settled) return;
        fireCompleted();
      });
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      root.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [disabled, scrollRef, horizontal, loading, failed, paged, book, chapter.id]);

  useEffect(() => {
    if (blockedRef.current() || loading || failed || total === 0 || !manga.title) return;
    setMangaReading({
      mangaId: manga.id,
      title: manga.title,
      cover: manga.cover,
      chapter: chapter.chapter,
      chapterLabel: label,
      page: Math.min(currentPage + 1, total),
      totalPages: total,
    });
  }, [
    loading,
    failed,
    total,
    currentPage,
    index,
    manga.id,
    manga.title,
    manga.cover,
    chapter.id,
    chapter.chapter,
    label,
    disabled,
  ]);

  useEffect(() => {
    if (
      blockedRef.current() ||
      book ||
      !settled.current ||
      !resumeReady ||
      loading ||
      failed ||
      total === 0 ||
      !manga.title
    )
      return;
    fireCompleted();
    setMangaReading({
      mangaId: manga.id,
      title: manga.title,
      cover: manga.cover,
      chapter: chapter.chapter,
      chapterLabel: label,
      page: Math.min(currentPage + 1, total),
      totalPages: total,
    });
    const t = window.setTimeout(() => {
      if (
        blockedRef.current() ||
        idsRef.current.mangaId !== manga.id ||
        idsRef.current.chapterId !== chapter.id
      )
        return;
      if (completedKeyRef.current === `${manga.id}|${chapter.id}` && completedStateRef.current)
        return;
      const root = scrollRef.current;
      const scroll =
        !paged && !horizontal && root && root.scrollHeight > 0
          ? root.scrollTop / root.scrollHeight
          : undefined;
      const anchor = !paged ? readingPosition : undefined;
      recordMangaProgress(pid, {
        id: manga.id,
        title: manga.title,
        cover: manga.cover,
        sourceId: activeMangaSourceId(),
        chapterId: chapter.id,
        chapterNumber: chapter.chapter,
        chapterLabel: label,
        page: Math.min((anchor?.page ?? currentPage) + 1, total),
        totalPages: total,
        scroll,
        fraction: anchor?.fraction,
        updatedAt: Date.now(),
      });
    }, 700);
    return () => window.clearTimeout(t);
  }, [
    currentPage,
    total,
    index,
    loading,
    failed,
    paged,
    book,
    pid,
    manga.id,
    manga.title,
    manga.cover,
    chapter.id,
    chapter.chapter,
    label,
    settled,
    scrollRef,
    disabled,
    horizontal,
    readingPosition,
    resumeReady,
  ]);

  return (p: number, lastVisiblePage?: number) => {
    if (
      blockedRef.current() ||
      !manga.title ||
      total === 0 ||
      loading ||
      failed ||
      idsRef.current.mangaId !== manga.id ||
      idsRef.current.chapterId !== chapter.id
    )
      return;
    const page = Math.min(p + 1, total);
    const justCompleted = fireCompleted(p, lastVisiblePage);
    setMangaReading({
      mangaId: manga.id,
      title: manga.title,
      cover: manga.cover,
      chapter: chapter.chapter,
      chapterLabel: label,
      page,
      totalPages: total,
    });
    if (justCompleted || completedStateRef.current) return;
    recordMangaProgress(pid, {
      id: manga.id,
      title: manga.title,
      cover: manga.cover,
      sourceId: activeMangaSourceId(),
      chapterId: chapter.id,
      chapterNumber: chapter.chapter,
      chapterLabel: label,
      page,
      totalPages: total,
      updatedAt: Date.now(),
    });
  };
}
