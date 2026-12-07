import type { EpisodeHint } from "./episode-file";
import type { DebridSlug, ParsedStream, ScoredStream } from "./types";

export type MediaKind = "movie" | "series";
/**
 * How the request identifies what to play:
 * - `title`: the title's main file; movie rules may still pick the largest.
 * - `file`: one exact file; never substitute another.
 * - `episode`: an episode inside the torrent, matched by its file.
 *
 * Unconstrained movie selection is `title`, not `file`: a source row can be
 * just a hash, and claiming exact-file intent there would fail closed later.
 */
export type SelectionScope = "title" | "file" | "episode";
export type SelectionProvenance = "manual" | "verified" | "addon-index" | "pack" | "fallback";
export type ExpectedEpisode = { season: number; episode: number; episodeEnd?: number | null };
export type FileIdentity = {
  infoHash: string;
  /** The provider that supplied this verified identity, when one did. */
  provider?: DebridSlug;
  providerFileId?: string;
  torrentPath?: string;
  fileIdx?: number;
  sizeBytes?: number;
  name?: string;
};
export type SelectionContext = {
  mediaKind: MediaKind;
  scope: SelectionScope;
  provenance: SelectionProvenance;
  expected?: ExpectedEpisode;
  file?: FileIdentity;
};

/**
 * Title metadata is the authority on kind. Unsupported kinds (live channels,
 * music, sports) return undefined so callers omit the context instead of
 * mislabeling them as movie or series; a series with no episode coordinates
 * yet still stays a series.
 */
export function mediaKindForMetaType(type?: string | null): MediaKind | undefined {
  if (type === "movie") return "movie";
  if (type === "series" || type === "anime") return "series";
  return undefined;
}

export function expectedEpisodeFromHint(hint?: EpisodeHint): ExpectedEpisode | undefined {
  if (typeof hint?.season !== "number" || typeof hint?.episode !== "number") return undefined;
  return { season: hint.season, episode: hint.episode };
}

export function fileIdentityFromStream(
  stream: ParsedStream | ScoredStream,
): FileIdentity | undefined {
  if (!stream.infoHash) return undefined;
  const file: FileIdentity = { infoHash: stream.infoHash };
  if (stream.fileIdx != null) file.fileIdx = stream.fileIdx;
  const name = stream.behaviorHints?.filename ?? stream.behaviorHints?.fileName;
  const size = stream.behaviorHints?.videoSize ?? stream.size;
  if (name != null) file.name = name;
  if (size != null) file.sizeBytes = size;
  return file;
}

/**
 * Builds the selection context for one resolution attempt. Scope and provenance
 * describe the file choice, not the user's permission to resolve: clicking a
 * source row commits to a torrent, not necessarily to one file, so series stay
 * `episode` and movies stay `title` unless the caller explicitly asks for
 * `file`.
 */
export function selectionContextFor(
  stream: ParsedStream | ScoredStream,
  episode: EpisodeHint | undefined,
  opts: {
    mediaKind: MediaKind;
    provenance?: SelectionProvenance;
    scope?: SelectionScope;
  },
): SelectionContext {
  const expected = expectedEpisodeFromHint(episode);
  return {
    mediaKind: opts.mediaKind,
    scope: opts.scope ?? (opts.mediaKind === "movie" ? "title" : "episode"),
    provenance:
      opts.provenance ??
      (stream.fileIdx != null ? "addon-index" : expected != null ? "pack" : "fallback"),
    expected,
    file: fileIdentityFromStream(stream),
  };
}

/**
 * The usual builder for request metadata: returns no context for kinds that are
 * outside the movie/series contract.
 */
export function selectionContextForMetaType(
  type: string | null | undefined,
  stream: ParsedStream | ScoredStream,
  episode?: EpisodeHint,
  opts?: {
    provenance?: SelectionProvenance;
    scope?: SelectionScope;
  },
): SelectionContext | undefined {
  const mediaKind = mediaKindForMetaType(type);
  if (!mediaKind) return undefined;
  return selectionContextFor(stream, episode, { ...opts, mediaKind });
}
