import { History, Lock, RotateCw, ServerCog } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import type { HotkeyId } from "@/lib/hotkeys";
import type { PlayerControlId } from "@/lib/player-chrome";
import { withHotkey } from "./hotkey-label";
import type { PlayerExtras } from "./player-extras";
import { Tooltip } from "./tooltip";

export const EXTRA_CONTROL_IDS = [
  "screen-lock",
  "prev-channel",
  "reload-source",
  "restart-server",
] as const satisfies readonly PlayerControlId[];

export type ExtraControlId = (typeof EXTRA_CONTROL_IDS)[number];

export function isExtraControl(id: PlayerControlId): id is ExtraControlId {
  return (EXTRA_CONTROL_IDS as readonly PlayerControlId[]).includes(id);
}

/** The bar's own button look, so an extra control matches the theme it sits in. */
export type ExtraButtonStyle = (p: {
  onClick?: () => void;
  ariaLabel: string;
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) => ReactNode;

export type ExtraControlCtx = {
  extras?: PlayerExtras;
  editing?: boolean;
  Button: ExtraButtonStyle;
  iconSize: number;
};

/** One of the optional hotkey-action buttons; null when the action can't run here. */
export function ExtraControl({ id, ctx }: { id: ExtraControlId; ctx: ExtraControlCtx }) {
  const t = useT();
  const x = ctx.extras;
  const { Button, iconSize: s } = ctx;
  const button = (
    label: string,
    hotkey: HotkeyId,
    icon: ReactNode,
    onClick: (() => void) | undefined,
  ) => (
    <Tooltip label={withHotkey(label, hotkey)}>
      <Button onClick={onClick} ariaLabel={label} disabled={!onClick}>
        {icon}
      </Button>
    </Tooltip>
  );

  switch (id) {
    case "screen-lock":
      if (!x?.screenLock && !ctx.editing) return null;
      return button(
        t("Lock player controls"),
        "playerScreenLock",
        <Lock size={s} strokeWidth={1.9} />,
        x?.screenLock,
      );
    case "prev-channel":
      if (!x?.onPrevChannel && !ctx.editing) return null;
      return button(
        t("Previous channel"),
        "playerPrevChannel",
        <History size={s} strokeWidth={1.9} />,
        x?.onPrevChannel,
      );
    case "reload-source":
      if (!x?.onReloadSource && !ctx.editing) return null;
      return button(
        t("Reload source"),
        "playerReloadSource",
        <RotateCw size={s} strokeWidth={1.9} />,
        x?.onReloadSource,
      );
    case "restart-server":
      if (!x?.onRestartServer && !ctx.editing) return null;
      return button(
        t("Restart streaming server"),
        "playerRestartServer",
        <ServerCog size={s} strokeWidth={1.9} />,
        x?.onRestartServer,
      );
  }
}
