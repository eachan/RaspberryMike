"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useId, useState } from "react";
import {
  JobFeedbackModal,
  type FeedbackScores,
} from "@/components/JobFeedbackModal";
import {
  formatVisitWindow,
  generateRescheduleOptions,
  type SlotOption,
} from "@/lib/job-demo-slots";
import {
  DEFAULT_TRACKER_STAGES,
  type DashboardOpenJob,
} from "@/lib/mock-open-work-orders";

type Props = {
  job: DashboardOpenJob;
  jobDetailHref?: string;
};

export function OpenMaintenanceJobCard({ job, jobDetailHref }: Props) {
  const rid = useId();
  const [visitStart, setVisitStart] = useState<Date | null>(() =>
    job.visitWindowStart ? new Date(job.visitWindowStart) : null
  );
  const [visitEnd, setVisitEnd] = useState<Date | null>(() =>
    job.visitWindowEnd ? new Date(job.visitWindowEnd) : null
  );

  const [outcome, setOutcome] = useState<"active" | "cancelled">("active");
  const [cancelSummary, setCancelSummary] = useState<string | null>(null);

  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);
  const [feedbackThanks, setFeedbackThanks] = useState<string | null>(null);

  const [slotOptions, setSlotOptions] = useState<SlotOption[]>([]);
  const [pickedSlotId, setPickedSlotId] = useState<string | null>(null);
  const [rescheduleNote, setRescheduleNote] = useState<string | null>(null);

  const [whyCancel, setWhyCancel] = useState<"" | "resolved" | "other">("");
  const [cancelDetails, setCancelDetails] = useState("");
  const [cancelFormError, setCancelFormError] = useState<string | null>(null);

  const isAwaitingFeedback = job.status === "awaiting_feedback";
  const showScheduleActions =
    outcome === "active" && !isAwaitingFeedback && !feedbackSubmitted;

  const stages = [...DEFAULT_TRACKER_STAGES];
  const active = Math.min(
    job.activeStageIndex,
    DEFAULT_TRACKER_STAGES.length - 1
  );
  const total = stages.length;
  const current = stages[active];

  useEffect(() => {
    if (!rescheduleOpen) return;
    setSlotOptions(
      generateRescheduleOptions({
        jobId: job.id,
        avoid:
          visitStart && visitEnd
            ? { start: visitStart, end: visitEnd }
            : null,
      })
    );
    setPickedSlotId(null);
  }, [rescheduleOpen, job.id, visitStart, visitEnd]);

  useEffect(() => {
    if (!cancelOpen) return;
    setWhyCancel("");
    setCancelDetails("");
    setCancelFormError(null);
  }, [cancelOpen]);

  useEffect(() => {
    if (!rescheduleOpen && !cancelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setRescheduleOpen(false);
        setCancelOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [rescheduleOpen, cancelOpen]);

  const confirmReschedule = useCallback(() => {
    const slot = slotOptions.find((s) => s.id === pickedSlotId);
    if (!slot) return;
    setVisitStart(slot.start);
    setVisitEnd(slot.end);
    setRescheduleNote(
      `Visit updated to ${formatVisitWindow(slot.start, slot.end)}. We’ll text you a confirmation (demo).`
    );
    setRescheduleOpen(false);
  }, [pickedSlotId, slotOptions]);

  const confirmCancel = useCallback(() => {
    if (!whyCancel) {
      setCancelFormError("Please choose a reason.");
      return;
    }
    const detail = cancelDetails.trim();
    if (whyCancel === "other" && detail.length < 8) {
      setCancelFormError(
        "Please add a bit more detail (at least 8 characters) so we can close this out correctly."
      );
      return;
    }
    let summary = "";
    if (whyCancel === "resolved") {
      summary = detail
        ? `Cancelled — you indicated the problem is resolved. ${detail}`
        : "Cancelled — you indicated the problem is resolved.";
    } else {
      summary = `Cancelled — ${detail}`;
    }
    setCancelSummary(summary);
    setOutcome("cancelled");
    setCancelOpen(false);
  }, [whyCancel, cancelDetails]);

  const onFeedbackSubmit = useCallback(
    (payload: { scores: FeedbackScores; comment: string }) => {
      const vals = Object.values(payload.scores);
      const avg =
        vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
      setFeedbackThanks(
        `Thank you — we recorded your ratings (avg ${avg.toFixed(1)}/5)${payload.comment ? " and your comment." : "."} Demo only.`
      );
      setFeedbackSubmitted(true);
      setFeedbackOpen(false);
    },
    []
  );

  const visitLine =
    visitStart && visitEnd
      ? formatVisitWindow(visitStart, visitEnd)
      : null;

  const repairLine = job.repairCompletedAt
    ? new Date(job.repairCompletedAt).toLocaleString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : null;

  if (outcome === "cancelled") {
    return (
      <article className="rounded-2xl border border-line bg-surface-muted/50 p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-ink-muted uppercase tracking-wide">
              {job.trade} · {job.id}
            </p>
            <h3 className="font-medium text-ink mt-1 line-through opacity-70">
              {job.title}
            </h3>
          </div>
          <span className="shrink-0 rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-ink-muted">
            Cancelled
          </span>
        </div>
        <p className="text-sm text-ink leading-relaxed border-t border-line/80 pt-3">
          {cancelSummary}
        </p>
        <p className="text-xs text-ink-muted">
          Demo only — in production this would update dispatch and notify your
          contractor automatically.
        </p>
      </article>
    );
  }

  if (feedbackSubmitted && isAwaitingFeedback) {
    return (
      <article className="rounded-2xl border border-line bg-surface-muted/50 p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-ok uppercase tracking-wide">
              {job.trade} · {job.id}
            </p>
            <h3 className="font-medium text-ink mt-1">{job.title}</h3>
          </div>
          <span className="shrink-0 rounded-full border border-ok/40 bg-ok/10 px-2.5 py-1 text-xs text-ok font-medium">
            Feedback received
          </span>
        </div>
        <p className="text-sm text-ink leading-relaxed border-t border-line/80 pt-3">
          {feedbackThanks}
        </p>
        <p className="text-xs text-ink-muted">
          In a live system this would update vendor scorecards and HVH quality
          reporting.
        </p>
      </article>
    );
  }

  return (
    <article className="rounded-2xl border border-line bg-surface p-4 sm:p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-accent uppercase tracking-wide">
            {job.trade}
          </p>
          <h3 className="font-medium text-ink mt-0.5 leading-snug">{job.title}</h3>
          <p className="text-xs text-ink-muted mt-1">
            {job.id} · Opened{" "}
            {new Date(job.openedAt).toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
            })}
          </p>
        </div>
        <span className="shrink-0 inline-flex items-center rounded-full border border-line bg-surface-muted px-2.5 py-1 text-xs capitalize text-ink-muted">
          {job.status.replace(/_/g, " ")}
        </span>
      </div>

      <div className="space-y-2">
        <div className="flex gap-0.5 sm:gap-1 h-2.5 rounded-full overflow-hidden bg-surface-muted ring-1 ring-line/80">
          {stages.map((s, i) => (
            <div
              key={s.id}
              className={`flex-1 min-w-0 transition-colors ${
                i <= active ? "bg-accent" : "bg-surface-muted"
              }`}
            />
          ))}
        </div>
        <p className="text-[11px] text-ink-muted">
          <span className="font-medium text-ink">Now:</span> {current.label} ·{" "}
          <span className="tabular-nums">
            Step {active + 1} of {total}
          </span>
        </p>
      </div>

      <div className="relative pt-1 overflow-x-auto scrollbar-thin">
        <div className="flex justify-between gap-0.5 min-w-[min(100%,520px)]">
          {stages.map((s, i) => {
            const done = i < active;
            const isCurrent = i === active;
            return (
              <div
                key={s.id}
                className="flex flex-col items-center flex-1 min-w-0 text-center"
              >
                <span
                  className={`h-2 w-2 sm:h-2.5 sm:w-2.5 rounded-full shrink-0 ring-2 ring-offset-2 ring-offset-surface transition-colors ${
                    done
                      ? "bg-accent ring-accent/20"
                      : isCurrent
                        ? "bg-surface ring-accent scale-110"
                        : "bg-surface-muted ring-line"
                  }`}
                  aria-hidden
                />
                <span
                  className={`mt-1.5 text-[8px] sm:text-[10px] leading-tight ${
                    isCurrent
                      ? "font-semibold text-ink"
                      : done
                        ? "text-ink-muted"
                        : "text-ink-muted/70"
                  }`}
                >
                  <span className="hidden sm:inline">{s.label}</span>
                  <span className="sm:hidden">{s.short}</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {(repairLine ||
        visitLine ||
        job.etaNote ||
        rescheduleNote ||
        isAwaitingFeedback) && (
        <div className="text-xs text-ink-muted border-t border-line/80 pt-3 space-y-2">
          {rescheduleNote ? (
            <p className="text-ok font-medium">{rescheduleNote}</p>
          ) : null}
          {isAwaitingFeedback && repairLine ? (
            <p>
              <span className="font-medium text-ink">Repair completed: </span>
              {repairLine}
            </p>
          ) : null}
          {visitLine && !isAwaitingFeedback ? (
            <p>
              <span className="font-medium text-ink">Visit window: </span>
              {visitLine}
            </p>
          ) : null}
          {job.etaNote ? <p>{job.etaNote}</p> : null}
        </div>
      )}

      {isAwaitingFeedback && !feedbackSubmitted ? (
        <div className="border-t border-line/80 pt-3">
          <button
            type="button"
            className="w-full sm:w-auto inline-flex items-center justify-center rounded-xl border border-accent/40 bg-accent/10 px-4 py-2.5 text-sm font-medium text-accent hover:bg-accent/15 transition-colors"
            onClick={() => setFeedbackOpen(true)}
          >
            Leave feedback
          </button>
        </div>
      ) : showScheduleActions ? (
        <div className="flex flex-wrap gap-2 border-t border-line/80 pt-3">
          <button
            type="button"
            className="inline-flex items-center justify-center rounded-xl border border-accent/40 bg-surface px-3 py-2 text-xs font-medium text-accent hover:bg-accent/10 transition-colors"
            onClick={() => setRescheduleOpen(true)}
          >
            Reschedule
          </button>
          <button
            type="button"
            className="inline-flex items-center justify-center rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink-muted hover:border-danger/50 hover:text-danger transition-colors"
            onClick={() => setCancelOpen(true)}
          >
            Cancel visit
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 border-t border-line/80 pt-4">
        <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-full ring-2 ring-line/80 bg-surface-muted">
          <Image
            src={job.contractor.photoUrl}
            alt={`${job.contractor.name}`}
            fill
            className="object-cover"
            sizes="56px"
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">{job.contractor.name}</p>
          <p className="text-xs text-ink-muted">
            {job.contractor.title} · {job.contractor.company}
          </p>
          <a
            href={`tel:${job.contractor.phone.replace(/\D/g, "")}`}
            className="text-xs text-accent hover:underline mt-0.5 inline-block"
          >
            {job.contractor.phone}
          </a>
        </div>
        {jobDetailHref ? (
          <Link
            href={jobDetailHref}
            className="text-xs font-medium text-accent hover:underline shrink-0"
          >
            Details →
          </Link>
        ) : null}
      </div>

      <JobFeedbackModal
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        contractorName={job.contractor.name}
        jobTitle={job.title}
        onSubmit={onFeedbackSubmit}
      />

      {rescheduleOpen ? (
        <div
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-4 bg-ink/40 backdrop-blur-[2px]"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRescheduleOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${rid}-res-title`}
            className="w-full max-w-md rounded-2xl border border-line bg-surface shadow-float p-5 sm:p-6 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id={`${rid}-res-title`}
              className="font-display text-lg text-ink pr-8"
            >
              Pick a new time
            </h2>
            <p className="text-sm text-ink-muted mt-1">
              Here are times{" "}
              <span className="font-medium text-ink">{job.contractor.name}</span>{" "}
              is available in the next couple of weeks (demo). Choose one and
              we&apos;ll hold it for you.
            </p>
            <fieldset className="mt-4 space-y-2">
              <legend className="sr-only">Available visit windows</legend>
              {slotOptions.length === 0 ? (
                <p className="text-sm text-ink-muted">Loading options…</p>
              ) : (
                slotOptions.map((slot) => (
                  <label
                    key={slot.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                      pickedSlotId === slot.id
                        ? "border-accent bg-accent/10"
                        : "border-line hover:bg-surface-muted/80"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`slot-${job.id}`}
                      className="mt-1"
                      checked={pickedSlotId === slot.id}
                      onChange={() => setPickedSlotId(slot.id)}
                    />
                    <span className="text-ink">
                      {formatVisitWindow(slot.start, slot.end)}
                    </span>
                  </label>
                ))
              )}
            </fieldset>
            <div className="mt-5 flex flex-wrap gap-2 justify-end">
              <button
                type="button"
                className="rounded-xl border border-line px-4 py-2 text-sm text-ink-muted hover:bg-surface-muted"
                onClick={() => setRescheduleOpen(false)}
              >
                Close
              </button>
              <button
                type="button"
                disabled={!pickedSlotId}
                className="rounded-xl bg-accent text-accent-foreground px-4 py-2 text-sm font-medium shadow-float disabled:opacity-50"
                onClick={confirmReschedule}
              >
                Confirm new time
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {cancelOpen ? (
        <div
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-4 bg-ink/40 backdrop-blur-[2px]"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCancelOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${rid}-can-title`}
            className="w-full max-w-md rounded-2xl border border-line bg-surface shadow-float p-5 sm:p-6 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id={`${rid}-can-title`}
              className="font-display text-lg text-ink pr-8"
            >
              Cancel this visit?
            </h2>
            <p className="text-sm text-ink-muted mt-1">
              Help us understand why so we can update your work order and free
              up your contractor.
            </p>

            <div className="mt-4 space-y-3">
              <p className="text-sm font-medium text-ink">Why are you cancelling?</p>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line px-3 py-2.5 text-sm hover:bg-surface-muted/80">
                <input
                  type="radio"
                  name={`why-${job.id}`}
                  className="mt-0.5"
                  checked={whyCancel === "resolved"}
                  onChange={() => setWhyCancel("resolved")}
                />
                <span>
                  <span className="font-medium text-ink">Problem resolved</span>
                  <span className="block text-ink-muted text-xs mt-0.5">
                    Fixed on your own or it cleared up — no visit needed.
                  </span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line px-3 py-2.5 text-sm hover:bg-surface-muted/80">
                <input
                  type="radio"
                  name={`why-${job.id}`}
                  className="mt-0.5"
                  checked={whyCancel === "other"}
                  onChange={() => setWhyCancel("other")}
                />
                <span>
                  <span className="font-medium text-ink">Something else</span>
                  <span className="block text-ink-muted text-xs mt-0.5">
                    Schedule conflict, need a different trade, etc.
                  </span>
                </span>
              </label>
            </div>

            <label className="block mt-4">
              <span className="text-sm font-medium text-ink">
                {whyCancel === "other"
                  ? "Tell us a bit more (required)"
                  : "Anything else we should know? (optional)"}
              </span>
              <textarea
                className="mt-1.5 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent/30 min-h-[88px]"
                placeholder={
                  whyCancel === "other"
                    ? "e.g. I need a different day because I’ll be out of town…"
                    : "Optional details…"
                }
                value={cancelDetails}
                onChange={(e) => setCancelDetails(e.target.value)}
              />
            </label>

            {cancelFormError ? (
              <p className="text-sm text-danger mt-2" role="alert">
                {cancelFormError}
              </p>
            ) : null}

            <div className="mt-5 flex flex-wrap gap-2 justify-end">
              <button
                type="button"
                className="rounded-xl border border-line px-4 py-2 text-sm text-ink-muted hover:bg-surface-muted"
                onClick={() => setCancelOpen(false)}
              >
                Keep visit
              </button>
              <button
                type="button"
                className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-2 text-sm font-medium text-danger hover:bg-danger/15"
                onClick={confirmCancel}
              >
                Confirm cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </article>
  );
}
