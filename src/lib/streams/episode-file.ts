export type EpisodeHint = { season: number | null; episode: number | null };
import { episodeSpanContains, parseEpisodeSpan } from "@/lib/episode-span";

const VIDEO_EXT_RE = /\.(mkv|mp4|avi|mov|m4v|webm|ts|flv|wmv|m2ts|mpg|mpeg|ogv|3gp)(\?|#|$)/i;

export function episodeFileRegex(season: number, episode: number): RegExp {
  const s = String(season).padStart(2, "0");
  const e = String(episode).padStart(2, "0");
  return new RegExp(
    `s0*${season}[^0-9]?e0*${episode}(?![0-9])|(?<![A-Za-z0-9])${s}${e}(?![0-9])|\\b${season}x0*${episode}(?![0-9])`,
    "i",
  );
}

export function episodeVariantMatch(text: string, season: number | null, episode: number): boolean {
  const span = parseEpisodeSpan(text);
  if (span && season != null) return episodeSpanContains(span, season, episode);
  if (season != null && episodeFileRegex(season, episode).test(text)) return true;
  if (
    season != null &&
    new RegExp(`season\\s*0*${season}\\s*(?:episode|ep|e)\\s*0*${episode}(?![0-9])`, "i").test(text)
  ) {
    return true;
  }
  const hasSeasonToken =
    season == null ||
    new RegExp(`(?:^|[^a-z0-9])(?:s0*${season}|season\\s*0*${season})(?![0-9])`, "i").test(text);
  return hasSeasonToken && new RegExp(`(?:^|[^a-z0-9])e0*${episode}(?![0-9])`, "i").test(text);
}

export function matchEpisodeFileIndex(names: string[], hint: EpisodeHint | undefined): number {
  if (!hint || hint.season == null || hint.episode == null) return -1;
  const re = episodeFileRegex(hint.season, hint.episode);
  let anyMatch = -1;
  for (let i = 0; i < names.length; i++) {
    const name = names[i] ?? "";
    const span = parseEpisodeSpan(name);
    if (!(span ? episodeSpanContains(span, hint.season, hint.episode) : re.test(name))) continue;
    if (VIDEO_EXT_RE.test(name)) return i;
    if (anyMatch < 0) anyMatch = i;
  }
  return anyMatch;
}

export type EpisodeFilePick<T> =
  | { ok: true; file: T }
  | { ok: false; code: "no-video-file" | "episode-unconfirmed" };

export type EpisodeFileFields<T> = {
  name: (file: T) => string;
  size: (file: T) => number;
  isVideo: (name: string) => boolean;
};

export function isSeriesHint(
  hint: EpisodeHint | undefined,
): hint is { season: number; episode: number } {
  return hint != null && hint.season != null && hint.episode != null;
}

function namesOtherEpisode(name: string, season: number, episode: number): boolean {
  const span = parseEpisodeSpan(name);
  return span != null && !episodeSpanContains(span, season, episode);
}

export function pickEpisodeFile<T>(
  files: T[],
  fileIdx: number | undefined,
  hint: EpisodeHint | undefined,
  fields: EpisodeFileFields<T>,
): EpisodeFilePick<T> {
  if (files.length === 0) return { ok: false, code: "no-video-file" };
  const series = isSeriesHint(hint);
  const indexed = fileIdx != null ? files[fileIdx] : undefined;
  if (indexed) {
    const name = fields.name(indexed);
    if (!series || (fields.isVideo(name) && matchEpisodeFileIndex([name], hint) === 0)) {
      return { ok: true, file: indexed };
    }
  }
  const videos = files.filter((f) => fields.isVideo(fields.name(f)));
  const pool = videos.length > 0 ? videos : files;
  const mi = matchEpisodeFileIndex(pool.map(fields.name), hint);
  if (mi >= 0) return { ok: true, file: pool[mi] };
  if (!isSeriesHint(hint)) {
    return { ok: true, file: pool.slice().sort((a, b) => fields.size(b) - fields.size(a))[0] };
  }
  // Absolute-numbered and single-episode releases name no season, so a lone or indexed video naming no other episode still counts.
  const plausible = (f: T) => {
    const name = fields.name(f);
    return fields.isVideo(name) && !namesOtherEpisode(name, hint.season, hint.episode);
  };
  if (indexed && plausible(indexed)) return { ok: true, file: indexed };
  if (videos.length === 1 && plausible(videos[0])) return { ok: true, file: videos[0] };
  return { ok: false, code: "episode-unconfirmed" };
}
