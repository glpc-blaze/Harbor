import { meta as fetchCinemetaMeta, narrowMediaType, type Meta } from "@/lib/cinemeta";
import { readActiveStremioAuthKey } from "@/lib/auth";
import { cloudWriteId } from "@/lib/stremio";
import { setEpisodesWatchedStremio } from "@/lib/stremio-watched-sync";
import { manualEpisodeKeys } from "@/lib/manual-watched";

const ANIME_ID = /^(kitsu|mal|anilist|anidb):/;

import { isNuvioProviderActive } from "@/lib/active-profile-id";

/** Resolves true when there is nothing to push or the push landed; false means retry later. */
export async function syncSeriesWatchedToStremio(
  meta: Meta,
  imdbId?: string | null,
): Promise<boolean> {
  if (isNuvioProviderActive()) return true;
  const id = meta.id;
  if (ANIME_ID.test(id) || meta.type === "anime") return true;
  const authKey = readActiveStremioAuthKey();
  if (!authKey) return true;
  const imdb = imdbId?.startsWith("tt") ? imdbId : id.startsWith("tt") ? id : null;
  const cid = cloudWriteId(id, imdb, !!imdb);
  if (!cid) return true;

  let videos = meta.videos;
  const aligned = imdb ? (videos?.[0]?.id?.startsWith(imdb) ?? false) : (videos?.length ?? 0) > 0;
  if (!videos?.length || (imdb && !aligned)) {
    const full = await fetchCinemetaMeta(narrowMediaType(meta.type), imdb ?? id).catch(() => null);
    if (full?.videos?.length) videos = full.videos;
  }
  if (!videos || videos.length === 0) return false;

  const { watched, unwatched } = manualEpisodeKeys(id);
  if (watched.size === 0 && unwatched.size === 0) return true;
  const result = await setEpisodesWatchedStremio(authKey, meta, cid, videos, watched, unwatched);
  return result !== false;
}
