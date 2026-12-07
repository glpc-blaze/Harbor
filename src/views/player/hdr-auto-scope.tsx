import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isWindowsDesktop } from "@/lib/platform";
import { displayHdr } from "@/lib/player/display-hdr";
import { autoHdrToSdr, hdrAutoSelected, startsLineFree, withHdrToSdr } from "@/lib/player/hdr-mode";
import { SettingsScope, useSettings } from "@/lib/settings";

/**
 * The HDR choice "Automatic, match the display", decided in one place. With it
 * selected, everything under the player reads `playerHdrToSdr` as what the
 * display asks for right now, so the player runs as "Tonemap to SDR" or as
 * "True HDR, embedded" and moves between them the way the player's HDR to SDR
 * button does. Without it, the saved settings pass through as they are.
 */
export function HdrAutoScope({
  children,
  windows = isWindowsDesktop(),
  watch = displayHdr,
}: {
  children: ReactNode;
  windows?: boolean;
  watch?: Pick<typeof displayHdr, "get" | "subscribe" | "setTarget">;
}) {
  const { settings } = useSettings();
  const auto = hdrAutoSelected(settings, windows);
  const embed = settings.playerMpvEmbed;
  const monitor =
    settings.playerSeparateDisplay.mode === "explicit"
      ? settings.playerSeparateDisplay.monitor
      : null;
  const [live, setLive] = useState<boolean | null>(null);
  useEffect(() => {
    if (!auto) {
      setLive(null);
      return;
    }
    watch.setTarget({ embed, monitor });
    const sync = () => setLive(watch.get());
    const off = watch.subscribe(sync);
    sync();
    return off;
  }, [auto, embed, monitor, watch]);
  // What the player below was told last, and how it started.
  const told = useRef<boolean | null>(null);
  const lineFreeStart = useRef(false);
  const toSdr = auto
    ? autoHdrToSdr(live, told.current, lineFreeStart.current)
    : settings.playerHdrToSdr;
  const effective = useMemo(
    () => (toSdr === null ? settings : withHdrToSdr(settings, toSdr)),
    [settings, toSdr],
  );
  // mpv takes part of the choice when it starts, so a new player waits the
  // moment the first read takes instead of starting on a guess.
  if (toSdr === null) return null;
  if (told.current === null) lineFreeStart.current = startsLineFree(settings, toSdr);
  told.current = toSdr;
  return <SettingsScope settings={effective}>{children}</SettingsScope>;
}
