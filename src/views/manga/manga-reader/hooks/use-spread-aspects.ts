import { useEffect, useState } from "react";
import { measureSpreadAspects } from "../reader-utils";

const EMPTY: number[] = [];

export function useSpreadAspects(urls: string[], enabled: boolean, prepared?: readonly number[]) {
  const [result, setResult] = useState<{ urls: string[]; aspects: number[] } | null>(null);
  useEffect(() => {
    if (!enabled || !urls.length || prepared?.length === urls.length) return;
    let cancelled = false;
    void measureSpreadAspects(urls, () => !cancelled).then((aspects) => {
      if (!cancelled) setResult({ urls, aspects });
    });
    return () => {
      cancelled = true;
    };
  }, [urls, enabled, prepared]);
  return enabled && prepared?.length === urls.length
    ? prepared
    : result?.urls === urls
      ? result.aspects
      : EMPTY;
}
