import type { EpisodeHint } from "./episode-file";
import type { ParsedStream, ScoredStream } from "./types";

export type MediaKind = "movie" | "series";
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

export function expectedEpisodeFromHint(hint?: EpisodeHint): ExpectedEpisode | undefined {
  if (typeof hint?.season !== "number" || typeof hint.episode !== "number") return undefined;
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

export function selectionContextFor(
  stream: ParsedStream | ScoredStream,
  episode?: EpisodeHint,
  opts?: {
    userCommitted?: boolean;
    mediaKind?: MediaKind;
    provenance?: SelectionProvenance;
    scope?: SelectionScope;
  },
): SelectionContext {
  const hasEpisode = episode?.season != null || episode?.episode != null;
  return {
    mediaKind: opts?.mediaKind ?? (hasEpisode ? "series" : "movie"),
    scope: opts?.scope ?? (opts?.userCommitted ? "file" : "episode"),
    provenance:
      opts?.provenance ??
      (opts?.userCommitted
        ? "manual"
        : stream.fileIdx != null
          ? "addon-index"
          : hasEpisode
            ? "pack"
            : "fallback"),
    expected: expectedEpisodeFromHint(episode),
    file: fileIdentityFromStream(stream),
  };
}

export function selectionHint(selection: SelectionContext): EpisodeHint {
  return {
    season: selection.expected?.season ?? null,
    episode: selection.expected?.episode ?? null,
  };
}
