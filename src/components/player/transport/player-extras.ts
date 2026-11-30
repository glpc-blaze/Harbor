/** Hotkey-only player actions that the optional bar buttons call; absent where the action is unavailable. */
export type PlayerExtras = {
  screenLock?: () => void;
  onPrevChannel?: () => void;
  onReloadSource?: () => void;
  onRestartServer?: () => void;
};
