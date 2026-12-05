import { safeFetch as fetch } from "@/lib/safe-fetch";
import { invoke } from "@tauri-apps/api/core";
import { dwarn } from "@/lib/debug";
import { completedTorrentDownloadFor } from "@/lib/download/downloads-store";
import { hasUncachedMarker, isP2pStream } from "./cached";
import { prewarmP2pStream } from "./p2p-prewarm";
import { streamSubtitles } from "./stream-subtitles";
import {
  magnetFromHash,
  type DebridResult,
  type DebridStore,
  type DirectLink,
} from "@/lib/debrid/types";
import {
  getPreparedDebridLink,
  invalidatePreparedDebridLink,
} from "@/lib/debrid/playback-preparation";
import {
  beginTorrentPlaybackHandoff,
  lastEngineAddError,
  scheduleAbandonedTorrentRemoval,
  torrentEngineAdd,
  torrentEngineSelect,
  type AddResult,
} from "@/lib/torrent/local-engine";
import {
  buildTorrentStreamUrl,
  createAndListFiles,
  directTorrentEnabled,
  engineP2pEligible,
  isHostedTorrentServerUrl,
  isVideoFileName,
  localTorrentAllowed,
  trackersFromSources,
  type TorrentFile,
} from "@/lib/torrent/stremio-stream";
import {
  probeStremioServer,
  remoteStreamServerStrict,
  remoteStreamServerUrl,
} from "@/lib/stremio-server";
import type { ParsedStream, ScoredStream } from "./types";
import type { FileIdentity, SelectionContext } from "./selection";
import {
  correctedEpisodeFileIndex,
  isSeriesHint,
  pickEpisodeFile,
  providerFileIndex,
  type EpisodeHint,
} from "./episode-file";

export type AttemptStage = "select" | "provider" | "link" | "validate";
export type AttemptDiagnostic = {
  slug: string;
  stage: AttemptStage;
  code: string;
  status?: number;
  raw?: unknown;
  file?: FileIdentity;
  verified: boolean;
};

export type ResolveResult =
  | { ok: true; data: DirectLink; via: string; readiness?: LinkReadiness }
  | {
      ok: false;
      code: string;
      tried: Array<{ slug: string; code: string }>;
      webUrl?: string;
      selection?: SelectionContext;
      diagnostics?: AttemptDiagnostic[];
    };

/**
 * Picks the failure code that best describes what actually blocked playback.
 * A validated link is stronger evidence than a provider that never selected a
 * file, so link and validation failures come before provider-stage ones.
 */
export function chooseResolveFailure(
  diagnostics: AttemptDiagnostic[],
  selection?: SelectionContext,
): string {
  const hasValidationStub = diagnostics.some(
    (d) => d.stage === "validate" && d.code === "stub-or-error-video",
  );
  if (hasValidationStub) return "stub-or-error-video";
  const verifiedLink = diagnostics.some((d) => d.stage === "link" && d.verified);
  if (verifiedLink) return "link-failure";
  const verifiedProvider = diagnostics.some((d) => d.stage === "provider" && d.verified);
  if (verifiedProvider) return "provider-failure";
  const hasSelectionFailure = diagnostics.some((d) => d.stage === "select");
  if (selection?.scope === "file" && hasSelectionFailure) return "exact-file-unavailable";
  if (
    selection?.mediaKind === "series" &&
    diagnostics.some((d) => d.stage === "select" && d.code === "episode-unconfirmed")
  ) {
    return "episode-unconfirmed";
  }
  return "provider-failure";
}

function providerFailureDiagnostic(
  slug: string,
  failure: { code: string; status?: number; raw?: unknown },
  selection?: SelectionContext,
): AttemptDiagnostic {
  if (failure.code === "link-failure") {
    const diagnostic: AttemptDiagnostic = {
      slug,
      stage: "link",
      code: failure.code,
      file: selection?.file,
      verified: true,
    };
    if (failure.status != null) diagnostic.status = failure.status;
    if (failure.raw !== undefined) diagnostic.raw = failure.raw;
    return diagnostic;
  }
  if (failure.code === "exact-file-unavailable" || failure.code === "episode-unconfirmed") {
    return {
      slug,
      stage: "select",
      code: failure.code,
      file: selection?.file,
      verified: false,
    };
  }
  const diagnostic: AttemptDiagnostic = {
    slug,
    stage: "provider",
    code: failure.code,
    verified: false,
  };
  if (failure.status != null) diagnostic.status = failure.status;
  if (failure.raw !== undefined) diagnostic.raw = failure.raw;
  if (selection?.file) diagnostic.file = selection.file;
  return diagnostic;
}

function engineSelectionDiagnostic(selection?: SelectionContext): AttemptDiagnostic | null {
  if (
    lastEngineFailure !== "episode-unconfirmed" &&
    lastEngineFailure !== "exact-file-unavailable"
  ) {
    return null;
  }
  return {
    slug: "engine",
    stage: "select",
    code: lastEngineFailure,
    file: selection?.file,
    verified: false,
  };
}

export type LinkReadiness = {
  exactUrlValidated: boolean;
  method: "provider-size" | "not-checked";
  sizeBytes: number | null;
};

type LinkValidation = { ok: boolean; readiness: LinkReadiness };

const ERROR_VIDEO_MAX_BYTES = 80 * 1024 * 1024;
const VIDEO_EXT_RE =
  /\.(mkv|mp4|avi|mov|m4v|webm|ts|m3u8|mpd|flv|wmv|m2ts|mpg|mpeg|ogv|3gp)(\?|#|$)/i;
const REMOTE_CREATE_TIMEOUT_MS = 15000;

type EngineFailure =
  | "unreachable"
  | "no-files"
  | "episode-unconfirmed"
  | "exact-file-unavailable"
  | null;

let lastEngineFailure: EngineFailure = null;

async function probeIsWebPage(
  url: string,
  headers: Record<string, string> | undefined,
  signal: AbortSignal,
): Promise<boolean> {
  try {
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    signal.addEventListener("abort", onAbort);
    const timer = setTimeout(() => ac.abort(), 3500);
    const res = await fetch(url, {
      method: "HEAD",
      headers: headers ?? {},
      signal: ac.signal,
    }).finally(() => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    });
    if (!res.ok) return false;
    const ct = res.headers.get("content-type") ?? "";
    return /^\s*(?:text\/html|application\/xhtml)/i.test(ct);
  } catch {
    return false;
  }
}

export async function resolveStream(
  stream: ParsedStream | ScoredStream,
  debrids: DebridStore[],
  signal: AbortSignal,
  userCommitted = false,
  forceP2p = false,
  hint?: EpisodeHint,
  allowP2pFallback = true,
  allowCompletedDownload = true,
  selection?: SelectionContext,
): Promise<ResolveResult> {
  // A series pack's `size` is the whole torrent; only the per-file size is evidence about the episode link.
  const expectedSize =
    stream.behaviorHints?.videoSize ??
    (selection?.scope === "episode" ? null : (stream.size ?? null));
  const tried: Array<{ slug: string; code: string }> = [];
  const diagnostics: AttemptDiagnostic[] = [];
  if (allowCompletedDownload && stream.infoHash) {
    const completed = await completedTorrentDownloadFor(stream.infoHash, stream.fileIdx, hint);
    if (completed) {
      return {
        ok: true,
        via: "local-download",
        data: {
          url: completed.path,
          fileIdx: completed.torrentFileIdx ?? stream.fileIdx,
          filesize: completed.totalBytes ?? completed.receivedBytes,
          notWebReady: true,
          filename: completed.streamLabel ?? undefined,
          subtitles: streamSubtitles(stream),
        },
      };
    }
  }

  if (forceP2p && stream.infoHash && engineP2pEligible(stream)) {
    const direct = await tryTorrentEngine(stream, signal, hint, selection);
    if (direct) return { ok: true, data: direct, via: "p2p" };
    if (signal.aborted) return { ok: false, code: "aborted", tried, selection };
    const selectionFailure = engineSelectionDiagnostic(selection);
    return {
      ok: false,
      code: engineFailureCode(),
      tried,
      selection,
      diagnostics: selectionFailure ? [selectionFailure] : [],
    };
  }

  if (stream.infoHash && isHostedTorrentServerUrl(stream.url) && engineP2pEligible(stream)) {
    const direct = await tryTorrentEngine(stream, signal, hint, selection);
    if (direct) return { ok: true, data: direct, via: "p2p" };
    if (signal.aborted) return { ok: false, code: "aborted", tried };
    const selectionFailure = engineSelectionDiagnostic(selection);
    if (selectionFailure) {
      return {
        ok: false,
        code: selectionFailure.code,
        tried,
        selection,
        diagnostics: [...diagnostics, selectionFailure],
      };
    }
  }

  if (stream.url && stream.url !== "#") {
    const headers = stream.behaviorHints?.proxyHeaders?.request ?? stream.behaviorHints?.headers;
    const filename = stream.behaviorHints?.filename ?? stream.behaviorHints?.fileName;
    // A manual source selection is already an explicit playback commitment.
    // Let mpv validate an extensionless media URL instead of delaying it behind
    // a separate HEAD request that many signed/CDN URLs reject. Automatic picks
    // retain the webpage guard because they have no user confirmation step.
    if (!userCommitted && !stream.infoHash && !VIDEO_EXT_RE.test(stream.url)) {
      if (await probeIsWebPage(stream.url, headers, signal)) {
        return { ok: false, code: "web-page", tried: [], webUrl: stream.url };
      }
      if (signal.aborted) return { ok: false, code: "aborted", tried };
    }
    const data: DirectLink = {
      url: stream.url,
      filename,
      filesize: stream.behaviorHints?.videoSize,
      headers,
      notWebReady: stream.behaviorHints?.notWebReady,
      subtitles: streamSubtitles(stream),
    };
    const validation = validateLink(data, expectedSize);
    if (validation.ok) {
      return { ok: true, data, via: "direct", readiness: validation.readiness };
    }
    tried.push({ slug: "direct", code: "stub-or-error-video" });
    diagnostics.push({
      slug: "direct",
      stage: "validate",
      code: "stub-or-error-video",
      file: selection?.file,
      verified: true,
    });
    if (debrids.length === 0 || !stream.infoHash) {
      return { ok: false, code: "stub-or-error-video", tried, selection, diagnostics };
    }
  }
  if (stream.url === "#") {
    return { ok: false, code: "addon-not-configured", tried: [] };
  }
  if (stream.externalUrl) {
    return { ok: false, code: "external-url-only", tried: [] };
  }
  if (stream.ytId) {
    if (signal.aborted) return { ok: false, code: "aborted", tried };
    try {
      const data = await invoke<DirectLink>("resolve_youtube_stream", { videoId: stream.ytId });
      if (signal.aborted) return { ok: false, code: "aborted", tried };
      return { ok: true, data: { ...data, subtitles: streamSubtitles(stream) }, via: "youtube" };
    } catch {
      return { ok: false, code: signal.aborted ? "aborted" : "youtube-only", tried };
    }
  }
  if (stream.nzbUrl) {
    return { ok: false, code: "nzb-needs-external-player", tried: [] };
  }
  if (!stream.infoHash) {
    return { ok: false, code: "no-source", tried };
  }
  if (debrids.length === 0) {
    if (!allowP2pFallback) return { ok: false, code: "no-debrid-configured", tried, selection };
    const direct = await tryTorrentEngine(stream, signal, hint, selection);
    if (direct) return { ok: true, data: direct, via: "p2p" };
    if (signal.aborted) return { ok: false, code: "aborted", tried, selection };
    const selectionFailure = engineSelectionDiagnostic(selection);
    return {
      ok: false,
      code: engineFailureCode(),
      tried,
      selection,
      diagnostics: selectionFailure ? [selectionFailure] : [],
    };
  }
  const sorted = sortDebridsForStream(stream, debrids);
  if (!userCommitted) {
    const cachedMap = stream.cached ?? {};
    const libMap = (stream as { inLibrary?: Record<string, boolean> }).inLibrary ?? {};
    const anyCached = sorted.some((d) => cachedMap[d.slug] === true || libMap[d.slug] === true);
    if (!anyCached) {
      return { ok: false, code: "uncached-not-committed", tried };
    }
  }
  const cachedMap = stream.cached ?? {};
  const libMap = (stream as { inLibrary?: Record<string, boolean> }).inLibrary ?? {};
  const anyCached = sorted.some((d) => cachedMap[d.slug] === true || libMap[d.slug] === true);
  if (
    allowP2pFallback &&
    userCommitted &&
    !anyCached &&
    hasUncachedMarker(stream) &&
    engineP2pEligible(stream)
  ) {
    const direct = await tryTorrentEngine(stream, signal, hint, selection);
    if (direct) return { ok: true, data: direct, via: "p2p" };
    if (signal.aborted) return { ok: false, code: "aborted", tried };
  }
  const magnet = magnetFromHash(stream.infoHash);
  const fileName = stream.behaviorHints?.filename ?? stream.behaviorHints?.fileName;
  for (const d of sorted) {
    if (signal.aborted) {
      return { ok: false, code: "aborted", tried };
    }
    const prepared = await getPreparedDebridLink(stream, d, hint, signal, selection);
    const r: DebridResult<DirectLink> = prepared
      ? { ok: true, data: prepared }
      : await d.playableUrl(magnet, stream.fileIdx, signal, hint, fileName, selection);
    if (!r.ok) {
      tried.push({ slug: d.slug, code: r.code });
      if (r.code === "aborted")
        return { ok: false, code: "aborted", tried, selection, diagnostics };
      diagnostics.push(providerFailureDiagnostic(d.slug, r, selection));
      continue;
    }
    const validation = validateLink(r.data, expectedSize);
    if (validation.ok) {
      return { ok: true, data: r.data, via: d.slug, readiness: validation.readiness };
    }
    invalidatePreparedDebridLink(stream, d, hint);
    dwarn(
      `[resolve] ${d.slug} returned suspicious link (likely error/downloading video), trying next debrid`,
    );
    tried.push({ slug: d.slug, code: "stub-or-error-video" });
    diagnostics.push({
      slug: d.slug,
      stage: "validate",
      code: "stub-or-error-video",
      file: selection?.file,
      verified: true,
    });
  }
  if (allowP2pFallback && !anyCached) {
    const direct = await tryTorrentEngine(stream, signal, hint, selection);
    if (direct) return { ok: true, data: direct, via: "p2p" };
    if (signal.aborted) return { ok: false, code: "aborted", tried, selection, diagnostics };
    if (directTorrentEnabled()) {
      const selectionFailure = engineSelectionDiagnostic(selection);
      if (selectionFailure) diagnostics.push(selectionFailure);
      return {
        ok: false,
        code: engineFailureCode(),
        tried,
        selection,
        diagnostics,
      };
    }
  }
  const code =
    diagnostics.length > 0
      ? chooseResolveFailure(diagnostics, selection)
      : (tried[tried.length - 1]?.code ?? "all-debrids-failed");
  return { ok: false, code, tried, selection, diagnostics };
}

export function shouldPreferP2pDownload(stream: ParsedStream | ScoredStream): boolean {
  return isP2pStream(stream) && engineP2pEligible(stream);
}

function validateLink(link: DirectLink, expectedSize: number | null): LinkValidation {
  if (link.filesize != null && link.filesize > 0) {
    if (link.filesize < ERROR_VIDEO_MAX_BYTES) {
      if (expectedSize == null || expectedSize > ERROR_VIDEO_MAX_BYTES) {
        return {
          ok: false,
          readiness: {
            exactUrlValidated: false,
            method: "provider-size",
            sizeBytes: link.filesize,
          },
        };
      }
    }
    if (
      expectedSize != null &&
      link.filesize < expectedSize * 0.4 &&
      expectedSize > 100 * 1024 * 1024
    ) {
      return {
        ok: false,
        readiness: {
          exactUrlValidated: false,
          method: "provider-size",
          sizeBytes: link.filesize,
        },
      };
    }
    return {
      ok: true,
      readiness: {
        exactUrlValidated: true,
        method: "provider-size",
        sizeBytes: link.filesize,
      },
    };
  }
  return {
    ok: true,
    readiness: { exactUrlValidated: false, method: "not-checked", sizeBytes: null },
  };
}

function sortDebridsForStream(
  stream: ParsedStream | ScoredStream,
  debrids: DebridStore[],
): DebridStore[] {
  return debrids.slice().sort((a, b) => {
    const aCached = stream.cached[a.slug] ? 1 : 0;
    const bCached = stream.cached[b.slug] ? 1 : 0;
    return bCached - aCached;
  });
}

export async function resolveViaDebrids(
  hash: string,
  fileIdx: number | undefined,
  cached: Record<string, boolean>,
  debrids: DebridStore[],
  signal: AbortSignal,
  userCommitted = false,
  inLibrary: Record<string, boolean> = {},
  hint?: EpisodeHint,
  /** A previous media-open failed; never retry the same prepared signed link. */
  refreshAfterFailure = false,
  fileName?: string,
  selection?: SelectionContext,
): Promise<ResolveResult> {
  if (!hash || debrids.length === 0) return { ok: false, code: "no-debrid-configured", tried: [] };
  const stream = { infoHash: hash, fileIdx, cached } as unknown as ScoredStream;
  const sorted = sortDebridsForStream(stream, debrids);
  if (
    !userCommitted &&
    !sorted.some((d) => cached[d.slug] === true || inLibrary[d.slug] === true)
  ) {
    return { ok: false, code: "uncached-not-committed", tried: [] };
  }
  const magnet = magnetFromHash(hash);
  const tried: Array<{ slug: string; code: string }> = [];
  for (const d of sorted) {
    if (signal.aborted) return { ok: false, code: "aborted", tried };
    if (refreshAfterFailure) invalidatePreparedDebridLink(stream, d, hint);
    const prepared = refreshAfterFailure
      ? null
      : await getPreparedDebridLink(stream, d, hint, signal, selection);
    const r: DebridResult<DirectLink> = prepared
      ? { ok: true, data: prepared }
      : await d.playableUrl(magnet, fileIdx, signal, hint, fileName, selection);
    if (!r.ok) {
      tried.push({ slug: d.slug, code: r.code });
      if (r.code === "aborted") return { ok: false, code: "aborted", tried };
      continue;
    }
    const validation = validateLink(r.data, null);
    if (validation.ok) {
      return { ok: true, data: r.data, via: d.slug, readiness: validation.readiness };
    }
    invalidatePreparedDebridLink(stream, d, hint);
    tried.push({ slug: d.slug, code: "stub-or-error-video" });
  }
  return { ok: false, code: tried[tried.length - 1]?.code ?? "all-debrids-failed", tried };
}

async function tryLocalEngine(
  stream: ParsedStream | ScoredStream,
  signal: AbortSignal,
  hint?: EpisodeHint,
  selection?: SelectionContext,
): Promise<DirectLink | null> {
  if (!stream.infoHash || !localTorrentAllowed() || signal.aborted) return null;
  if (remoteStreamServerStrict()) return null;
  const addIdx =
    typeof stream.fileIdx === "number" && stream.fileIdx >= 0 ? stream.fileIdx : undefined;
  // A hover/focus/consent prewarm may already be adding this exact magnet. Reuse
  // that add instead of starting a second concurrent metadata resolution.
  const prewarmed = prewarmP2pStream(stream);
  const added = prewarmed
    ? await prewarmed
    : await torrentEngineAdd(
        magnetFromHash(stream.infoHash),
        trackersFromSources(stream.sources),
        addIdx,
        "resolve",
      );
  if (!added) return null;
  const releaseAbortCleanup = registerAbortCleanup(added, signal);
  let handedOff = false;
  try {
    if (added.files.length === 0 || signal.aborted) return null;
    const filename = stream.behaviorHints?.filename ?? stream.behaviorHints?.fileName ?? null;
    const chosenIdx = selectEngineFileIdx(
      added.files,
      hint?.season ?? stream.season,
      hint?.episode ?? stream.episode,
      stream.fileIdx,
      selection,
    );
    if (chosenIdx == null) {
      lastEngineFailure =
        selection?.scope === "file" ? "exact-file-unavailable" : "episode-unconfirmed";
      return null;
    }
    if (!(await torrentEngineSelect(added.info_hash, chosenIdx))) return null;
    if (signal.aborted) return null;
    const engineUrl = `${added.stream_base}/${added.info_hash.toLowerCase()}/${chosenIdx}`;
    handedOff = true;
    return {
      url: engineUrl,
      fileIdx: chosenIdx,
      filename: filename ?? undefined,
      notWebReady: stream.behaviorHints?.notWebReady,
      subtitles: streamSubtitles(stream),
    };
  } finally {
    releaseAbortCleanup();
    if (added.already_managed !== true) {
      if (handedOff) beginTorrentPlaybackHandoff(added.info_hash);
      else scheduleAbandonedTorrentRemoval(added.info_hash, 0);
    }
  }
}

async function tryRemoteEngine(
  stream: ParsedStream | ScoredStream,
  signal: AbortSignal,
  base: string,
  hint?: EpisodeHint,
  selection?: SelectionContext,
): Promise<DirectLink | null> {
  if (!stream.infoHash || signal.aborted) return null;
  const trackers = trackersFromSources(stream.sources);
  const season = hint?.season ?? stream.season;
  const episode = hint?.episode ?? stream.episode;
  const created = await createAndListFiles(
    stream.infoHash,
    trackers,
    { season, episode },
    REMOTE_CREATE_TIMEOUT_MS,
    base,
  );
  if (!created || created.files.length === 0 || signal.aborted) return null;
  const chosenIdx = selectEngineFileIdx(created.files, season, episode, stream.fileIdx, selection);
  if (chosenIdx == null) {
    lastEngineFailure =
      selection?.scope === "file" ? "exact-file-unavailable" : "episode-unconfirmed";
    return null;
  }
  const filename = stream.behaviorHints?.filename ?? stream.behaviorHints?.fileName ?? null;
  return {
    url: buildTorrentStreamUrl({
      infoHash: stream.infoHash,
      fileIdx: chosenIdx,
      trackers,
      filename,
      base,
    }),
    fileIdx: chosenIdx,
    filename: filename ?? undefined,
    notWebReady: stream.behaviorHints?.notWebReady,
    subtitles: streamSubtitles(stream),
  };
}

async function tryTorrentEngine(
  stream: ParsedStream | ScoredStream,
  signal: AbortSignal,
  hint?: EpisodeHint,
  selection?: SelectionContext,
): Promise<DirectLink | null> {
  lastEngineFailure = null;
  const remoteBase = remoteStreamServerUrl();
  if (remoteBase) {
    if (await probeStremioServer(false, remoteBase)) {
      const remote = await tryRemoteEngine(stream, signal, remoteBase, hint, selection);
      if (remote) return remote;
      // The file list is the torrent's own, so the local engine would find no episode file either.
      if (
        lastEngineFailure === "episode-unconfirmed" ||
        lastEngineFailure === "exact-file-unavailable"
      )
        return null;
      lastEngineFailure = "no-files";
    } else {
      lastEngineFailure = "unreachable";
    }
  }
  return tryLocalEngine(stream, signal, hint, selection);
}

function registerAbortCleanup(added: AddResult, signal: AbortSignal): () => void {
  if (added.already_managed === true) return () => {};
  const cleanup = () => scheduleAbandonedTorrentRemoval(added.info_hash);
  if (signal.aborted) cleanup();
  else signal.addEventListener("abort", cleanup, { once: true });
  return () => signal.removeEventListener("abort", cleanup);
}

function engineFailureCode(): string {
  if (lastEngineFailure === "unreachable") {
    return remoteStreamServerStrict()
      ? "remote-server-unreachable-strict"
      : "remote-server-unreachable";
  }
  if (lastEngineFailure === "no-files") return "engine-no-peers";
  if (lastEngineFailure === "episode-unconfirmed") return "episode-unconfirmed";
  if (lastEngineFailure === "exact-file-unavailable") return "exact-file-unavailable";
  if (!localTorrentAllowed()) return "direct-torrent-disabled";
  const err = lastEngineAddError();
  if (err && /metadata timed out|no peers/i.test(err)) return "engine-no-peers";
  return "engine-not-ready";
}

function selectEngineFileIdx(
  files: TorrentFile[],
  season?: number | null,
  episode?: number | null,
  addonIdx?: number | null,
  selection?: SelectionContext,
): number | null {
  // An exact-file request addresses one listed file and never falls back.
  if (selection?.scope === "file") {
    const declaredName = selection.file?.name;
    if (declaredName) {
      const idx = providerFileIndex(
        files.map((f) => f.path),
        addonIdx ?? undefined,
        declaredName,
      );
      if (idx == null) return null;
      const file = files[idx];
      return file && isVideoFileName(file.path) ? file.idx : null;
    }
    if (addonIdx != null && addonIdx >= 0) {
      const at = files.findIndex((f) => f.idx === addonIdx);
      if (at < 0) return null;
      return isVideoFileName(files[at].path) ? files[at].idx : null;
    }
    return null;
  }
  const baseHint = { season: season ?? null, episode: episode ?? null };
  const effectiveHint = isSeriesHint(baseHint) ? baseHint : (selection?.expected ?? baseHint);
  const hint = {
    season: effectiveHint.season ?? null,
    episode: effectiveHint.episode ?? null,
  };
  const series =
    isSeriesHint(hint) || selection?.mediaKind === "series" || selection?.scope === "episode";
  if (addonIdx != null && addonIdx >= 0) {
    const at = files.findIndex((f) => f.idx === addonIdx);
    if (at < 0) return addonIdx;
    if (series) {
      const corrected = correctedEpisodeFileIndex(
        files.map((f) => f.path),
        at,
        hint,
        true,
      );
      return corrected < 0 ? null : files[corrected].idx;
    }
    return files[at].idx;
  }
  if (series && !isSeriesHint(hint)) return null;
  const pick = pickEpisodeFile(files, undefined, hint, {
    name: (f) => f.path,
    size: (f) => f.length,
    isVideo: isVideoFileName,
  });
  return pick.ok ? pick.file.idx : null;
}
