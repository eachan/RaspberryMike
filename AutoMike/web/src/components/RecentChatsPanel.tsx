"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatRelativeTime, formatSessionStatus } from "@/lib/format-relative";
import {
  chatListPreview,
  type RecentChatRow,
} from "@/lib/recent-chats-preview";

type Props = {
  chats: RecentChatRow[];
  propertyId: string;
  residentName: string;
};

export function RecentChatsPanel({
  chats,
  propertyId,
  residentName,
}: Props) {
  const router = useRouter();
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const lastSummarizeBatch = useRef<string>("");

  const missingIdsKey = chats
    .filter((c) => !c.conversationSummary?.trim())
    .map((c) => c.id)
    .sort()
    .join(",");

  useEffect(() => {
    if (!missingIdsKey) {
      lastSummarizeBatch.current = "";
      return;
    }
    if (lastSummarizeBatch.current === missingIdsKey) return;
    lastSummarizeBatch.current = missingIdsKey;

    const missing = missingIdsKey.split(",").filter(Boolean);
    if (missing.length === 0) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/sessions/summarize-batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionIds: missing,
            propertyId,
            residentName,
          }),
        });
        const data = (await res.json()) as { updated?: string[] };
        if (
          !cancelled &&
          res.ok &&
          data.updated &&
          data.updated.length > 0
        ) {
          router.refresh();
        }
      } catch {
        lastSummarizeBatch.current = "";
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [missingIdsKey, propertyId, residentName, router]);

  const deleteChat = useCallback(
    async (id: string) => {
      if (
        !window.confirm(
          "Remove this conversation from your list? This cannot be undone (demo)."
        )
      ) {
        return;
      }
      setDeletingId(id);
      try {
        const res = await fetch(`/api/session/${id}`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ propertyId, residentName }),
        });
        if (res.ok) router.refresh();
      } finally {
        setDeletingId(null);
      }
    },
    [propertyId, residentName, router]
  );

  if (chats.length === 0) {
    return (
      <p className="p-4 text-sm text-ink-muted">
        No chats yet — use the form above to start one.
      </p>
    );
  }

  return (
    <div className="rounded-2xl border border-line bg-surface-muted/40 divide-y divide-line/80 overflow-hidden">
      {chats.map((c) => (
        <div
          key={c.id}
          className="flex items-stretch gap-0 hover:bg-surface-muted/80 transition-colors group"
        >
          <Link
            href={`/intake/${c.id}`}
            className="flex-1 min-w-0 p-4 block"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-medium text-ink line-clamp-3 leading-snug">
                {chatListPreview(c)}
              </p>
              <time
                className="text-xs text-ink-muted shrink-0 tabular-nums"
                dateTime={
                  c.updatedAt instanceof Date
                    ? c.updatedAt.toISOString()
                    : new Date(c.updatedAt).toISOString()
                }
              >
                {formatRelativeTime(
                  c.updatedAt instanceof Date
                    ? c.updatedAt
                    : new Date(c.updatedAt)
                )}
              </time>
            </div>
            <p className="text-xs text-ink-muted mt-2">
              {formatSessionStatus(c.status)}
            </p>
          </Link>
          <div className="flex items-center pr-2 shrink-0">
            <button
              type="button"
              className="p-2 rounded-lg text-ink-muted hover:text-danger hover:bg-danger/10 opacity-70 group-hover:opacity-100 transition-opacity disabled:opacity-40"
              aria-label="Delete conversation"
              disabled={deletingId === c.id}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                void deleteChat(c.id);
              }}
            >
              <TrashIcon />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function TrashIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
      <line x1="10" x2="10" y1="11" y2="17" />
      <line x1="14" x2="14" y1="11" y2="17" />
    </svg>
  );
}
