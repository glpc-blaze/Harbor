import type { TraktEpisodeRef } from "./ids";
import type { TraktTarget } from "./types";
import { watchedThresholdForId } from "@/lib/watched-threshold";

const KEY = "harbor.trakt.pendingstops.v1";
// Tracker accounts belong to Harbor profiles; never replay an unowned legacy queue.
import { activeProfileId } from "@/lib/active-profile-id";

let generation = 0;
function storageKey(): string {
  return `${KEY}.${activeProfileId()}`;
}
export function clearPendingStops(): void {
  generation += 1;
  try {
    localStorage.removeItem(storageKey());
  } catch {
    /* ignore unavailable storage */
  }
}
const MAX = 50;
const DEFAULT_WATCHED_PCT = 70;

export type PendingStop = {
  metaId: string;
  episode?: TraktEpisodeRef;
  progress: number;
  watchedThresholdPct?: number;
  verifiedTarget?: TraktTarget;
  at: number;
};

export type ScrobbleStopOutcome = "recorded" | "already-recorded" | "not-found" | "failed";

export type FlushDeps = {
  hasSession: () => boolean;
  resolveTarget: (metaId: string, episode?: TraktEpisodeRef) => TraktTarget | null;
  commit: (
    target: TraktTarget,
    metaId: string,
    progress: number,
    watchedThresholdPct?: number,
    verifiedOnly?: boolean,
  ) => Promise<ScrobbleStopOutcome>;
};

function keyOf(p: Pick<PendingStop, "metaId" | "episode" | "verifiedTarget">): string {
  const t = p.verifiedTarget;
  if (t?.kind === "episode") {
    const ids = (value: object) =>
      JSON.stringify(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
    return t.episodeIds && Object.keys(t.episodeIds).length
      ? `verified:episode:${ids(t.episodeIds)}`
      : `verified:show:${ids(t.show.ids)}:${t.season}:${t.number}`;
  }
  if (t?.kind === "movie")
    return `verified:movie:${JSON.stringify(Object.entries(t.ids).sort(([a], [b]) => a.localeCompare(b)))}`;
  const e = p.episode;
  return `${p.metaId}|${e?.season ?? ""}|${e?.episode ?? ""}`;
}

function load(): PendingStop[] {
  try {
    const raw = localStorage.getItem(storageKey());
    const parsed = raw ? (JSON.parse(raw) as PendingStop[]) : [];
    return Array.isArray(parsed) ? parsed.filter((p) => p && typeof p.metaId === "string") : [];
  } catch {
    return [];
  }
}

function save(list: PendingStop[]): void {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* ignore */
  }
}

export function listPendingStops(): PendingStop[] {
  return load();
}

export function recordPendingStop(
  metaId: string,
  episode: TraktEpisodeRef | undefined,
  progress: number,
  watchedThresholdPct = DEFAULT_WATCHED_PCT,
  verifiedTarget?: TraktTarget,
): PendingStop | undefined {
  if (
    !metaId ||
    !Number.isFinite(progress) ||
    progress < watchedThresholdPct ||
    verifiedTarget?.kind === "show"
  )
    return;
  const next: PendingStop = {
    metaId,
    episode,
    progress: Math.max(0, Math.min(100, progress)),
    watchedThresholdPct,
    ...(verifiedTarget ? { verifiedTarget } : {}),
    at: Date.now(),
  };
  const previous = load();
  const key = keyOf(next);
  const same = previous.find((p) => keyOf(p) === key);
  if (same) next.at = Math.max(next.at, same.at + 1);
  save([next, ...previous.filter((p) => keyOf(p) !== key)]);
  scheduleRetry();
  return next;
}

function clearPending(pending: PendingStop): void {
  // A newer completion can have arrived while this request was in flight.
  save(load().filter((p) => keyOf(p) !== keyOf(pending) || p.at !== pending.at));
}

// In-process live writes own their exact pending row until they settle. If the
// process exits before acknowledgement, the durable row survives for replay.
const liveWrites = new Map<string, PendingStop>();
function liveKey(owner: string, epoch: number, p: PendingStop): string {
  return `${owner}|${epoch}|${keyOf(p)}`;
}

export function beginPendingStop(
  ...args: Parameters<typeof recordPendingStop>
): (outcome: ScrobbleStopOutcome) => void {
  const owner = storageKey();
  const epoch = generation;
  const pending = recordPendingStop(...args);
  if (!pending) return () => {};
  const key = liveKey(owner, epoch, pending);
  liveWrites.set(key, pending);
  return (outcome) => {
    if (liveWrites.get(key) === pending) liveWrites.delete(key);
    if (owner !== storageKey() || epoch !== generation) return;
    if (outcome !== "failed") clearPending(pending);
    else scheduleRetry();
  };
}

let flushDeps: FlushDeps | null = null;

type FlushResult = { flushed: number; remaining: number };
let flushing: Promise<FlushResult> | null = null;
const RETRY_SOON_MS = 20_000;
const RETRY_INTERVAL_MS = 60_000;
let soonTimer: number | null = null;

function attemptFlush(): void {
  if (
    !flushDeps?.hasSession() ||
    !load().length ||
    (typeof navigator !== "undefined" && navigator.onLine === false)
  )
    return;
  void flushPendingStops().catch(() => {});
}

function scheduleRetry(): void {
  if (typeof window === "undefined" || !flushDeps || soonTimer !== null) return;
  soonTimer = window.setTimeout(() => {
    soonTimer = null;
    attemptFlush();
  }, RETRY_SOON_MS);
}

export function flushPendingStops(deps?: FlushDeps): Promise<FlushResult> {
  if (flushing) return flushing;
  flushing = replayPendingStops(deps).finally(() => {
    flushing = null;
  });
  return flushing;
}

async function replayPendingStops(deps?: FlushDeps): Promise<FlushResult> {
  const d = deps ?? flushDeps;
  if (!d || !d.hasSession()) return { flushed: 0, remaining: load().length };
  const owner = storageKey();
  const started = generation;
  const stillOwned = () => owner === storageKey() && started === generation && d.hasSession();
  let flushed = 0;
  for (const p of load()) {
    if (!stillOwned()) break;
    if (liveWrites.has(liveKey(owner, started, p))) continue;
    const target = p.verifiedTarget ?? d.resolveTarget(p.metaId, p.episode);
    if (!target) continue;
    let outcome: ScrobbleStopOutcome = "failed";
    const thresholdPct =
      p.watchedThresholdPct ?? watchedThresholdForId(p.metaId, undefined, DEFAULT_WATCHED_PCT);
    try {
      outcome = await d.commit(
        target,
        p.metaId,
        p.progress >= thresholdPct ? 100 : p.progress,
        thresholdPct,
        Boolean(p.verifiedTarget),
      );
    } catch {
      outcome = "failed";
    }
    if (!stillOwned()) break;
    // not-found is terminal: the episode is absent from the catalog, so retrying is pointless.
    const terminal = outcome !== "failed";
    if (terminal) {
      flushed += 1;
      clearPending(p);
    }
  }
  return { flushed, remaining: load().length };
}

export function armOnlineFlush(deps?: FlushDeps): () => void {
  flushDeps = deps ?? null;
  if (typeof window === "undefined") return () => {};
  const onOnline = () => attemptFlush();
  window.addEventListener("online", onOnline);
  const interval = window.setInterval(attemptFlush, RETRY_INTERVAL_MS);
  scheduleRetry();
  return () => {
    window.removeEventListener("online", onOnline);
    window.clearInterval(interval);
    if (soonTimer !== null) window.clearTimeout(soonTimer);
    soonTimer = null;
    if (flushDeps === deps) flushDeps = null;
  };
}
