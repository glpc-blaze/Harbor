import type { ReactNode } from "react";
import {
  DIGIT_GROUP_OFF,
  effectiveBinding,
  formatHotkeyBinding,
  type HotkeyId,
} from "@/lib/hotkeys";
import { useSettings } from "@/lib/settings";

function useHotkeyCombos(ids: HotkeyId[]): string[] {
  const { settings } = useSettings();
  return ids.flatMap((id) => {
    const binding = effectiveBinding(id, settings.hotkeys ?? {});
    return binding && binding !== DIGIT_GROUP_OFF ? [formatHotkeyBinding(id, binding)] : [];
  });
}

/** The current keys of one or more actions as chips, one per modifier or key, so "Shift + [" reads as two. */
export function KeyChips({
  ids = [],
  keys = [],
  tone = "menu",
}: {
  ids?: HotkeyId[];
  keys?: string[];
  tone?: "menu" | "tip";
}) {
  const combos = [...useHotkeyCombos(ids), ...keys];
  if (!combos.length) return null;
  const chip =
    tone === "tip"
      ? "border-white/15 bg-white/10 text-white/90"
      : "border-edge-soft bg-canvas/60 text-ink-muted";
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5">
      {combos.map((combo, i) => (
        <span key={combo} className="inline-flex items-center gap-1">
          {i > 0 && <span className="text-[10px] opacity-60">/</span>}
          {combo.split(" + ").map((part) => (
            <kbd
              key={part}
              className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded border px-1 font-sans text-[11px] font-semibold leading-none ${chip}`}
            >
              {part}
            </kbd>
          ))}
        </span>
      ))}
    </span>
  );
}

function HotkeyTip({ label, ids }: { label: string; ids: HotkeyId[] }) {
  if (!useHotkeyCombos(ids).length) return <>{label}</>;
  return (
    <span className="inline-flex items-center gap-2">
      <span>{label}</span>
      <KeyChips ids={ids} tone="tip" />
    </span>
  );
}

/** A tooltip label followed by the action's current keys, so rebinding a shortcut updates the tip. */
export function withHotkey(label: string, ...ids: HotkeyId[]): ReactNode {
  return <HotkeyTip label={label} ids={ids} />;
}
