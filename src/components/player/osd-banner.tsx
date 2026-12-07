import { useEffect, useState, memo } from "react";
import { ThreeLiquidGlassSurface } from "@/components/ThreeLiquidGlassSurface";
import { JAKARTA } from "./volume-indicator";

function isRawCommand(s: string): boolean {
  // Only filter out unparsed command templates
  return /^\s*(cycle-values|show-text|set|add|cycle)\s+["']/i.test(s);
}

function isStatsPage(s: string): boolean {
  if (!s || s.length < 30) return false;
  return /Selected Tracks Info|Tracks Info|Extended Frame Timings|Frame Timings|Cache Info|Cache Statistics|Packet-Queue|Active Key Bindings|Internal stuff|Demuxer ID|Program ID|Hardware Decode/i.test(
    s,
  );
}

export const OsdBanner = memo(function OsdBanner({
  text,
  seq,
}: {
  text?: string | null;
  seq?: number;
}) {
  const [visibleText, setVisibleText] = useState<string | null>(null);
  const [eventSeq, setEventSeq] = useState(0);

  useEffect(() => {
    const handleStatsOpen = () => setVisibleText(null);
    window.addEventListener("harbor:toggle-stats-page", handleStatsOpen);
    return () => window.removeEventListener("harbor:toggle-stats-page", handleStatsOpen);
  }, []);

  useEffect(() => {
    const handleOsd = (e: Event) => {
      const customEvent = e as CustomEvent<string>;
      if (customEvent.detail) {
        const clean = customEvent.detail.replace(/\{[^}]+\}/g, "").trim();
        if (clean && !isRawCommand(clean)) {
          setVisibleText(clean);
          setEventSeq((n) => n + 1);
        }
      }
    };
    window.addEventListener("harbor:osd", handleOsd);
    return () => window.removeEventListener("harbor:osd", handleOsd);
  }, []);

  useEffect(() => {
    if (!text) {
      setVisibleText(null);
      return;
    }
    // Strip ASS formatting tags if present, e.g. {\an7}, {\b1}, etc.
    const clean = text.replace(/\{[^}]+\}/g, "").trim();
    if (!clean || isRawCommand(clean)) {
      setVisibleText(null);
      return;
    }

    setVisibleText(clean);
  }, [text, seq]);

  useEffect(() => {
    if (!visibleText) return;

    // Dynamically adjust auto-fade duration based on output size/lines
    const normalized = visibleText.replace(/\\n/g, "\n").replace(/\\N/g, "\n");
    const lineCount = normalized.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
    const duration = Math.min(8000, Math.max(2600, lineCount * 700));

    const timer = window.setTimeout(() => {
      setVisibleText(null);
    }, duration);

    return () => {
      window.clearTimeout(timer);
    };
  }, [visibleText, seq, eventSeq]);

  if (!visibleText || isStatsPage(visibleText)) return null;

  const normalized = visibleText.replace(/\\n/g, "\n").replace(/\\N/g, "\n").replace(/\\t/g, "  ");
  const rawLines = normalized.split(/\r?\n/);
  const isMultiLine = rawLines.length > 1 || normalized.length > 65;

  if (isMultiLine) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none absolute start-6 top-6 z-30 max-w-[min(36rem,calc(100%-3rem))] select-none animate-fade-in"
      >
        <ThreeLiquidGlassSurface
          radius="16px"
          shaderRadius={0.22}
          intensity={0.1}
          causticsStrength={0.8}
          refractionStrength={1.42}
          lensStrength={1.05}
          motionSpeed={0.5}
          interactive={false}
          alwaysActive
          backdropBlur
          defaultStyle={{ backgroundColor: "rgba(8,12,18,0.45)" }}
          style={{
            overflow: "hidden",
            boxShadow:
              "inset 0 1px 0 rgba(255,255,255,0.18), inset 0 -1px 0 rgba(80,150,225,0.07), 0 22px 58px -22px rgba(0,0,0,0.90)",
          }}
          className="harbor-together-surface rounded-xl border border-white/[0.15]"
          contentClassName="flex max-h-[65vh] flex-col gap-1 overflow-y-auto px-4 py-3 font-mono text-[12px] leading-relaxed text-white/95 tabular-nums [text-shadow:0_1px_2px_rgba(0,0,0,0.68)]"
        >
          {rawLines.map((line, idx) => (
            <div key={idx} className="whitespace-pre-wrap">
              {line || "\u00A0"}
            </div>
          ))}
        </ThreeLiquidGlassSurface>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute start-6 top-6 z-30 max-w-[min(30rem,calc(100%-3rem))] select-none animate-fade-in"
    >
      <ThreeLiquidGlassSurface
        radius="14px"
        shaderRadius={0.28}
        intensity={0.1}
        causticsStrength={0.8}
        refractionStrength={1.42}
        lensStrength={1.05}
        motionSpeed={0.5}
        interactive={false}
        alwaysActive
        backdropBlur
        defaultStyle={{ backgroundColor: "rgba(8,12,18,0.35)" }}
        style={{
          overflow: "hidden",
          boxShadow:
            "inset 0 1px 0 rgba(255,255,255,0.18), inset 0 -1px 0 rgba(80,150,225,0.07), 0 22px 58px -22px rgba(0,0,0,0.90)",
        }}
        className="harbor-together-surface rounded-xl border border-white/[0.15]"
        contentClassName="flex items-center px-4 py-2.5 text-[14px] font-semibold leading-snug tracking-wide text-white/95 tabular-nums [text-shadow:0_1px_2px_rgba(0,0,0,0.68)]"
      >
        <span style={{ fontFamily: JAKARTA }}>{normalized}</span>
      </ThreeLiquidGlassSurface>
    </div>
  );
});
