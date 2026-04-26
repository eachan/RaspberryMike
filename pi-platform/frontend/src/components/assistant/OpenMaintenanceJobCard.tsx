import { useCallback, useEffect, useId, useState } from "react";
import { apiPatch } from "../../api";
import { formatVisitWindow, generateRescheduleOptions, type SlotOption } from "../../lib/job-demo-slots";
import { JobFeedbackModal, type FeedbackScores } from "./JobFeedbackModal";
import { DEFAULT_TRACKER_STAGES, type MaintenanceJob } from "./maintenanceTypes";

type Props = {
  job: MaintenanceJob;
  onJobUpdated: () => void;
};

export function OpenMaintenanceJobCard({ job, onJobUpdated }: Props) {
  const rid = useId();
  const [visitStart, setVisitStart] = useState<Date | null>(() =>
    job.visit_window_start ? new Date(job.visit_window_start) : null,
  );
  const [visitEnd, setVisitEnd] = useState<Date | null>(() =>
    job.visit_window_end ? new Date(job.visit_window_end) : null,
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
  const [patchError, setPatchError] = useState<string | null>(null);

  useEffect(() => {
    setVisitStart(job.visit_window_start ? new Date(job.visit_window_start) : null);
    setVisitEnd(job.visit_window_end ? new Date(job.visit_window_end) : null);
  }, [job.visit_window_start, job.visit_window_end]);

  useEffect(() => {
    if (job.status === "cancelled") {
      setOutcome("cancelled");
      if (job.cancelled_summary) setCancelSummary(job.cancelled_summary);
    }
  }, [job.status, job.cancelled_summary]);

  useEffect(() => {
    if (job.status === "completed" && job.feedback_thanks) {
      setFeedbackSubmitted(true);
      setFeedbackThanks(job.feedback_thanks);
    }
  }, [job.status, job.feedback_thanks]);

  const isAwaitingFeedback = job.status === "awaiting_feedback";
  const showScheduleActions =
    outcome === "active" && !isAwaitingFeedback && !feedbackSubmitted && job.status !== "completed";

  const stages = [...DEFAULT_TRACKER_STAGES];
  const active = Math.min(job.active_stage_index, DEFAULT_TRACKER_STAGES.length - 1);
  const total = stages.length;
  const current = stages[active];

  useEffect(() => {
    if (!rescheduleOpen) return;
    setSlotOptions(
      generateRescheduleOptions({
        jobId: job.id,
        avoid: visitStart && visitEnd ? { start: visitStart, end: visitEnd } : null,
      }),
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

  const confirmReschedule = useCallback(async () => {
    const slot = slotOptions.find((s) => s.id === pickedSlotId);
    if (!slot) return;
    setPatchError(null);
    try {
      const note = `Visit updated to ${formatVisitWindow(slot.start, slot.end)}. Confirmation text (demo).`;
      await apiPatch(`/maintenance/jobs/${encodeURIComponent(job.id)}`, {
        visit_window_start: slot.start.toISOString(),
        visit_window_end: slot.end.toISOString(),
        status: "scheduled",
        eta_note: note,
      });
      setVisitStart(slot.start);
      setVisitEnd(slot.end);
      setRescheduleNote(note);
      setRescheduleOpen(false);
      onJobUpdated();
    } catch (e) {
      setPatchError(String(e));
    }
  }, [pickedSlotId, slotOptions, job.id, onJobUpdated]);

  const confirmCancel = useCallback(async () => {
    if (!whyCancel) {
      setCancelFormError("Please choose a reason.");
      return;
    }
    const detail = cancelDetails.trim();
    if (whyCancel === "other" && detail.length < 8) {
      setCancelFormError("Please add a bit more detail (at least 8 characters).");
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
    setPatchError(null);
    try {
      await apiPatch(`/maintenance/jobs/${encodeURIComponent(job.id)}`, {
        status: "cancelled",
        cancelled_summary: summary,
      });
      setCancelSummary(summary);
      setOutcome("cancelled");
      setCancelOpen(false);
      onJobUpdated();
    } catch (e) {
      setPatchError(String(e));
    }
  }, [whyCancel, cancelDetails, job.id, onJobUpdated]);

  const onFeedbackSubmit = useCallback(
    async (payload: { scores: FeedbackScores; comment: string }) => {
      const vals = Object.values(payload.scores);
      const avg = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
      const thanks = `Thank you — we recorded your ratings (avg ${avg.toFixed(1)}/5)${payload.comment ? " and your comment." : "."} This helps improve service.`;
      setPatchError(null);
      try {
        await apiPatch(`/maintenance/jobs/${encodeURIComponent(job.id)}`, {
          status: "completed",
          feedback_thanks: thanks,
        });
        setFeedbackThanks(thanks);
        setFeedbackSubmitted(true);
        setFeedbackOpen(false);
        onJobUpdated();
      } catch (e) {
        setPatchError(String(e));
      }
    },
    [job.id, onJobUpdated],
  );

  const visitLine = visitStart && visitEnd ? formatVisitWindow(visitStart, visitEnd) : null;
  const repairLine = job.repair_completed_at
    ? new Date(job.repair_completed_at).toLocaleString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : null;

  if (outcome === "cancelled" || job.status === "cancelled") {
    return (
      <article className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
              {job.trade} · {job.id}
            </p>
            <h3 className="font-medium text-slate-700 mt-1 line-through opacity-80">{job.title}</h3>
          </div>
          <span className="shrink-0 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600">
            Cancelled
          </span>
        </div>
        <p className="text-sm text-slate-700 border-t border-slate-200 pt-3">
          {cancelSummary || job.cancelled_summary || "Cancelled."}
        </p>
      </article>
    );
  }

  if (feedbackSubmitted && isAwaitingFeedback) {
    return (
      <article className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-emerald-800 uppercase tracking-wide">
              {job.trade} · {job.id}
            </p>
            <h3 className="font-medium text-slate-900 mt-1">{job.title}</h3>
          </div>
          <span className="shrink-0 rounded-full border border-emerald-300 bg-white px-2.5 py-1 text-xs text-emerald-800 font-medium">
            Feedback received
          </span>
        </div>
        <p className="text-sm text-slate-700 border-t border-emerald-200/80 pt-3">{feedbackThanks}</p>
      </article>
    );
  }

  if (job.status === "completed" && !isAwaitingFeedback) {
    return (
      <article className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-2">
        <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
          {job.trade} · {job.id}
        </p>
        <h3 className="font-medium text-slate-900">{job.title}</h3>
        <p className="text-sm text-slate-600">Completed · {job.feedback_thanks || "Case closed."}</p>
      </article>
    );
  }

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-4">
      {patchError ? (
        <p className="text-sm text-rose-600" role="alert">
          {patchError}
        </p>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-accent uppercase tracking-wide">{job.trade}</p>
          <h3 className="font-medium text-slate-900 mt-0.5 leading-snug">{job.title}</h3>
          <p className="text-xs text-slate-500 mt-1">
            {job.id}
            {job.case_number ? ` · ${job.case_number}` : ""} · Opened{" "}
            {new Date(job.opened_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
          </p>
        </div>
        <span className="shrink-0 inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs capitalize text-slate-600">
          {job.status.replace(/_/g, " ")}
        </span>
      </div>

      <div className="space-y-2">
        <div className="flex gap-0.5 sm:gap-1 h-2.5 rounded-full overflow-hidden bg-slate-100 ring-1 ring-slate-200">
          {stages.map((s, i) => (
            <div
              key={s.id}
              className={`flex-1 min-w-0 transition-colors ${i <= active ? "bg-accent" : "bg-slate-100"}`}
            />
          ))}
        </div>
        <p className="text-[11px] text-slate-500">
          <span className="font-medium text-slate-800">Now:</span> {current.label} · Step {active + 1} of {total}
        </p>
      </div>

      <div className="relative pt-1 overflow-x-auto">
        <div className="flex justify-between gap-0.5 min-w-[min(100%,520px)]">
          {stages.map((s, i) => {
            const done = i < active;
            const isCurrent = i === active;
            return (
              <div key={s.id} className="flex flex-col items-center flex-1 min-w-0 text-center">
                <span
                  className={`h-2 w-2 sm:h-2.5 sm:w-2.5 rounded-full shrink-0 ring-2 ring-offset-2 ring-offset-white transition-colors ${
                    done ? "bg-accent ring-accent/20" : isCurrent ? "bg-white ring-accent scale-110" : "bg-slate-200 ring-slate-200"
                  }`}
                  aria-hidden
                />
                <span
                  className={`mt-1.5 text-[8px] sm:text-[10px] leading-tight ${
                    isCurrent ? "font-semibold text-slate-900" : "text-slate-500"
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

      {(repairLine || visitLine || job.eta_note || rescheduleNote || isAwaitingFeedback) && (
        <div className="text-xs text-slate-600 border-t border-slate-100 pt-3 space-y-2">
          {rescheduleNote ? <p className="text-emerald-700 font-medium">{rescheduleNote}</p> : null}
          {isAwaitingFeedback && repairLine ? (
            <p>
              <span className="font-medium text-slate-800">Repair completed: </span>
              {repairLine}
            </p>
          ) : null}
          {visitLine && !isAwaitingFeedback ? (
            <p>
              <span className="font-medium text-slate-800">Visit window: </span>
              {visitLine}
            </p>
          ) : null}
          {job.eta_note ? <p>{job.eta_note}</p> : null}
        </div>
      )}

      {isAwaitingFeedback && !feedbackSubmitted ? (
        <div className="border-t border-slate-100 pt-3">
          <button
            type="button"
            className="w-full sm:w-auto inline-flex items-center justify-center rounded-xl border border-accent/40 bg-sky-50 px-4 py-2.5 text-sm font-medium text-accent hover:bg-sky-100/80 transition-colors"
            onClick={() => setFeedbackOpen(true)}
          >
            Leave feedback
          </button>
        </div>
      ) : showScheduleActions ? (
        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            className="inline-flex items-center justify-center rounded-xl border border-accent/40 bg-white px-3 py-2 text-xs font-medium text-accent hover:bg-sky-50 transition-colors"
            onClick={() => setRescheduleOpen(true)}
          >
            Reschedule
          </button>
          <button
            type="button"
            className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:border-rose-300 hover:text-rose-700 transition-colors"
            onClick={() => setCancelOpen(true)}
          >
            Cancel visit
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
        <img
          src={job.contractor.photo_url}
          alt=""
          className="h-14 w-14 shrink-0 rounded-full object-cover ring-2 ring-slate-200 bg-slate-100"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">{job.contractor.name}</p>
          <p className="text-xs text-slate-500">
            {job.contractor.title} · {job.contractor.company}
          </p>
          <a
            href={`tel:${job.contractor.phone.replace(/\D/g, "")}`}
            className="text-xs text-accent hover:underline mt-0.5 inline-block"
          >
            {job.contractor.phone}
          </a>
        </div>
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
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-4 bg-slate-900/40 backdrop-blur-[2px]"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRescheduleOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${rid}-res-title`}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id={`${rid}-res-title`} className="text-lg font-semibold text-ink pr-8">
              Pick a new time
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Demo windows for <span className="font-medium text-slate-900">{job.contractor.name}</span>.
            </p>
            <fieldset className="mt-4 space-y-2">
              <legend className="sr-only">Available visit windows</legend>
              {slotOptions.length === 0 ? (
                <p className="text-sm text-slate-500">Loading options…</p>
              ) : (
                slotOptions.map((slot) => (
                  <label
                    key={slot.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                      pickedSlotId === slot.id
                        ? "border-accent bg-sky-50"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`slot-${job.id}`}
                      className="mt-1"
                      checked={pickedSlotId === slot.id}
                      onChange={() => setPickedSlotId(slot.id)}
                    />
                    <span className="text-slate-800">{formatVisitWindow(slot.start, slot.end)}</span>
                  </label>
                ))
              )}
            </fieldset>
            <div className="mt-5 flex flex-wrap gap-2 justify-end">
              <button
                type="button"
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"
                onClick={() => setRescheduleOpen(false)}
              >
                Close
              </button>
              <button
                type="button"
                disabled={!pickedSlotId}
                className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white shadow disabled:opacity-50"
                onClick={() => void confirmReschedule()}
              >
                Confirm new time
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {cancelOpen ? (
        <div
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-4 bg-slate-900/40 backdrop-blur-[2px]"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCancelOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${rid}-can-title`}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id={`${rid}-can-title`} className="text-lg font-semibold text-ink pr-8">
              Cancel this visit?
            </h2>
            <p className="text-sm text-slate-600 mt-1">Help us update the work order and free up your contractor.</p>
            <div className="mt-4 space-y-3">
              <p className="text-sm font-medium text-slate-800">Why are you cancelling?</p>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-sm hover:bg-slate-50">
                <input
                  type="radio"
                  name={`why-${job.id}`}
                  className="mt-0.5"
                  checked={whyCancel === "resolved"}
                  onChange={() => setWhyCancel("resolved")}
                />
                <span>
                  <span className="font-medium text-slate-900">Problem resolved</span>
                  <span className="block text-slate-500 text-xs mt-0.5">No visit needed.</span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-sm hover:bg-slate-50">
                <input
                  type="radio"
                  name={`why-${job.id}`}
                  className="mt-0.5"
                  checked={whyCancel === "other"}
                  onChange={() => setWhyCancel("other")}
                />
                <span>
                  <span className="font-medium text-slate-900">Something else</span>
                  <span className="block text-slate-500 text-xs mt-0.5">Schedule conflict, different trade, etc.</span>
                </span>
              </label>
            </div>
            <label className="block mt-4">
              <span className="text-sm font-medium text-slate-800">
                {whyCancel === "other" ? "Tell us more (required)" : "Anything else? (optional)"}
              </span>
              <textarea
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-accent min-h-[88px]"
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
              <p className="text-sm text-rose-600 mt-2" role="alert">
                {cancelFormError}
              </p>
            ) : null}
            <div className="mt-5 flex flex-wrap gap-2 justify-end">
              <button
                type="button"
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"
                onClick={() => setCancelOpen(false)}
              >
                Keep visit
              </button>
              <button
                type="button"
                className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-medium text-rose-800 hover:bg-rose-100"
                onClick={() => void confirmCancel()}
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
