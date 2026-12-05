import { invoke } from "@tauri-apps/api/core";
import type { MonitorInfo } from "@/lib/monitors";

/** Where the video lands: inside Harbor's window, or in mpv's own window on a chosen display. */
export type DisplayHdrTarget = { embed: boolean; monitor: MonitorInfo | null };

export const DISPLAY_HDR_POLL_MS = 4000;
export const DISPLAY_HDR_FIRST_READ_MS = 1500;
const HINT_SETTLE_MS = 600;

type Dependencies = {
  read: (target: DisplayHdrTarget) => Promise<boolean>;
  /** Something that often comes with a change: the window moved, mpv reported the display. */
  onChangeHint: (handler: () => void) => Promise<() => void>;
  every: (callback: () => void, ms: number) => () => void;
  after: (callback: () => void, ms: number) => () => void;
};

const sameTarget = (a: DisplayHdrTarget, b: DisplayHdrTarget) =>
  a.embed === b.embed && (a.monitor?.id ?? null) === (b.monitor?.id ?? null);

/**
 * Whether the display the video is on has HDR turned on in Windows, kept up to
 * date while someone listens. Windows sends no event Harbor already receives
 * when HDR is switched, so the answer is polled, and re-read early on a hint.
 */
export function createDisplayHdrWatch(deps: Dependencies) {
  let target: DisplayHdrTarget = { embed: true, monitor: null };
  let value: boolean | null = null;
  // Bumped whenever an answer still on its way has stopped being the one wanted.
  let generation = 0;
  // Reads are numbered, so a slow one never replaces the answer of a later one.
  let asked = 0;
  let answered = 0;
  let stop: (() => void) | null = null;
  const listeners = new Set<() => void>();

  const publish = (next: boolean) => {
    if (next === value) return;
    value = next;
    for (const listener of listeners) listener();
  };
  const check = () => {
    const wanted = generation;
    const id = ++asked;
    const settle = (active: boolean) => {
      if (wanted !== generation || id < answered) return;
      answered = id;
      publish(active);
    };
    deps.read(target).then(settle, () => settle(false));
  };

  const start = () => {
    let cancelSettle = () => {};
    let offHint: (() => void) | null = null;
    let stopped = false;
    check();
    const stopPoll = deps.every(check, DISPLAY_HDR_POLL_MS);
    // Playback waits for the first answer, so it must not wait on a read that hangs.
    const cancelFirst = deps.after(() => {
      if (value === null) publish(false);
    }, DISPLAY_HDR_FIRST_READ_MS);
    const hint = () => {
      cancelSettle();
      cancelSettle = deps.after(check, HINT_SETTLE_MS);
    };
    deps.onChangeHint(hint).then(
      (off) => {
        if (stopped) off();
        else offHint = off;
      },
      () => {},
    );
    return () => {
      stopped = true;
      stopPoll();
      cancelFirst();
      cancelSettle();
      offHint?.();
      generation += 1;
      value = null;
    };
  };

  return {
    get: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (listeners.size === 1) stop = start();
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        stop?.();
        stop = null;
      };
    },
    /** The last answer stands until the new target's own read lands. */
    setTarget(next: DisplayHdrTarget) {
      const same = sameTarget(target, next);
      target = next;
      if (same) return;
      generation += 1;
      if (stop) check();
    },
  };
}

export const displayHdr = createDisplayHdrWatch({
  read: (target) =>
    invoke<boolean>("display_hdr_active", {
      embed: target.embed,
      separateDisplay: target.monitor,
    }),
  onChangeHint: async (handler) => {
    const [{ getCurrentWindow }, { listen }] = await Promise.all([
      import("@tauri-apps/api/window"),
      import("@tauri-apps/api/event"),
    ]);
    // Either hint works without the other, so one that cannot be set up is left out.
    const hints = await Promise.allSettled([
      getCurrentWindow().onMoved(handler),
      // A display script in mpv can turn HDR on a beat after the video opens.
      listen("hdr-stage://display-status", handler),
    ]);
    return () => {
      for (const hint of hints) if (hint.status === "fulfilled") hint.value();
    };
  },
  every: (callback, ms) => {
    const timer = window.setInterval(callback, ms);
    return () => window.clearInterval(timer);
  },
  after: (callback, ms) => {
    const timer = window.setTimeout(callback, ms);
    return () => window.clearTimeout(timer);
  },
});
