"use client";

import { useEffect, useId, useState } from "react";

const CRITERIA = [
  { id: "quality" as const, label: "Quality of repair" },
  { id: "communication" as const, label: "Contractor communication" },
  { id: "timeliness" as const, label: "Timeliness" },
  { id: "professionalism" as const, label: "Professionalism" },
];

export type FeedbackScores = Record<(typeof CRITERIA)[number]["id"], number>;

type Props = {
  open: boolean;
  onClose: () => void;
  contractorName: string;
  jobTitle: string;
  onSubmit: (payload: {
    scores: FeedbackScores;
    comment: string;
  }) => void;
};

export function JobFeedbackModal({
  open,
  onClose,
  contractorName,
  jobTitle,
  onSubmit,
}: Props) {
  const rid = useId();
  const [scores, setScores] = useState<FeedbackScores>({
    quality: 0,
    communication: 0,
    timeliness: 0,
    professionalism: 0,
  });
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setScores({
      quality: 0,
      communication: 0,
      timeliness: 0,
      professionalism: 0,
    });
    setComment("");
    setError(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  function submit() {
    const incomplete = CRITERIA.some((c) => scores[c.id] < 1);
    if (incomplete) {
      setError("Please rate each category with at least one star.");
      return;
    }
    onSubmit({ scores, comment: comment.trim() });
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-4 bg-ink/40 backdrop-blur-[2px]"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${rid}-fb-title`}
        className="w-full max-w-lg rounded-2xl border border-line bg-surface shadow-float p-5 sm:p-6 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <h2
          id={`${rid}-fb-title`}
          className="font-display text-xl text-ink pr-6"
        >
          Rate your experience
        </h2>
        <p className="text-sm text-ink-muted mt-1">
          How did <span className="font-medium text-ink">{contractorName}</span>{" "}
          do on{" "}
          <span className="font-medium text-ink line-clamp-2">{jobTitle}</span>?
        </p>

        <div className="mt-5 space-y-5">
          {CRITERIA.map((c) => (
            <div key={c.id}>
              <p className="text-sm font-medium text-ink mb-2">{c.label}</p>
              <div
                className="flex gap-1"
                role="group"
                aria-label={c.label}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`h-10 w-10 rounded-lg text-lg transition-colors ${
                      n <= scores[c.id]
                        ? "bg-accent text-accent-foreground"
                        : "bg-surface-muted text-ink-muted hover:bg-line/80"
                    }`}
                    onClick={() =>
                      setScores((s) => ({ ...s, [c.id]: n }))
                    }
                    aria-label={`${n} stars`}
                  >
                    ★
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <label className="block mt-5">
          <span className="text-sm font-medium text-ink">
            Comments (optional)
          </span>
          <textarea
            className="mt-1.5 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent/30 min-h-[88px]"
            placeholder="Anything else we should know?"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </label>

        {error ? (
          <p className="text-sm text-danger mt-2" role="alert">
            {error}
          </p>
        ) : null}

        <div className="mt-6 flex flex-wrap gap-2 justify-end">
          <button
            type="button"
            className="rounded-xl border border-line px-4 py-2 text-sm text-ink-muted hover:bg-surface-muted"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="rounded-xl bg-accent text-accent-foreground px-4 py-2 text-sm font-medium shadow-float"
            onClick={submit}
          >
            Submit feedback
          </button>
        </div>
      </div>
    </div>
  );
}
