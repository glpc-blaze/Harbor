import { Pause, Play } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { AutoScroll } from "@/lib/manga/use-auto-scroll";

export function AutoScrollControl({ state, update, paged, disabled = false, compact = false }: {
  state: AutoScroll; update: (patch: Partial<AutoScroll>) => void; paged: boolean;
  disabled?: boolean; compact?: boolean;
}) {
  const t = useT();
  const label = paged ? t("Time per page") : t("Scrolling speed");
  return <div data-auto-scroll-control className={`flex items-center gap-3 rounded-xl bg-elevated/90 px-3 py-2 ${compact ? "max-w-full" : "w-72"}`}>
    <button type="button" disabled={disabled} aria-label={state.running ? t("Pause auto-scroll") : t("Start auto-scroll")} aria-pressed={state.running}
      onClick={() => update({ running: !state.running })}
      className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent text-canvas disabled:opacity-50">
      {state.running ? <Pause size={18}/> : <Play size={18}/>}
    </button>
    <label className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="flex justify-between gap-3 text-xs font-medium text-ink-muted"><span>{label}</span><span className="tabular-nums">{paged ? state.interval + " s" : state.speed + " px/s"}</span></span>
      <input type="range" aria-label={label} disabled={disabled} min={paged ? 2 : 5} max={paged ? 30 : 150} step={paged ? 1 : 5}
        value={paged ? state.interval : state.speed} onChange={e => update(paged ? { interval: +e.target.value } : { speed: +e.target.value })}
        className="w-full min-w-0 accent-accent"/>
    </label>
  </div>;
}
