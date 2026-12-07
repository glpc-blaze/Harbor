import { sameTorrentFile, type EpisodeHint } from "@/lib/streams/episode-file";
import type { ParsedStream, ScoredStream } from "@/lib/streams/types";
import type { SelectionContext } from "@/lib/streams/selection";
import { magnetFromHash, type DebridStore, type DirectLink } from "./types";

const PREPARED_LINK_TTL_MS = 2 * 60 * 1000;
const MAX_PREPARES_PER_MINUTE = 6;
const MAX_PREPARES_PER_HOUR = 30;
const MAX_CACHE_ENTRIES = 64;
const CONFIRMED_SIZE_TOLERANCE = 0.05;

type PreparedEntry = {
  data: DirectLink;
  expiresAt: number;
};

type PreparationCandidate = {
  stream: ParsedStream | ScoredStream;
  debrid: DebridStore;
};

const prepared = new Map<string, PreparedEntry>();
const inFlight = new Map<string, Promise<DirectLink | null>>();
const activeProviders = new Set<DebridStore["slug"]>();
const prepareStarts: number[] = [];
const clientIds = new WeakMap<DebridStore, number>();
let nextClientId = 0;

function clientId(debrid: DebridStore): number {
  const existing = clientIds.get(debrid);
  if (existing != null) return existing;
  const id = ++nextClientId;
  clientIds.set(debrid, id);
  return id;
}

function normalizedHash(stream: ParsedStream | ScoredStream): string | null {
  const hash = stream.infoHash?.trim().toLowerCase();
  return hash || null;
}

function declaredFileName(stream: ParsedStream | ScoredStream): string | undefined {
  const name = stream.behaviorHints?.filename ?? stream.behaviorHints?.fileName;
  return name != null && name.trim().length > 0 ? name : undefined;
}

function declaredFileSize(stream: ParsedStream | ScoredStream): number | null {
  const videoSize = stream.behaviorHints?.videoSize;
  if (videoSize != null && videoSize > 0) return videoSize;
  // A season pack's `size` is the whole torrent; it is never one file's size.
  if (stream.seasonPack === true) return null;
  const size = stream.size;
  return size != null && size > 0 ? size : null;
}

// Without a declared name or size, no confirmed file can be checked against the row.
function canBindFile(stream: ParsedStream | ScoredStream): boolean {
  return declaredFileName(stream) != null || declaredFileSize(stream) != null;
}

// The link serves only the file the provider confirmed when preparing it: the row's declared name, else its declared size.
function confirmsRequestedFile(stream: ParsedStream | ScoredStream, link: DirectLink): boolean {
  const name = declaredFileName(stream);
  if (name) return link.filename != null && sameTorrentFile(link.filename, name);
  const size = declaredFileSize(stream);
  if (size == null || link.filesize == null || link.filesize <= 0) return false;
  return Math.abs(link.filesize - size) <= size * CONFIRMED_SIZE_TOLERANCE;
}

function preparationKey(
  stream: ParsedStream | ScoredStream,
  debrid: DebridStore,
  hint?: EpisodeHint,
): string | null {
  const hash = normalizedHash(stream);
  if (!hash) return null;
  return [
    debrid.slug,
    clientId(debrid),
    hash,
    stream.fileIdx ?? "",
    declaredFileName(stream) ?? "",
    declaredFileSize(stream) ?? "",
    hint?.season ?? "",
    hint?.episode ?? "",
  ].join("|");
}

/**
 * A prepared link carries the provider's own file identity. For an exact-file
 * request that identity must name the same file: the provider's stable id when
 * the request came from that provider, else the portable torrent path/name.
 */
function identityConfirmsSelection(
  link: DirectLink,
  debrid: DebridStore,
  selection?: SelectionContext,
): boolean {
  if (selection?.scope !== "file") return true;
  const requested = selection.file;
  if (!requested) return true;
  const identity = link.fileIdentity;
  if (!identity) return false;
  if (requested.provider != null && requested.provider === debrid.slug) {
    if (requested.providerFileId != null) {
      return identity.providerFileId === requested.providerFileId;
    }
  }
  const requestedName = requested.torrentPath ?? requested.name;
  const identityName = identity.torrentPath ?? identity.name;
  if (!requestedName || !identityName) return false;
  return sameTorrentFile(identityName, requestedName);
}

function isVerifiedFor(stream: ParsedStream | ScoredStream, debrid: DebridStore): boolean {
  return stream.cacheVerified?.[debrid.slug] === true || stream.inLibrary?.[debrid.slug] === true;
}

function prune(now = Date.now()) {
  for (const [key, entry] of prepared) {
    if (entry.expiresAt <= now) prepared.delete(key);
  }
  const hourAgo = now - 60 * 60 * 1000;
  while (prepareStarts.length > 0 && prepareStarts[0] < hourAgo) prepareStarts.shift();
  while (prepared.size > MAX_CACHE_ENTRIES) {
    const oldest = prepared.keys().next().value as string | undefined;
    if (!oldest) break;
    prepared.delete(oldest);
  }
}

function reservePreparation(now = Date.now()): boolean {
  prune(now);
  const minuteAgo = now - 60 * 1000;
  let startsInMinute = 0;
  for (let i = prepareStarts.length - 1; i >= 0; i--) {
    if (prepareStarts[i] < minuteAgo) break;
    startsInMinute += 1;
  }
  if (startsInMinute >= MAX_PREPARES_PER_MINUTE || prepareStarts.length >= MAX_PREPARES_PER_HOUR) {
    return false;
  }
  prepareStarts.push(now);
  return true;
}

function cachedLink(key: string): DirectLink | null {
  prune();
  const entry = prepared.get(key);
  if (!entry) return null;
  prepared.delete(key);
  prepared.set(key, entry);
  return entry.data;
}

function waitForPending(
  pending: Promise<DirectLink | null>,
  signal: AbortSignal,
): Promise<DirectLink | null> {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: DirectLink | null) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      resolve(value);
    };
    const onAbort = () => finish(null);
    signal.addEventListener("abort", onAbort, { once: true });
    void pending.then(finish, () => finish(null));
  });
}

async function prepareOne(
  stream: ParsedStream | ScoredStream,
  debrid: DebridStore,
  hint: EpisodeHint | undefined,
  signal: AbortSignal,
  selection?: SelectionContext,
): Promise<DirectLink | null> {
  if (signal.aborted || stream.url || !isVerifiedFor(stream, debrid)) return null;
  const key = preparationKey(stream, debrid, hint);
  if (!key) return null;
  const cached = cachedLink(key);
  if (cached) {
    if (confirmsRequestedFile(stream, cached)) return cached;
    // A stale entry for another file must not be served or block a fresh prepare.
    prepared.delete(key);
  }
  const existing = inFlight.get(key);
  if (existing) return waitForPending(existing, signal);
  if (activeProviders.has(debrid.slug) || !reservePreparation()) return null;

  activeProviders.add(debrid.slug);
  const pending = (async () => {
    try {
      const result = await debrid.playableUrl(
        magnetFromHash(stream.infoHash!),
        stream.fileIdx,
        signal,
        hint,
        declaredFileName(stream),
        selection,
      );
      if (!result.ok || signal.aborted) return null;
      prepared.set(key, {
        data: result.data,
        expiresAt: Date.now() + PREPARED_LINK_TTL_MS,
      });
      prune();
      return result.data;
    } catch {
      return null;
    } finally {
      activeProviders.delete(debrid.slug);
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, pending);
  return waitForPending(pending, signal);
}

function selectPreparationCandidates(
  streams: Array<ParsedStream | ScoredStream>,
  debrids: DebridStore[],
  hint?: EpisodeHint,
): PreparationCandidate[] {
  const selected: PreparationCandidate[] = [];
  const seen = new Set<string>();
  for (const stream of streams) {
    if (selected.length >= 2) break;
    if (stream.url || !stream.infoHash || !canBindFile(stream)) continue;
    const debrid = debrids.find((candidate) => isVerifiedFor(stream, candidate));
    if (!debrid) continue;
    const key = preparationKey(stream, debrid, hint);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    selected.push({ stream, debrid });
  }
  return selected;
}

export function cachedDebridPreparationSignature(
  streams: Array<ParsedStream | ScoredStream>,
  debrids: DebridStore[],
  hint?: EpisodeHint,
): string {
  return selectPreparationCandidates(streams, debrids, hint)
    .map(({ stream, debrid }) => preparationKey(stream, debrid, hint))
    .filter((key): key is string => Boolean(key))
    .join("||");
}

export async function prepareCachedDebridStreams(
  streams: Array<ParsedStream | ScoredStream>,
  debrids: DebridStore[],
  hint: EpisodeHint | undefined,
  signal: AbortSignal,
  selection?:
    | SelectionContext
    | ((stream: ParsedStream | ScoredStream) => SelectionContext | undefined),
): Promise<void> {
  const selected = selectPreparationCandidates(streams, debrids, hint);

  const byProvider = new Map<DebridStore["slug"], typeof selected>();
  for (const candidate of selected) {
    const list = byProvider.get(candidate.debrid.slug) ?? [];
    list.push(candidate);
    byProvider.set(candidate.debrid.slug, list);
  }
  await Promise.all(
    [...byProvider.values()].map(async (list) => {
      for (const candidate of list) {
        if (signal.aborted) return;
        await prepareOne(
          candidate.stream,
          candidate.debrid,
          hint,
          signal,
          typeof selection === "function" ? selection(candidate.stream) : selection,
        );
      }
    }),
  );
}

export async function getPreparedDebridLink(
  stream: ParsedStream | ScoredStream,
  debrid: DebridStore,
  hint: EpisodeHint | undefined,
  signal: AbortSignal,
  selection?: SelectionContext,
): Promise<DirectLink | null> {
  const key = preparationKey(stream, debrid, hint);
  if (!key || !canBindFile(stream)) return null;
  const pending = inFlight.get(key);
  const link = cachedLink(key) ?? (pending ? await waitForPending(pending, signal) : null);
  if (!link || !confirmsRequestedFile(stream, link)) return null;
  return identityConfirmsSelection(link, debrid, selection) ? link : null;
}

export function invalidatePreparedDebridLink(
  stream: ParsedStream | ScoredStream,
  debrid: DebridStore,
  hint?: EpisodeHint,
): void {
  const key = preparationKey(stream, debrid, hint);
  if (key) prepared.delete(key);
}
