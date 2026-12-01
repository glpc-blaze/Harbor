import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import { socialImage } from "@/lib/social/client";
export function DmImage({ image }: { image: { url: string; width: number; height: number } }) {
  const t = useT();
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const width = image.width > 0 ? image.width : 300;
  const height = image.height > 0 ? image.height : 300;
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    setUrl(undefined);
    setError(false);
    if (image.url.startsWith("blob:")) {
      setUrl(image.url);
      return;
    }
    void socialImage(image.url, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [image.url, retry]);
  return (
    <div
      className="mb-1 max-w-full overflow-hidden rounded-xl bg-canvas/30"
      style={{
        width: Math.min(width, 300, (300 * width) / height),
        aspectRatio: `${width} / ${height}`,
      }}
    >
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          aria-label={t("Open image")}
          className="block size-full"
        >
          <img src={url} alt={t("Shared image")} className="size-full object-contain" />
        </a>
      ) : (
        <div role="status" className="grid min-h-24 place-items-center p-4 text-xs text-ink-muted">
          {error ? (
            <button type="button" onClick={() => setRetry((value) => value + 1)}>
              {t("Retry image")}
            </button>
          ) : (
            t("Loading image…")
          )}
        </div>
      )}
    </div>
  );
}
