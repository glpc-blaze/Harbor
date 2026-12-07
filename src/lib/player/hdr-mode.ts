import type { Settings } from "@/lib/settings";

/** The HDR choices of Settings, Player on Windows. */
export type HdrMode = "default" | "sdr" | "auto" | "hdrWindow" | "hdrEmbedded";

type HdrFlags = Pick<
  Settings,
  "playerHdrToSdr" | "playerHdrOpaqueWindow" | "playerHdrStage" | "playerHdrAuto"
>;

/**
 * What each choice saves. Automatic saves the flags of "True HDR, embedded"
 * plus its own: while the display is in HDR it is that choice, unchanged, and
 * while it is not, `HdrAutoScope` plays it as "Tonemap to SDR".
 */
export const HDR_MODE_FLAGS: Record<HdrMode, HdrFlags> = {
  default: {
    playerHdrToSdr: false,
    playerHdrOpaqueWindow: false,
    playerHdrStage: "off",
    playerHdrAuto: false,
  },
  sdr: {
    playerHdrToSdr: true,
    playerHdrOpaqueWindow: false,
    playerHdrStage: "off",
    playerHdrAuto: false,
  },
  auto: {
    playerHdrToSdr: false,
    playerHdrOpaqueWindow: false,
    playerHdrStage: "auto",
    playerHdrAuto: true,
  },
  hdrWindow: {
    playerHdrToSdr: false,
    playerHdrOpaqueWindow: true,
    playerHdrStage: "off",
    playerHdrAuto: false,
  },
  hdrEmbedded: {
    playerHdrToSdr: false,
    playerHdrOpaqueWindow: false,
    playerHdrStage: "auto",
    playerHdrAuto: false,
  },
};

type SavedHdr = Pick<
  Settings,
  "playerHdrToSdr" | "playerHdrOpaqueWindow" | "playerHdrStage" | "playerHdrAuto"
>;

export function hdrModeOf(s: SavedHdr): HdrMode {
  if (s.playerHdrOpaqueWindow) return "hdrWindow";
  if (s.playerHdrToSdr) return "sdr";
  if (s.playerHdrAuto) return "auto";
  if (s.playerHdrStage && s.playerHdrStage !== "off") return "hdrEmbedded";
  return "default";
}

/** Automatic only exists on Windows, and a manual HDR choice always wins over it. */
export function hdrAutoSelected(s: SavedHdr, windows: boolean): boolean {
  return windows && hdrModeOf(s) === "auto";
}

/**
 * What the player is told while Automatic is chosen: true to tone map, false
 * for true HDR, null to wait for the display's first answer.
 *
 * `displayHdr` is whether the display the video is on has HDR turned on, null
 * while that is not read. `told` is what this player was told last, null for a
 * player that is not up yet: an unread display never changes a running picture.
 * `lineFreeStart` is `startsLineFree` of this player.
 */
export function autoHdrToSdr(
  displayHdr: boolean | null,
  told: boolean | null,
  lineFreeStart: boolean,
): boolean | null {
  if (lineFreeStart) return true;
  if (displayHdr === null) return told;
  return !displayHdr;
}

/**
 * With Line-free video mode, an embedded player that starts tone-mapped
 * presents without the HDR display path (`d3d11-flip=no` in mpv.rs), and mpv
 * cannot change that while it runs. Such a player keeps tone mapping for as
 * long as it is open, which in a series is through every episode played in it
 * (the player and its mpv stay from one episode to the next); the next one that
 * opens reads the display again.
 */
export function startsLineFree(
  s: Pick<Settings, "playerD3d11Flip" | "playerMpvEmbed">,
  startsToSdr: boolean,
): boolean {
  return startsToSdr && s.playerMpvEmbed && s.playerD3d11Flip;
}

/** `s` with tone mapping set to `toSdr`: the very object passed in when it already is. */
export function withHdrToSdr<T extends Pick<Settings, "playerHdrToSdr">>(s: T, toSdr: boolean): T {
  return toSdr === s.playerHdrToSdr ? s : { ...s, playerHdrToSdr: toSdr };
}
