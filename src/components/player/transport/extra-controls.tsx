import {
  Activity,
  Clapperboard,
  History,
  ImagePlay,
  Lock,
  Repeat,
  RotateCw,
  ServerCog,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { effectiveBinding, formatBindingForDisplay, type HotkeyId } from "@/lib/hotkeys";
import { watchOutsideMouseDown } from "@/lib/player/overlay-dismiss";
import { useSettings } from "@/lib/settings";
import { fmtTime } from "./transport-utils";
import type { PlayerControlId } from "@/lib/player-chrome";
import { withHotkey } from "./hotkey-label";
import type { PlayerExtras } from "./player-extras";
import { Tooltip } from "./tooltip";

export const EXTRA_CONTROL_IDS = [
  "ab-loop",
  "gif-record",
  "clip-record",
  "screen-lock",
  "prev-channel",
  "reload-source",
  "restart-server",
  "stats",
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
  onMenuOpenChange?: (open: boolean) => void;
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
    case "stats": {
      if (!x?.stats && !ctx.editing) return null;
      const label = x?.stats?.on ? t("Hide stats") : t("Show stats");
      return (
        <Tooltip label={withHotkey(label, "playerStats")}>
          <Button
            onClick={x?.stats?.toggle}
            ariaLabel={label}
            active={x?.stats?.on}
            disabled={!x?.stats}
          >
            <Activity size={s} strokeWidth={1.9} />
          </Button>
        </Tooltip>
      );
    }
    case "ab-loop":
      if (!x?.loop && !ctx.editing) return null;
      return <AbLoopButton ctx={ctx} />;
    case "gif-record": {
      if (!x?.gif && !ctx.editing) return null;
      const state = x?.gif?.state ?? "idle";
      const label =
        state === "recording"
          ? t("Stop GIF recording")
          : state === "encoding"
            ? t("Saving GIF…")
            : t("Record GIF");
      return (
        <Tooltip label={withHotkey(label, "playerGifRecord")}>
          <Button
            onClick={state === "encoding" ? undefined : x?.gif?.toggle}
            ariaLabel={label}
            active={state === "recording"}
            disabled={!x?.gif || state === "encoding"}
          >
            <ImagePlay
              size={s}
              strokeWidth={1.9}
              className={state === "recording" ? "text-red-400" : ""}
            />
          </Button>
        </Tooltip>
      );
    }
    case "clip-record":
      if (!x?.onClip && !ctx.editing) return null;
      return button(
        t("Save video clip"),
        "playerClipRecord",
        <Clapperboard size={s} strokeWidth={1.9} />,
        x?.onClip,
      );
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

function AbLoopButton({ ctx }: { ctx: ExtraControlCtx }) {
  const t = useT();
  const { settings } = useSettings();
  const loop = ctx.extras?.loop;
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const onMenuOpenChange = ctx.onMenuOpenChange;
  useEffect(() => {
    onMenuOpenChange?.(open);
  }, [open, onMenuOpenChange]);
  useEffect(() => {
    if (!open) return;
    const stopOutside = watchOutsideMouseDown((e) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    });
    // Capture and stop Escape so closing the menu never also reaches the player's close key.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      stopOutside();
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  const a = loop?.a ?? null;
  const b = loop?.b ?? null;
  const active = a != null && b != null && b > a;
  const status = active
    ? t("Looping {a} – {b}", { a: fmtTime(a), b: fmtTime(b) })
    : a != null
      ? t("Start set at {a}", { a: fmtTime(a) })
      : t("Off");
  const rows: { label: string; hotkey: HotkeyId; run?: () => void; disabled?: boolean }[] = [
    { label: t("Set loop start (A)"), hotkey: "playerLoopStart", run: loop?.setA },
    { label: t("Set loop end (B)"), hotkey: "playerLoopEnd", run: loop?.setB, disabled: a == null },
    {
      label: t("Clear A-B loop"),
      hotkey: "playerLoopClear",
      run: loop?.clear,
      disabled: a == null && b == null,
    },
  ];
  const { Button, iconSize } = ctx;
  return (
    <div ref={wrap} className="relative">
      <Tooltip
        label={
          <span className="inline-flex flex-col gap-0.5">
            <span>{t("A-B loop")}</span>
            <span className="tabular-nums text-white/60">{status}</span>
          </span>
        }
      >
        <Button
          onClick={loop ? () => setOpen((o) => !o) : undefined}
          ariaLabel={t("A-B loop")}
          active={active || open}
          disabled={!loop}
        >
          <Repeat size={iconSize} strokeWidth={1.9} className={active ? "text-accent" : ""} />
        </Button>
      </Tooltip>
      {open && (
        <div
          role="menu"
          className="absolute bottom-[calc(100%+12px)] left-1/2 z-30 w-60 -translate-x-1/2 rounded-md bg-elevated p-1.5 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.6)] animate-menu-pop"
        >
          <div className="px-2.5 pb-1.5 pt-1">
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-ink-subtle">
              {t("A-B loop")}
            </div>
            <div className="mt-0.5 text-[12px] tabular-nums text-ink-muted">{status}</div>
          </div>
          {rows.map((r) => {
            const key = effectiveBinding(r.hotkey, settings.hotkeys ?? {});
            return (
              <button
                key={r.hotkey}
                type="button"
                role="menuitem"
                disabled={r.disabled || !r.run}
                onClick={() => {
                  r.run?.();
                  if (r.hotkey !== "playerLoopStart") setOpen(false);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-[13px] text-ink transition-colors hover:bg-canvas/60 disabled:cursor-not-allowed disabled:text-ink-subtle disabled:hover:bg-transparent"
              >
                <span className="min-w-0 flex-1 truncate">{r.label}</span>
                {key && (
                  <kbd className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded border border-edge-soft bg-canvas/60 px-1 font-sans text-[11px] font-semibold leading-none text-ink-muted">
                    {formatBindingForDisplay(key)}
                  </kbd>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
