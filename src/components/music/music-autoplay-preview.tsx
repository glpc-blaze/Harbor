import { useEffect } from "react";
import { Sparkles, LoaderCircle } from "lucide-react";
import { Poster } from "@/components/poster";
import { useT } from "@/lib/i18n";
import {
  usePlaylistAutoplayPreview,
  usePlaylistAutoplay,
  playlistAutoplayPreviewEligible,
} from "@/lib/music/playlist-autoplay";
import { useMusicPlaybackOrigin } from "@/lib/music/playback-origin";
import { useMusicTransport } from "@/lib/music/transport";
import { ensurePlaylistAutoplayPreview } from "@/lib/music/player";
import { queueTrackKey } from "@/lib/music/queue-order";

export function MusicAutoplayPreview() {
  const t = useT(),
    preview = usePlaylistAutoplayPreview(),
    enabled = usePlaylistAutoplay(),
    origin = useMusicPlaybackOrigin(),
    { repeat } = useMusicTransport();
  useEffect(() => {
    if (playlistAutoplayPreviewEligible(origin, repeat, enabled)) ensurePlaylistAutoplayPreview();
  }, [origin, repeat, enabled]);
  if (!playlistAutoplayPreviewEligible(origin, repeat, enabled) || preview.status === "idle")
    return null;
  return (
    <section className="music-autoplay-preview" aria-label={t("music.autoplay.recommended")}>
      <h3>
        <Sparkles size={15} />
        {t("music.autoplay.recommended")}
      </h3>
      <p>{t("music.autoplay.recommendedHint")}</p>
      {preview.status === "loading" ? (
        <p role="status" className="music-autoplay-loading">
          <LoaderCircle size={15} className="animate-spin" />
          {t("music.autoplay.preparing")}
        </p>
      ) : preview.status === "unavailable" ? (
        <p role="status">{t("music.autoplay.unavailable")}</p>
      ) : (
        <ol>
          {preview.tracks.map((track) => (
            <li key={queueTrackKey(track)}>
              <div className="music-autoplay-art">
                <Poster
                  src={track.artwork}
                  seed={track.id}
                  ratio="square"
                  className="w-full"
                  lazy
                />
              </div>
              <span className="min-w-0 flex-1">
                <strong className="block truncate">{track.title}</strong>
                <span className="block truncate text-ink-muted">{track.artist}</span>
              </span>
              <span className="text-ink-muted shrink-0">{track.durationLabel}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
