/** Hotkey-only player actions that the optional bar buttons call; absent where the action is unavailable. */
export type PlayerExtras = {
  onReloadSource?: () => void;
  onRestartServer?: () => void;
};
