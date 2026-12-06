import { Sun, SunDim } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { useReaderWakeLock } from "./hooks/use-reader-wake-lock";

export function ReaderWakeButton({ wake }: { wake: ReturnType<typeof useReaderWakeLock> }) {
  const t = useT();
  const label = t("Keep screen awake");
  const active = wake.status === "active" || wake.status === "fallback";
  return (
    <button
      type="button"
      aria-label={label}
      title={wake.status === "unavailable" ? t("Screen wake lock unavailable") : label}
      aria-pressed={wake.enabled}
      data-reader-wake-status={wake.status}
      onClick={wake.toggle}
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-full bg-elevated/70 ring-1 ring-edge-soft/50 transition-transform active:scale-90 ${active ? "text-accent" : "text-ink-muted"}`}
    >
      {active ? <Sun size={20} strokeWidth={2.2} /> : <SunDim size={20} strokeWidth={2.2} />}
      {wake.enabled && wake.status === "unavailable" && (
        <span className="sr-only">{t("Screen wake lock unavailable")}</span>
      )}
    </button>
  );
}
