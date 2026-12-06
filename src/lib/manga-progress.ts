import { useEffect, useState } from "react";
import { useProfiles } from "./profiles";
import { persistCritical, setItemWithRecovery } from "./storage-recovery";
import { syncDurableStore } from "./durable-store";
import { queueSuwayomiProgress } from "./manga/sources/suwayomi/progress-bridge";

export type MangaProgressEntry = {
  id: string;
  title: string;
  cover?: string;
  sourceId?: string;
  chapterId: string;
  chapterNumber: string | null;
  chapterLabel: string;
  page: number;
  totalPages: number;
  scroll?: number;
  /** Source-page fraction at the viewport center, independent of zoom or viewport. */
  fraction?: number;
  updatedAt: number;
  completed?: boolean;
  upNext?: boolean;
};

const PREFIX = "harbor.mangaread.v1.";
const keyFor = (pid: string) => PREFIX + pid;
export const CONTINUE_READING_LIMIT = 24;

const READ_PREFIX = "harbor.mangaread.chapters.v1.";
const readKeyFor = (pid: string) => READ_PREFIX + pid;

// Preserve legacy small stores. Larger histories are partitioned so a page turn
// or read mark no longer rewrites every title in the profile.
const SHARD_AT = 64 * 1024;
const SHARDS = 32;
const SHARDED = '{"sharded":1}';
function shardKey(base: string, id: string): string {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return `${base}.bucket.${(hash >>> 0) % SHARDS}`;
}
function isSharded(base: string): boolean {
  try {
    return localStorage.getItem(base) === SHARDED;
  } catch {
    return false;
  }
}
function parseArray(key: string): MangaProgressEntry[] {
  const raw: unknown = JSON.parse(localStorage.getItem(key) || "[]");
  return Array.isArray(raw)
    ? raw.filter((e) => e && typeof e.id === "string" && typeof e.chapterId === "string")
    : [];
}
function parseRead(key: string): Record<string, string[]> {
  const raw: unknown = JSON.parse(localStorage.getItem(key) || "{}");
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, string[]>)
    : {};
}
function migrate<T>(
  base: string,
  values: Iterable<[string, T]>,
  empty: () => T,
  merge: (a: T, b: T) => T,
): boolean {
  const buckets = Array.from({ length: SHARDS }, empty);
  for (const [id, value] of values) {
    const index = Number(shardKey(base, id).split(".").at(-1));
    buckets[index] = merge(buckets[index], value);
  }
  // Keep the legacy copy authoritative until every shard is safely written.
  try {
    for (let i = 0; i < SHARDS; i++) {
      if (!setItemWithRecovery(`${base}.bucket.${i}`, JSON.stringify(buckets[i]))) return false;
    }
    if (!setItemWithRecovery(base, SHARDED)) return false;
    persistCritical(base, SHARDED);
    return true;
  } finally {
    if (!isSharded(base)) {
      // Failed migrations must not consume quota or leave deferred shard writes.
      for (let i = 0; i < SHARDS; i++) localStorage.removeItem(`${base}.bucket.${i}`);
      syncDurableStore();
    }
  }
}
function writeProgress(base: string, list: MangaProgressEntry[]): void {
  const raw = JSON.stringify(list);
  if (
    raw.length >= SHARD_AT &&
    migrate(
      base,
      list.map((e) => [e.id, [e]]),
      () => [] as MangaProgressEntry[],
      (a, b) => [...a, ...b],
    )
  )
    return;
  persistCritical(base, raw);
}
function writeRead(base: string, rec: Record<string, string[]>): void {
  const raw = JSON.stringify(rec);
  if (
    raw.length >= SHARD_AT &&
    migrate(
      base,
      Object.entries(rec).map(([id, chapters]) => [id, { [id]: chapters }]),
      () => ({}) as Record<string, string[]>,
      (a, b) => ({ ...a, ...b }),
    )
  )
    return;
  persistCritical(base, raw);
}

const listeners = new Set<() => void>();

function notify(): void {
  for (const l of listeners) l();
}

export function subscribeMangaProgress(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function listMangaProgress(pid: string): MangaProgressEntry[] {
  try {
    const base = keyFor(pid);
    if (!isSharded(base)) return parseArray(base);
    return Array.from({ length: SHARDS }, (_, i) => parseArray(`${base}.bucket.${i}`))
      .flat()
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

function write(pid: string, list: MangaProgressEntry[]): void {
  try {
    writeProgress(keyFor(pid), list);
  } catch {
    return;
  }
}

export function recordMangaProgress(pid: string, entry: MangaProgressEntry): void {
  if (!entry.id || !entry.title) return;
  const base = keyFor(pid);
  if (isSharded(base)) {
    try {
      const key = shardKey(base, entry.id);
      persistCritical(
        key,
        JSON.stringify([entry, ...parseArray(key).filter((e) => e.id !== entry.id)]),
      );
    } catch {
      return;
    }
  } else {
    const prev = listMangaProgress(pid).filter((e) => e.id !== entry.id);
    write(pid, [entry, ...prev]);
  }
  if (entry.completed === true) {
    recordMangaChapterRead(pid, entry.id, entry.chapterId, true);
  }
  notify();
  if (entry.upNext) return;
  queueSuwayomiProgress({
    sourceId: entry.sourceId,
    chapterId: entry.chapterId,
    page: Math.max(0, entry.page - 1),
    totalPages: entry.totalPages,
    completed: entry.completed === true,
  });
}

export function removeMangaProgressEntry(pid: string, id: string): void {
  const base = keyFor(pid);
  if (isSharded(base)) {
    try {
      const key = shardKey(base, id);
      persistCritical(key, JSON.stringify(parseArray(key).filter((e) => e.id !== id)));
    } catch {
      return;
    }
  } else {
    write(
      pid,
      listMangaProgress(pid).filter((e) => e.id !== id),
    );
  }
  notify();
}

export function removeMangaProgress(pid: string): void {
  try {
    const base = keyFor(pid);
    for (let i = 0; i < SHARDS; i++) localStorage.removeItem(`${base}.bucket.${i}`);
    localStorage.removeItem(base);
  } catch {
    return;
  }
  syncDurableStore();
  notify();
}

export function listReadMangaChapters(pid: string, mangaId: string): string[] {
  try {
    const base = readKeyFor(pid);
    const rec = parseRead(isSharded(base) ? shardKey(base, mangaId) : base);
    const arr = rec?.[mangaId];
    return Array.isArray(arr) ? arr.filter((v) => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export function recordMangaChapterRead(
  pid: string,
  mangaId: string,
  chapterId: string,
  silent = false,
): void {
  if (!mangaId || !chapterId) return;
  try {
    const base = readKeyFor(pid);
    const sharded = isSharded(base);
    const key = sharded ? shardKey(base, mangaId) : base;
    const rec = parseRead(key);
    const prev = Array.isArray(rec[mangaId]) ? rec[mangaId] : [];
    if (prev.includes(chapterId)) return;
    rec[mangaId] = [chapterId, ...prev];
    if (sharded) persistCritical(key, JSON.stringify(rec));
    else writeRead(base, rec);
  } catch {
    return;
  }
  if (!silent) notify();
}

export function useReadMangaChapterIds(mangaId?: string): Set<string> {
  const { activeId } = useProfiles();
  const pid = activeId ?? "default";
  const [ids, setIds] = useState<Set<string>>(
    () => new Set(mangaId ? listReadMangaChapters(pid, mangaId) : []),
  );
  useEffect(() => {
    const sync = () => setIds(new Set(mangaId ? listReadMangaChapters(pid, mangaId) : []));
    sync();
    return subscribeMangaProgress(sync);
  }, [pid, mangaId]);
  return ids;
}

export function removeMangaChapterRead(pid: string, mangaId: string, chapterId: string): void {
  if (!mangaId || !chapterId) return;
  try {
    const base = readKeyFor(pid);
    const sharded = isSharded(base);
    const key = sharded ? shardKey(base, mangaId) : base;
    const rec = parseRead(key);
    const prev = Array.isArray(rec[mangaId]) ? rec[mangaId] : [];
    if (!prev.includes(chapterId)) return;
    const next = prev.filter((v) => v !== chapterId);
    if (next.length === 0) delete rec[mangaId];
    else rec[mangaId] = next;
    if (sharded) persistCritical(key, JSON.stringify(rec));
    else writeRead(base, rec);
  } catch {
    return;
  }
  notify();
}

export function useMangaProgressList(): MangaProgressEntry[] {
  const { activeId } = useProfiles();
  const pid = activeId ?? "default";
  const [items, setItems] = useState<MangaProgressEntry[]>(() => listMangaProgress(pid));
  useEffect(() => {
    const sync = () => setItems(listMangaProgress(pid));
    sync();
    return subscribeMangaProgress(sync);
  }, [pid]);
  return items;
}

function normTitle(t: string): string {
  return t.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function useMangaProgressEntry(id?: string, title?: string): MangaProgressEntry | undefined {
  const items = useMangaProgressList();
  if (id) return items.find((e) => e.id === id);
  if (title) {
    const key = normTitle(title);
    if (key) return items.find((e) => normTitle(e.title) === key);
  }
  return undefined;
}

export function resumePageForChapter(
  pid: string,
  mangaId: string,
  _mangaTitle: string,
  chapterId: string,
  _chapterNumber: string | null,
): number | undefined {
  const base = keyFor(pid);
  let items: MangaProgressEntry[];
  try {
    items = isSharded(base) ? parseArray(shardKey(base, mangaId)) : listMangaProgress(pid);
  } catch {
    return undefined;
  }
  const entry = items.find((e) => e.id === mangaId);
  if (!entry) return undefined;
  if (entry.chapterId !== chapterId) return undefined;
  return Math.max(0, (entry.page ?? 1) - 1);
}
