import { useEffect, useState } from "react";
import { measureAspect } from "../reader-utils";

const EMPTY: number[] = [];

export function useSpreadAspects(urls: string[], enabled: boolean) {
  const [result, setResult] = useState<{ urls: string[]; aspects: number[] } | null>(null);
  useEffect(() => {
    if (!enabled || !urls.length) return;
    let cancelled = false;
    let next = 0;
    const aspects = Array<number>(urls.length).fill(0);
    const worker = async () => {
      while (!cancelled && next < urls.length) {
        const i = next++;
        aspects[i] = await measureAspect(urls[i]).catch(() => 0);
      }
    };
    void Promise.all(Array.from({ length: Math.min(3, urls.length) }, worker)).then(() => {
      if (!cancelled) setResult({ urls, aspects });
    });
    return () => { cancelled = true; };
  }, [urls, enabled]);
  return result?.urls === urls ? result.aspects : EMPTY;
}
