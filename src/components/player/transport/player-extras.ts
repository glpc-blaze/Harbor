/** Hotkey-only player actions that the optional bar buttons call; absent where the action is unavailable. */
import type { GifState } from "@/views/player/hooks/use-gif-recorder";

export type PlayerExtras = {
  gif?: { state: GifState; toggle: () => void };
  onClip?: () => void;
  screenLock?: () => void;
  onPrevChannel?: () => void;
  onReloadSource?: () => void;
  onRestartServer?: () => void;
};
