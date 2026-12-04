export type EpisodeHint = { season: number | null; episode: number | null };
import { episodeSpanContains, parseEpisodeSpan, type EpisodeSpan } from "@/lib/episode-span";

const VIDEO_EXT_RE = /\.(mkv|mp4|avi|mov|m4v|webm|ts|flv|wmv|m2ts|mpg|mpeg|ogv|3gp)(\?|#|$)/i;
const SEASON_DIR_RE = /^(?:season|s)[ ._-]*0*(\d{1,3})$/i;
const BARE_EPISODE_RE = /^(?:e|ep|episode)?[ ._-]*0*(\d{1,4})(?=$|[ ._-])/i;

function pathSegments(name: string): string[] {
  return name.split(/[\\/]/).filter(Boolean);
}

function baseName(name: string): string {
  return pathSegments(name).pop() ?? name;
}

// A bare `03.mkv` / `E03.mkv` names an episode only directly inside a `Season 2` / `S02` folder.
export function fileEpisodeSpan(name: string): EpisodeSpan | null {
  const segments = pathSegments(name);
  const base = segments.pop() ?? name;
  const span = parseEpisodeSpan(base);
  if (span) return span;
  const bare = BARE_EPISODE_RE.exec(base.replace(/\.[a-z0-9]{2,4}$/i, ""));
  const seasonDir = SEASON_DIR_RE.exec((segments[segments.length - 1] ?? "").trim());
  if (!bare || !seasonDir) return null;
  const season = Number(seasonDir[1]);
  const episode = Number(bare[1]);
  return season > 0 && episode > 0 ? { season, episode, episodeEnd: episode } : null;
}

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
  for (let i = 0; i < names.length; i++) {
    const name = names[i] ?? "";
    if (!VIDEO_EXT_RE.test(name)) continue;
    const span = fileEpisodeSpan(name);
    if (span ? episodeSpanContains(span, hint.season, hint.episode) : re.test(baseName(name))) {
      return i;
    }
  }
  return -1;
}

export type EpisodeFilePick<T> =
  | { ok: true; file: T }
  | { ok: false; code: "no-video-file" | "episode-unconfirmed" };

export type EpisodeFileFields<T> = {
  name: (file: T) => string;
  size: (file: T) => number;
  isVideo: (name: string) => boolean;
  /** Torrent-relative path when the provider lists one; defaults to `name`. */
  path?: (file: T) => string;
};

export function isSeriesHint(
  hint: EpisodeHint | undefined,
): hint is { season: number; episode: number } {
  return hint != null && hint.season != null && hint.episode != null;
}

function namesOtherEpisode(name: string, season: number, episode: number): boolean {
  const span = fileEpisodeSpan(name);
  return span != null && !episodeSpanContains(span, season, episode);
}

export function pickEpisodeFile<T>(
  files: T[],
  fileIdx: number | undefined,
  hint: EpisodeHint | undefined,
  fields: EpisodeFileFields<T>,
  fileName?: string,
): EpisodeFilePick<T> {
  if (files.length === 0) return { ok: false, code: "no-video-file" };
  const series = isSeriesHint(hint);
  // A movie keeps the addon's index when its name gives no answer; a series is matched by episode instead.
  const idx =
    providerFileIndex(files.map(fields.path ?? fields.name), fileIdx, fileName) ??
    (series ? undefined : fileIdx);
  const indexed = idx != null ? files[idx] : undefined;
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

/**
 * Addons sometimes send one file index for every episode of a season pack.
 * When the file at `chosen` is named as a different episode and another file
 * names the requested one, use that file. Otherwise keep the addon's choice.
 */
export function correctedEpisodeFileIndex(
  names: string[],
  chosen: number,
  hint: EpisodeHint | undefined,
): number {
  if (!hint || hint.season == null || hint.episode == null) return chosen;
  const span = fileEpisodeSpan(names[chosen] ?? "");
  if (!span || episodeSpanContains(span, hint.season, hint.episode)) return chosen;
  const match = matchEpisodeFileIndex(names, hint);
  return match >= 0 ? match : chosen;
}

function torrentPath(name: string): string {
  return name.normalize("NFC").replace(/\\/g, "/").replace(/^\/+/, "");
}

/** True when both name the same torrent file: equal, or one is the other's path tail after a `/`. */
export function sameTorrentFile(a: string, b: string): boolean {
  const x = torrentPath(a);
  const y = torrentPath(b);
  if (!x || !y) return false;
  return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`);
}

// fileIdx counts the torrent's files, not this listing's; undefined when the declared name matches no listed file or several.
export function providerFileIndex(
  names: string[],
  fileIdx: number | undefined,
  fileName: string | undefined,
): number | undefined {
  if (!fileName) return fileIdx;
  let found = -1;
  for (let i = 0; i < names.length; i++) {
    if (!sameTorrentFile(names[i] ?? "", fileName)) continue;
    if (found >= 0) return undefined;
    found = i;
  }
  return found >= 0 ? found : undefined;
}
