import type { ReactNode } from "react";
import { effectiveBinding, formatBindingForDisplay, type HotkeyId } from "@/lib/hotkeys";
import { useSettings } from "@/lib/settings";

function HotkeyTip({ label, ids }: { label: string; ids: HotkeyId[] }) {
  const { settings } = useSettings();
  const combos = ids
    .map((id) => effectiveBinding(id, settings.hotkeys ?? {}))
    .filter(Boolean)
    .map(formatBindingForDisplay);
  if (!combos.length) return <>{label}</>;
  return (
    <span className="inline-flex items-center gap-2">
      <span>{label}</span>
      <span className="inline-flex shrink-0 items-center gap-1.5">
        {combos.map((combo, i) => (
          <span key={combo} className="inline-flex items-center gap-1">
            {i > 0 && <span className="text-[10px] opacity-60">/</span>}
            {combo.split(" + ").map((part) => (
              <kbd
                key={part}
                className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded border border-white/15 bg-white/10 px-1 font-sans text-[11px] font-semibold leading-none text-white/90"
              >
                {part}
              </kbd>
            ))}
          </span>
        ))}
      </span>
    </span>
  );
}

/** A tooltip label followed by the action's current keys, so rebinding a shortcut updates the tip. */
export function withHotkey(label: string, ...ids: HotkeyId[]): ReactNode {
  return <HotkeyTip label={label} ids={ids} />;
}
