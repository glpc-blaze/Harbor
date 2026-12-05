import {
  Activity,
  Captions,
  CaptionsOff,
  ChevronFirst,
  ChevronLast,
  ListOrdered,
  Clapperboard,
  History,
  ImagePlay,
  LayoutTemplate,
  Lock,
  Minus,
  Plus,
  Repeat,
  RotateCw,
  ServerCog,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import {
  DIGIT_GROUP_OFF,
  effectiveBinding,
  formatHotkeyBinding,
  type HotkeyId,
} from "@/lib/hotkeys";
import { CLIP_LENGTH_PRESETS, nudgeStep, sanitizeClipLength } from "@/lib/seek-step";
import { DEFAULT } from "@/lib/settings/defaults";
import { jumpTargets, setJumpMarksPinned } from "@/lib/player/jump-marks";
import { subscribeThumbnails, thumbCacheGet } from "@/lib/trickplay";
import { watchOutsideMouseDown } from "@/lib/player/overlay-dismiss";
import { useSettings } from "@/lib/settings";
import { fmtTime } from "./transport-utils";
import type { PlayerControlId } from "@/lib/player-chrome";
import { KeyChips, withHotkey } from "./hotkey-label";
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
  "jump-start",
  "jump-end",
  "jump-digits",
  "edit-layout",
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
    align?: "center" | "start" | "end",
  ) => (
    <Tooltip label={withHotkey(label, hotkey)} align={align}>
      <Button onClick={onClick} ariaLabel={label} disabled={!onClick}>
        {icon}
      </Button>
    </Tooltip>
  );

  switch (id) {
    case "jump-start":
      if (!x?.jump && !ctx.editing) return null;
      return button(
        t("Jump to start"),
        "playerStart",
        <ChevronFirst size={s} strokeWidth={1.9} />,
        x?.jump ? () => x.jump?.to(0) : undefined,
        "start",
      );
    case "jump-end":
      if (!x?.jump && !ctx.editing) return null;
      return button(
        t("Jump to end"),
        "playerEnd",
        <ChevronLast size={s} strokeWidth={1.9} />,
        x?.jump ? () => x.jump?.to(Math.max(0, (x.jump?.durationSec ?? 0) - 0.5)) : undefined,
        "end",
      );
    case "jump-digits":
      if (!x?.jump && !ctx.editing) return null;
      return <JumpDigits ctx={ctx} />;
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
      return <ClipButton ctx={ctx} />;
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
    case "edit-layout":
      if (!x?.onEditLayout && !ctx.editing) return null;
      return button(
        t("Edit player layout"),
        "playerEditLayout",
        <LayoutTemplate size={s} strokeWidth={1.9} />,
        x?.onEditLayout,
      );
  }
}

function AbLoopButton({ ctx }: { ctx: ExtraControlCtx }) {
  const t = useT();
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
        hidden={open}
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
          {rows.map((r) => (
            <button
              key={r.hotkey}
              type="button"
              role="menuitem"
              disabled={r.disabled || !r.run}
              onClick={() => {
                r.run?.();
                if (r.hotkey !== "playerLoopStart") setOpen(false);
              }}
              className={MENU_ROW}
            >
              <span className="min-w-0 flex-1 truncate">{r.label}</span>
              <KeyChips ids={[r.hotkey]} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const MENU_ROW =
  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-[13px] text-ink transition-colors hover:bg-canvas/60 disabled:cursor-not-allowed disabled:text-ink-subtle disabled:hover:bg-transparent";
const STEP_BTN =
  "flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-canvas/60 text-ink-muted transition-colors hover:bg-canvas hover:text-ink";

// Click opens the save chooser; right-click or hold opens a menu that also changes the clip length.
function ClipButton({ ctx }: { ctx: ExtraControlCtx }) {
  const t = useT();
  const { settings, update } = useSettings();
  const x = ctx.extras;
  const seconds = sanitizeClipLength(settings.clipLengthSec, DEFAULT.clipLengthSec);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const holdRef = useRef<number | null>(null);
  const heldRef = useRef(false);
  const onMenuOpenChange = ctx.onMenuOpenChange;
  useEffect(() => {
    onMenuOpenChange?.(open);
  }, [open, onMenuOpenChange]);
  useEffect(() => {
    if (!open) return;
    const stopOutside = watchOutsideMouseDown((e) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    });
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
  useEffect(
    () => () => {
      if (holdRef.current != null) window.clearTimeout(holdRef.current);
    },
    [],
  );
  const cancelHold = () => {
    if (holdRef.current != null) window.clearTimeout(holdRef.current);
    holdRef.current = null;
  };
  const setLength = (dir: 1 | -1) =>
    update({
      clipLengthSec: sanitizeClipLength(nudgeStep(seconds, dir, CLIP_LENGTH_PRESETS), seconds),
    });
  const save = (withSubs: boolean) => {
    setOpen(false);
    x?.onClipSave?.(withSubs);
  };
  const label = t("Save the last {n} seconds", { n: seconds });
  const { Button, iconSize } = ctx;
  return (
    <div
      ref={wrap}
      className="relative"
      onPointerDownCapture={(e) => {
        if (e.button !== 0 || open || !x?.onClip) return;
        heldRef.current = false;
        cancelHold();
        holdRef.current = window.setTimeout(() => {
          holdRef.current = null;
          heldRef.current = true;
          setOpen(true);
        }, 380);
      }}
      onPointerUpCapture={cancelHold}
      onPointerLeave={cancelHold}
      onClickCapture={(e) => {
        if (!heldRef.current) return;
        heldRef.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      onContextMenu={(e) => {
        if (!x?.onClip) return;
        e.preventDefault();
        setOpen(true);
      }}
    >
      <Tooltip
        label={
          <span className="inline-flex flex-col items-center gap-1">
            {withHotkey(label, "playerClipRecord")}
            <span className="text-white/60">{t("Right-click or hold for more options")}</span>
          </span>
        }
        hidden={open}
      >
        <Button onClick={x?.onClip} ariaLabel={label} active={open} disabled={!x?.onClip}>
          <Clapperboard size={iconSize} strokeWidth={1.9} />
        </Button>
      </Tooltip>
      {open && (
        <div
          role="menu"
          className="absolute bottom-[calc(100%+12px)] left-1/2 z-30 w-60 -translate-x-1/2 rounded-md bg-elevated p-1.5 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.6)] animate-menu-pop"
        >
          <div className="px-2.5 pb-1 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.2em] text-ink-subtle">
            {t("Save video clip")}
          </div>
          <div className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] text-ink">
            <span className="min-w-0 flex-1 truncate">{t("Clip length")}</span>
            <button
              type="button"
              aria-label={t("Shorter")}
              onClick={() => setLength(-1)}
              className={STEP_BTN}
            >
              <Minus size={14} strokeWidth={2.4} />
            </button>
            <span className="w-10 text-center tabular-nums">{t("{n}s", { n: seconds })}</span>
            <button
              type="button"
              aria-label={t("Longer")}
              onClick={() => setLength(1)}
              className={STEP_BTN}
            >
              <Plus size={14} strokeWidth={2.4} />
            </button>
          </div>
          <button
            type="button"
            role="menuitem"
            disabled={!x?.onClipSave}
            onClick={() => save(true)}
            className={MENU_ROW}
          >
            <Captions size={15} strokeWidth={2.1} className="text-ink-muted" />
            <span className="min-w-0 flex-1 truncate">{t("With subtitles")}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!x?.onClipSave}
            onClick={() => save(false)}
            className={MENU_ROW}
          >
            <CaptionsOff size={15} strokeWidth={2.1} className="text-ink-muted" />
            <span className="min-w-0 flex-1 truncate">{t("Without subtitles")}</span>
          </button>
        </div>
      )}
    </div>
  );
}

function JumpFrame({ time }: { time: number }) {
  const bucket = Math.round(time / 2);
  const [src, setSrc] = useState<string | null>(() => thumbCacheGet(bucket) ?? null);
  useEffect(() => {
    setSrc(thumbCacheGet(bucket) ?? null);
    return subscribeThumbnails(() => setSrc(thumbCacheGet(bucket) ?? null));
  }, [bucket]);
  if (!src)
    return (
      <span
        aria-hidden
        className="absolute inset-0 bg-gradient-to-br from-white/8 to-transparent"
      />
    );
  return (
    <img
      src={src}
      alt=""
      draggable={false}
      className="absolute inset-0 h-full w-full object-cover transition-opacity duration-150 group-hover:opacity-90"
    />
  );
}

// Hovering marks the ten targets on the seek bar; clicking opens a grid of their frames, keys and times.
function JumpDigits({ ctx }: { ctx: ExtraControlCtx }) {
  const t = useT();
  const { settings } = useSettings();
  const jump = ctx.extras?.jump;
  const dur = jump?.durationSec ?? 0;
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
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
  const showMarks = hovered && !open && !!jump && dur > 0;
  useEffect(() => {
    setJumpMarksPinned(showMarks);
    return () => setJumpMarksPinned(false);
  }, [showMarks]);
  const binding = effectiveBinding("playerJumpDigits", settings.hotkeys ?? {});
  const range =
    binding && binding !== DIGIT_GROUP_OFF ? formatHotkeyBinding("playerJumpDigits", binding) : "";
  const keyFor = (d: number) => (range ? range.replace("0-9", String(d)) : String(d));
  const { Button, iconSize } = ctx;
  return (
    <div
      ref={wrap}
      className="relative"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <Tooltip
        label={
          <span className="inline-flex items-center gap-2">
            <span>{t("Jump through video 0-9")}</span>
            {range && <KeyChips keys={[keyFor(0), keyFor(9)]} tone="tip" />}
          </span>
        }
        hidden={open}
      >
        <Button
          onClick={jump && dur > 0 ? () => setOpen((o) => !o) : undefined}
          ariaLabel={t("Jump through video 0-9")}
          active={open}
          disabled={!jump || dur <= 0}
        >
          <ListOrdered size={iconSize} strokeWidth={1.9} />
        </Button>
      </Tooltip>
      {open && jump && (
        <div
          role="menu"
          className="absolute bottom-[calc(100%+6px)] left-1/2 z-30 flex max-h-[min(80vh,calc(100vh-48px))] w-[min(14rem,33vw)] -translate-x-1/2 flex-col overflow-hidden rounded-md bg-elevated p-2.5 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.6)] animate-menu-pop"
        >
          <div className="shrink-0 px-1 pb-2 text-[10.5px] font-semibold uppercase tracking-[0.2em] text-ink-subtle">
            {t("Jump through video 0-9")}
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-1">
            {jumpTargets(Math.floor(dur)).map((at, d) => (
              <button
                key={d}
                type="button"
                role="menuitem"
                onClick={() => {
                  jump.to(at);
                  setOpen(false);
                }}
                aria-label={t("Jump to {time}", { time: fmtTime(at) })}
                className="group relative aspect-video shrink-0 overflow-hidden rounded-md bg-canvas/70 ring-2 ring-transparent transition hover:ring-white/40"
              >
                <JumpFrame time={at} />
                <kbd className="absolute start-1 top-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded border border-white/15 bg-black/70 px-1 font-sans text-[11px] font-semibold text-white">
                  {keyFor(d)}
                </kbd>
                <span className="absolute bottom-1 end-1 rounded bg-black/75 px-1 font-mono text-[10.5px] tabular-nums text-white">
                  {fmtTime(at)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
