import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import type { CenterNotif } from "@/lib/social/notifications";
import { socialGet } from "@/lib/social/client";
import { useView } from "@/lib/view";
import { profileMediaMeta } from "@/lib/social/profile-media-meta";
import { ReviewComments } from "@/components/ratings/review-comments";

type Review = {
  id: string;
  contentId: string;
  contentType: string;
  title?: string;
  posterUrl?: string;
  review?: string;
  spoiler?: boolean;
};
const string = (value: unknown) => (typeof value === "string" ? value : "");

export function ReviewNotificationDetail({
  notif,
  onOpenProfile,
  onNavigate,
}: {
  notif: CenterNotif;
  onOpenProfile: (handle: string) => void;
  onNavigate?: () => void;
}) {
  const t = useT();
  const { openMeta, openManga } = useView();
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState("");
  const [thread, setThread] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const data = notif.data ?? {};
  const actor = data.actor as { handle?: string; name?: string } | undefined;
  const reviewId =
    string(data.reviewId) || (notif.kind === "review_reaction" ? notif.targetId : undefined);
  useEffect(() => {
    setReview(null);
    setError("");
    setThread(false);
    setRevealed(false);
    const controller = new AbortController();
    if (!reviewId || data.available === false) {
      setError(t("This review is no longer available."));
      return;
    }
    void socialGet<Review>(`/social/reviews/${encodeURIComponent(reviewId)}`, controller.signal)
      .then((review) => {
        if (!controller.signal.aborted) setReview(review);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(t("This review is no longer available."));
      });
    return () => controller.abort();
  }, [reviewId, data.available, t]);
  const title = review?.title || string(data.titleName);
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      <p className="text-sm text-ink">
        {actor?.handle ? (
          <button
            className="font-semibold hover:underline"
            onClick={() => onOpenProfile(actor.handle!)}
          >
            {actor.name || actor.handle}
          </button>
        ) : (
          t("Someone")
        )}{" "}
        {t(notif.kind === "review_comment" ? "commented on your review" : "liked your review")}
      </p>
      <div className="flex items-start gap-3">
        {(review?.posterUrl || notif.cover) && (
          <img src={review?.posterUrl || notif.cover} alt="" className="w-20 shrink-0 rounded-lg" />
        )}
        <div className="min-w-0 flex-1">
          <button
            type="button"
            disabled={!review}
            className="text-start text-base font-semibold text-ink hover:underline [overflow-wrap:anywhere]"
            onClick={() => {
              if (!review) return;
              if (review.contentType === "manga") openManga(review.contentId);
              else
                openMeta(
                  profileMediaMeta(review.contentId, review.contentType, {
                    name: title,
                    poster: review.posterUrl,
                  }),
                );
              onNavigate?.();
            }}
          >
            {title || t("Review")}
          </button>
          {string(data.commentPreview) && (
            <blockquote
              dir="auto"
              className="mt-3 border-s-2 border-accent ps-3 text-sm text-ink-muted [overflow-wrap:anywhere]"
            >
              {string(data.commentPreview)}
            </blockquote>
          )}
        </div>
      </div>
      {error && (
        <p role="status" className="text-sm text-ink-subtle">
          {error}
        </p>
      )}
      {review && (
        <>
          <button
            type="button"
            onClick={() => setThread((open) => !open)}
            aria-expanded={thread}
            className="rounded-lg bg-elevated px-3 py-2 text-sm font-semibold text-ink"
          >
            {t(
              thread
                ? "Hide review"
                : notif.kind === "review_comment"
                  ? "View review and reply"
                  : "View review",
            )}
          </button>
          {thread && (
            <div className="space-y-4">
              {review.review && (
                <div>
                  <p
                    dir="auto"
                    className={`whitespace-pre-wrap text-sm text-ink-muted [overflow-wrap:anywhere] ${review.spoiler && !revealed ? "select-none blur-sm" : ""}`}
                  >
                    {review.spoiler && !revealed ? t("Spoiler hidden") : review.review}
                  </p>
                  {review.spoiler && !revealed && (
                    <button
                      type="button"
                      onClick={() => setRevealed(true)}
                      className="text-sm text-accent"
                    >
                      {t("Show spoiler")}
                    </button>
                  )}
                </div>
              )}
              <ReviewComments
                reviewId={review.id}
                initialReplyTo={
                  notif.kind === "review_comment" ? string(data.commentId) || undefined : undefined
                }
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
