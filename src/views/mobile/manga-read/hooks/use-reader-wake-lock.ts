import { useCallback, useEffect, useRef, useState } from "react";
import fallbackVideo from "@/assets/reader-keep-awake.mp4";

const KEY = "harbor.manga.remote.keepAwake.v1";
type WakeStatus = "off" | "pending" | "active" | "fallback" | "unavailable";
type WakeSentinel = EventTarget & { released: boolean; release(): Promise<void> };
type WakeNavigator = Navigator & { wakeLock?: { request(type: "screen"): Promise<WakeSentinel> } };

function loadPreference() {
  try {
    return localStorage.getItem(KEY) === "true";
  } catch {
    return false;
  }
}

/** Own exactly one screen lock or muted inline video, only while reading in the foreground. */
export function useReaderWakeLock(readerActive: boolean) {
  const [enabled, setEnabled] = useState(loadPreference);
  const [status, setStatus] = useState<WakeStatus>("off");
  const desired = useRef(enabled);
  const generation = useRef(0);
  const lock = useRef<WakeSentinel | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const acquiring = useRef(false);

  const release = useCallback(() => {
    generation.current++;
    acquiring.current = false;
    const prev = lock.current;
    lock.current = null;
    if (prev && !prev.released) void prev.release().catch(() => {});
    const v = video.current;
    video.current = null;
    if (v) {
      v.pause();
      v.removeAttribute("src");
      v.load();
      v.remove();
    }
  }, []);

  const acquire = useCallback(async () => {
    if (
      !readerActive ||
      !desired.current ||
      document.visibilityState !== "visible" ||
      acquiring.current ||
      lock.current ||
      video.current
    )
      return;
    const ticket = ++generation.current;
    acquiring.current = true;
    setStatus("pending");
    try {
      const api = (navigator as WakeNavigator).wakeLock;
      if (api) {
        try {
          const sentinel = await api.request("screen");
          if (generation.current !== ticket) {
            await sentinel.release();
            return;
          }
          lock.current = sentinel;
          setStatus("active");
          sentinel.addEventListener(
            "release",
            () => {
              if (lock.current !== sentinel) return;
              lock.current = null;
              setStatus("pending");
            },
            { once: true },
          );
          return;
        } catch {
          /* Insecure origins or browser policy may require the fallback. */
        }
      }
      if (generation.current !== ticket) return;
      const v = document.createElement("video");
      v.src = fallbackVideo;
      v.muted = true;
      v.defaultMuted = true;
      v.loop = true;
      v.playsInline = true;
      v.setAttribute("aria-hidden", "true");
      v.setAttribute("data-reader-wake-fallback", "");
      // A muted looping inline video is a best-effort fallback for HTTP remotes.
      Object.assign(v.style, {
        position: "fixed",
        width: "1px",
        height: "1px",
        left: "0",
        bottom: "0",
        opacity: "0.01",
        pointerEvents: "none",
      });
      document.body.appendChild(v);
      video.current = v;
      try {
        await v.play();
        if (generation.current === ticket) setStatus("fallback");
      } catch {
        if (generation.current === ticket) {
          video.current = null;
          v.remove();
          setStatus("unavailable");
        }
      }
    } finally {
      if (generation.current === ticket) acquiring.current = false;
    }
  }, [readerActive]);

  const toggle = useCallback(() => {
    const next = !desired.current;
    desired.current = next;
    setEnabled(next);
    try {
      localStorage.setItem(KEY, String(next));
    } catch {
      /* optional persistence */
    }
    if (next) void acquire();
    else {
      release();
      setStatus("off");
    }
  }, [acquire, release]);

  useEffect(() => {
    if (!readerActive) {
      release();
      setStatus("off");
      return;
    }
    const sync = () => {
      if (document.visibilityState !== "visible") {
        release();
        setStatus(desired.current ? "pending" : "off");
      } else if (desired.current) void acquire();
    };
    const hide = () => release();
    // Retry after a user gesture if autoplay/native policy previously denied the request.
    const retry = () => {
      if (desired.current) void acquire();
    };
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", sync);
    document.addEventListener("pointerup", retry);
    sync();
    return () => {
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", sync);
      document.removeEventListener("pointerup", retry);
      release();
    };
  }, [readerActive, acquire, release]);
  return { enabled, status, toggle };
}
