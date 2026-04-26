"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { DEMO_RESIDENT } from "@/lib/resident-demo";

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

type PendingImg = {
  base64: string;
  mediaType: string;
  previewUrl: string;
};

export function NewMaintenanceRequestCard() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [images, setImages] = useState<PendingImg[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onPickFiles(files: FileList | null) {
    if (!files?.length) return;
    const next = [...images];
    for (const file of Array.from(files)) {
      if (next.length >= 8) break;
      if (!file.type.startsWith("image/")) continue;
      const b64 = await fileToBase64(file);
      next.push({
        base64: b64,
        mediaType: file.type || "image/jpeg",
        previewUrl: URL.createObjectURL(file),
      });
    }
    setImages(next);
  }

  function removeImage(i: number) {
    setImages((prev) => {
      const p = prev[i];
      if (p?.previewUrl.startsWith("blob:")) URL.revokeObjectURL(p.previewUrl);
      return prev.filter((_, j) => j !== i);
    });
  }

  async function startThread() {
    const trimmed = text.trim();
    if (!trimmed && images.length === 0) {
      setError("Type a message or add a photo to start.");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const sessionRes = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: DEMO_RESIDENT.propertyId,
          residentName: DEMO_RESIDENT.name,
          residentPhone: DEMO_RESIDENT.phone,
          residentEmail: DEMO_RESIDENT.email || undefined,
        }),
      });
      const sessionData = await sessionRes.json();
      if (!sessionRes.ok) {
        setError(sessionData.error ?? "Could not start session");
        return;
      }
      const chatRes = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: sessionData.sessionId,
          text: trimmed || "(see attached media)",
          images: images.map(({ base64, mediaType }) => ({ base64, mediaType })),
        }),
      });
      const chatData = await chatRes.json();
      if (!chatRes.ok) {
        setError(chatData.error ?? "Could not send message");
        return;
      }
      router.push(`/intake/${sessionData.sessionId}`);
    } catch {
      setError("Something went wrong — try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">
        For{" "}
        <span className="font-medium text-ink">{DEMO_RESIDENT.name}</span> at your
        address on file — describe what&apos;s going on and Morgan will pick it
        up from here.
      </p>

      {images.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {images.map((p, i) => (
            <div key={i} className="relative group">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={p.previewUrl}
                alt=""
                className="h-20 w-20 object-cover rounded-xl border border-line"
              />
              <button
                type="button"
                className="absolute -top-1 -right-1 h-6 w-6 rounded-full bg-ink text-surface text-xs font-bold opacity-90 hover:opacity-100"
                onClick={() => removeImage(i)}
                aria-label="Remove image"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <textarea
        className="w-full min-h-[120px] rounded-xl border border-line bg-surface px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-accent/30 resize-y"
        placeholder="e.g. The guest bath sink is draining slowly and there’s a bit of odor…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={loading}
      />

      <div className="flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink-muted hover:bg-surface-muted w-fit">
          Add photo
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            disabled={loading || images.length >= 8}
            onChange={(e) => void onPickFiles(e.target.files)}
          />
        </label>
        <button
          type="button"
          onClick={() => void startThread()}
          disabled={loading}
          className="rounded-xl bg-accent text-accent-foreground px-5 py-2.5 text-sm font-medium shadow-float hover:opacity-95 disabled:opacity-50 w-full sm:w-auto"
        >
          {loading ? "Starting…" : "Start conversation"}
        </button>
      </div>

      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
