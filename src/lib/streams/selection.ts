import type { EpisodeHint } from "./episode-file";
import type { ParsedStream, ScoredStream } from "./types";

export type MediaKind = "movie" | "series";
/**
 * `file` means the request names one exact file (never substitute another);
 * `episode` means the request names an episode and the resolver must find its
 * file inside the torrent. Movies default to `file`; series to `episode`.
 */
export type SelectionScope = "file" | "episode";
export type SelectionProvenance = "manual" | "verified" | "addon-index" | "pack" | "fallback";
export type ExpectedEpisode = { season: number; episode: number; episodeEnd?: number | null };
export type FileIdentity = {
  infoHash: string;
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
 * Request metadata is the authority on kind: a series with no episode
 * coordinates yet must not be treated as a movie. Callers that know the title
 * type pass this; anything else (music, live channels) must opt out explicitly.
 */
export function mediaKindForMetaType(type?: string | null): MediaKind {
  return type === "movie" ? "movie" : "series";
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
 * Builds the selection context for one resolution attempt. The scope and
 * provenance describe the file choice, not the user's permission to resolve:
 * clicking a source row commits to a torrent, not necessarily to one file, so
 * series stay `episode` unless the caller explicitly asks for `file`.
 */
export function selectionContextFor(
  stream: ParsedStream | ScoredStream,
  episode?: EpisodeHint,
  opts?: {
    mediaKind?: MediaKind;
    provenance?: SelectionProvenance;
    scope?: SelectionScope;
  },
): SelectionContext {
  const expected = expectedEpisodeFromHint(episode);
  const hasEpisode = expected != null || stream.season != null || stream.episode != null;
  const mediaKind = opts?.mediaKind ?? (hasEpisode ? "series" : "movie");
  const scope = opts?.scope ?? (mediaKind === "movie" ? "file" : "episode");
  return {
    mediaKind,
    scope,
    provenance:
      opts?.provenance ??
      (stream.fileIdx != null ? "addon-index" : expected != null ? "pack" : "fallback"),
    expected,
    file: fileIdentityFromStream(stream),
  };
}
