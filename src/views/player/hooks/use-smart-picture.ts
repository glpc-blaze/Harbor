import { useEffect, useRef, type RefObject } from "react";
import type { PlayerBridge } from "@/lib/player/bridge";
import { readMpvVideoFps } from "@/lib/player/mpv-properties";
import { smartPacksChecked } from "@/lib/player/smart-packs";
import {
  SMART_GUARD,
  SMART_GUARD_START,
  smartGuardStep,
  smartStepKey,
} from "@/lib/player/smart-picture";
import { useSmartPictureStatus } from "@/lib/player/smart-picture-status";
import { useSettings } from "@/lib/settings";
import { smartPictureOn } from "./use-anime4k";

/**
 * Keeps Smart picture honest while a video plays: its files are where the
 * settings say, and a chain the graphics card cannot keep up with is stepped
 * down and remembered. The shader hook applies the chain; this only watches.
 */
export function useSmartPicture(
  bridgeRef: RefObject<PlayerBridge | null>,
  srcKey: string,
  playing: boolean,
  onStepDown: () => void,
) {
  const { settings, update } = useSettings();
  const on = smartPictureOn(settings);
  const plan = useSmartPictureStatus();
  const latest = useRef({ settings, onStepDown });
  latest.current = { settings, onStepDown };

  useEffect(() => {
    if (!on) return;
    let active = true;
    void smartPacksChecked().then(({ dirs }) => {
      if (!active) return;
      const known = latest.current.settings.playerSmartDirs ?? {};
      // A pack that could not be checked keeps the folder it had: offline, a
      // whole pack still plays.
      const next = { ...known, ...dirs };
      if (JSON.stringify(next) !== JSON.stringify(known)) update({ playerSmartDirs: next });
    });
    return () => {
      active = false;
    };
  }, [on, update]);

  const running = !!plan && plan.level < 4 && (plan.chain.length > 0 || plan.anime4k !== null);
  const stepKey = running && plan.tier ? smartStepKey(plan.content === "anime", plan.tier) : "";
  const level = plan?.level ?? 4;

  useEffect(() => {
    if (!stepKey || !playing) return;
    let cancelled = false;
    let state = SMART_GUARD_START;
    let timer = 0;
    const number = async (name: string) => {
      const raw = await bridgeRef.current?.readProp?.(name);
      const value = raw == null ? Number.NaN : Number(raw);
      return Number.isFinite(value) ? value : null;
    };
    const look = async () => {
      const [drops, pos, speed, fps] = await Promise.all([
        number("frame-drop-count"),
        number("time-pos"),
        number("speed"),
        readMpvVideoFps(),
      ]);
      if (cancelled) return;
      // At another speed mpv drops frames on purpose.
      const sample =
        drops === null || pos === null || speed !== 1
          ? null
          : { at: performance.now() / 1000, pos, drops };
      const step = smartGuardStep(state, sample, fps);
      state = step.state;
      if (step.action === "done") return;
      if (step.action === "continue") {
        timer = window.setTimeout(() => void look(), SMART_GUARD.sampleMs);
        return;
      }
      const taken = latest.current.settings.playerSmartStepDown ?? {};
      update({ playerSmartStepDown: { ...taken, [stepKey]: (taken[stepKey] ?? 0) + 1 } });
      latest.current.onStepDown();
    };
    timer = window.setTimeout(() => void look(), SMART_GUARD.settleMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [bridgeRef, srcKey, stepKey, level, playing, update]);
}
