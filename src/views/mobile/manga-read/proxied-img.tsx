import { useEffect, useRef, useState, type CSSProperties } from "react";
import { proxied } from "./local-reader-types";

export function ProxiedImg({
  url,
  enhancedUrl,
  className,
  style,
}: {
  url: string;
  enhancedUrl?: string | null;
  className?: string;
  style?: CSSProperties;
}) {
  const [src, setSrc] = useState(url);
  const [loaded, setLoaded] = useState(false);
  const [originalWidth, setOriginalWidth] = useState<number | undefined>(undefined);
  const [enhanced, setEnhanced] = useState<{ original: string; url: string } | null>(null);
  const triedProxy = useRef(false);
  const prev = useRef(url);
  const displayed = enhanced?.original === url ? enhanced.url : src;

  if (prev.current !== url) {
    prev.current = url;
    setSrc(url);
    setLoaded(false);
    setOriginalWidth(undefined);
    setEnhanced(null);
    triedProxy.current = false;
  }

  useEffect(() => {
    if (!enhancedUrl) { setEnhanced(null); return; }
    let cancelled = false;
    // Keep the currently visible image until the replacement has decoded.
    // A broken/expired LAN capability must never hide the original page.
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.src = enhancedUrl;
    void img.decode().then(() => {
      if (!cancelled) {
        // Both desktop models output 2x. Keep paged layouts at the source
        // intrinsic width even when a cached upgrade wins the initial load.
        if (img.naturalWidth > 0) setOriginalWidth((w) => w ?? img.naturalWidth / 2);
        setEnhanced({ original: url, url: enhancedUrl });
        setLoaded(true);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [url, enhancedUrl]);

  return (
    <img
      src={displayed}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      width={originalWidth}
      onLoad={(event) => {
        if (displayed === src && event.currentTarget.naturalWidth > 0)
          setOriginalWidth(event.currentTarget.naturalWidth);
        setLoaded(true);
      }}
      onError={() => {
        if (enhanced?.original === url) { setEnhanced(null); return; }
        if (triedProxy.current) return;
        triedProxy.current = true;
        setSrc(proxied(url));
      }}
      className={`${className ?? ""} transition-opacity duration-300 motion-reduce:transition-none ${loaded ? "opacity-100" : "opacity-0"}`}
      style={style}
    />
  );
}
