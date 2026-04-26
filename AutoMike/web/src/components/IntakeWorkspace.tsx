"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { OpenMaintenanceJobCard } from "@/components/OpenMaintenanceJobCard";
import { decodeUserContent } from "@/lib/chat-messages";
import type { DashboardOpenJob } from "@/lib/mock-open-work-orders";
import { sampleVideoFrames } from "@/lib/video-frames";

type MsgRow = {
  id: string;
  role: string;
  content: string;
  createdAt: string | number | Date;
};

type SessionRow = {
  id: string;
  status: string;
  dispatchJobId: string | null;
  intakeRecord: string | null;
  residentName: string;
};

export function IntakeWorkspace({ sessionId }: { sessionId: string }) {
  const [session, setSession] = useState<SessionRow | null>(null);
  const [messages, setMessages] = useState<MsgRow[]>([]);
  const [openMaintenanceJobs, setOpenMaintenanceJobs] = useState<
    DashboardOpenJob[]
  >([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [pendingImages, setPendingImages] = useState<
    { base64: string; mediaType: string; previewUrl: string }[]
  >([]);
  const [sending, setSending] = useState(false);
  const [videoBusy, setVideoBusy] = useState(false);

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/session/${sessionId}`);
    const data = await res.json();
    if (!res.ok) {
      setLoadError(data.error ?? "Could not load session");
      return;
    }
    setSession(data.session);
    setMessages(data.messages ?? []);
    setOpenMaintenanceJobs(data.openMaintenanceJobs ?? []);
  }, [sessionId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const intakeSnapshot = useMemo(() => {
    if (!session?.intakeRecord) return null;
    try {
      return JSON.parse(session.intakeRecord) as Record<string, unknown>;
    } catch {
      return null;
    }
  }, [session?.intakeRecord]);

  const isClosed = session
    ? ["resolved_self_help", "resolved_tenant_responsibility", "dispatched"].includes(
        session.status
      )
    : false;

  async function onPickFiles(files: FileList | null) {
    if (!files?.length) return;
    const next = [...pendingImages];
    for (const file of Array.from(files)) {
      if (next.length >= 8) break;
      if (file.type.startsWith("image/")) {
        const b64 = await fileToBase64(file);
        next.push({
          base64: b64,
          mediaType: file.type || "image/jpeg",
          previewUrl: URL.createObjectURL(file),
        });
      } else if (file.type.startsWith("video/")) {
        setVideoBusy(true);
        try {
          const frames = await sampleVideoFrames(file, 3);
          for (const f of frames) {
            if (next.length >= 8) break;
            next.push({
              base64: f.base64,
              mediaType: f.mediaType,
              previewUrl: `data:${f.mediaType};base64,${f.base64}`,
            });
          }
        } finally {
          setVideoBusy(false);
        }
      }
    }
    setPendingImages(next);
  }

  async function send() {
    if (!text.trim() && pendingImages.length === 0) return;
    setSending(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          text: text.trim() || "(see attached media)",
          images: pendingImages.map(({ base64, mediaType }) => ({
            base64,
            mediaType,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data.error ?? "Send failed");
        return;
      }
      setText("");
      for (const p of pendingImages) {
        if (p.previewUrl.startsWith("blob:")) URL.revokeObjectURL(p.previewUrl);
      }
      setPendingImages([]);
      await refresh();
    } catch {
      setLoadError("Network error while sending.");
    } finally {
      setSending(false);
    }
  }

  if (loadError && !session) {
    return (
      <p className="text-danger text-sm p-6" role="alert">
        {loadError}
      </p>
    );
  }

  if (!session) {
    return (
      <div className="p-8 text-center text-ink-muted text-sm">Loading session…</div>
    );
  }

  return (
    <div className="flex flex-col lg:flex-row min-h-[calc(100vh-4rem)]">
      <aside className="lg:w-[min(100%,26rem)] shrink-0 border-b lg:border-b-0 lg:border-r border-line bg-surface-muted/40 p-4 lg:p-5 space-y-5 lg:sticky lg:top-0 lg:max-h-screen lg:overflow-y-auto scrollbar-thin">
        <div>
          <p className="text-xs uppercase tracking-widest text-ink-muted">
            Open requests (demo)
          </p>
          <p className="text-xs text-ink-muted mt-1">
            Shown to reduce duplicate tickets per business rules.
          </p>
        </div>
        {openMaintenanceJobs.length === 0 ? (
          <p className="text-sm text-ink-muted">No open work orders on file.</p>
        ) : (
          <ul className="space-y-4">
            {openMaintenanceJobs.map((job) => (
              <li key={job.id}>
                <OpenMaintenanceJobCard job={job} />
              </li>
            ))}
          </ul>
        )}

        {intakeSnapshot &&
        Array.isArray((intakeSnapshot as { issues?: unknown }).issues) ? (
          <div>
            <p className="text-xs uppercase tracking-widest text-ink-muted mb-2">
              Latest triage snapshot
            </p>
            <div className="rounded-xl border border-line bg-surface p-3 text-xs space-y-2">
              {(
                intakeSnapshot as {
                  issues: { title: string; priority: string }[];
                }
              ).issues.map((iss, i) => (
                <div
                  key={i}
                  className="border-b border-line/60 last:border-0 pb-2 last:pb-0"
                >
                  <p className="font-medium text-ink">{iss.title}</p>
                  <p className="text-ink-muted capitalize">{iss.priority}</p>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {session?.dispatchJobId ? (
          <Link
            href={`/jobs/${session.dispatchJobId}`}
            className="block text-center rounded-xl bg-accent text-accent-foreground py-2.5 text-sm font-medium shadow-float hover:opacity-95"
          >
            View repair tracking
          </Link>
        ) : null}
      </aside>

      <div className="flex-1 flex flex-col min-h-0">
        {isClosed ? (
          <div className="px-4 py-3 border-b border-line bg-surface-muted/60 text-sm text-ink">
            This intake is closed ({session?.status.replace(/_/g, " ")}).{" "}
            <Link className="text-accent underline" href="/">
              Start a new session
            </Link>{" "}
            for another issue.
          </div>
        ) : null}

        <div className="flex-1 overflow-y-auto px-4 py-6 space-y-4 scrollbar-thin max-w-3xl mx-auto w-full">
          {messages.map((m) => (
            <div
              key={m.id}
              className={
                m.role === "assistant"
                  ? "flex justify-start"
                  : "flex justify-end"
              }
            >
              <div
                className={
                  m.role === "assistant"
                    ? "max-w-[95%] rounded-2xl rounded-tl-md border border-line bg-surface px-4 py-3 text-sm leading-relaxed text-ink shadow-sm"
                    : "max-w-[95%] rounded-2xl rounded-tr-md bg-accent text-accent-foreground px-4 py-3 text-sm leading-relaxed shadow-sm"
                }
              >
                {m.role === "user" ? (
                  <UserBubble content={m.content} />
                ) : (
                  <AssistantText text={m.content} />
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-line bg-surface/95 backdrop-blur p-4">
          {loadError ? (
            <p className="text-danger text-xs mb-2" role="alert">
              {loadError}
            </p>
          ) : null}
          {pendingImages.length > 0 ? (
            <div className="flex flex-wrap gap-2 mb-3">
              {pendingImages.map((p, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={i}
                  src={p.previewUrl}
                  alt=""
                  className="h-16 w-16 object-cover rounded-lg border border-line"
                />
              ))}
            </div>
          ) : null}
          <div className="flex flex-col sm:flex-row gap-2 max-w-3xl mx-auto w-full items-end">
            <label className="shrink-0 cursor-pointer rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink-muted hover:bg-surface-muted">
              Photo / video
              <input
                type="file"
                accept="image/*,video/*"
                multiple
                className="hidden"
                disabled={sending || isClosed || videoBusy}
                onChange={(e) => void onPickFiles(e.target.files)}
              />
            </label>
            <textarea
              className="flex-1 min-h-[48px] max-h-40 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-accent/30 disabled:opacity-50"
              placeholder={
                isClosed
                  ? "Session closed"
                  : "Describe the issue, what you tried, and any safety concerns…"
              }
              value={text}
              disabled={sending || isClosed}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              rows={2}
            />
            <button
              type="button"
              onClick={() => void send()}
              disabled={sending || isClosed || videoBusy}
              className="rounded-xl bg-accent text-accent-foreground px-5 py-2.5 text-sm font-medium shadow-float hover:opacity-95 disabled:opacity-50"
            >
              {sending ? "Sending…" : videoBusy ? "Preparing video…" : "Send"}
            </button>
          </div>
          <p className="text-[11px] text-ink-muted text-center mt-2 max-w-3xl mx-auto">
            Video is sampled into a few frames for Morgan to review. For
            emergencies, get to safety first.
          </p>
        </div>
      </div>
    </div>
  );
}

function AssistantText({ text }: { text: string }) {
  return <p className="whitespace-pre-wrap">{text}</p>;
}

function UserBubble({ content }: { content: string }) {
  const dec = decodeUserContent(content);
  if (dec.kind === "text") {
    return <p className="whitespace-pre-wrap">{dec.text}</p>;
  }
  return (
    <div className="space-y-2">
      {dec.parts.map((part, i) => {
        if (part.type === "text") {
          return (
            <p key={i} className="whitespace-pre-wrap">
              {part.text}
            </p>
          );
        }
        if (part.type === "image_url" && part.image_url?.url) {
          return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={i}
              src={part.image_url.url}
              alt=""
              className="max-h-40 rounded-lg border border-white/20"
            />
          );
        }
        return null;
      })}
    </div>
  );
}

async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  let binary = "";
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
