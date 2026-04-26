"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { DEMO_PROPERTIES } from "@/lib/properties";

export type IntakeFormDefaults = {
  propertyId: string;
  name: string;
  phone: string;
  email?: string;
};

export function StartIntakeForm({
  defaults,
}: {
  defaults?: IntakeFormDefaults;
}) {
  const router = useRouter();
  const [propertyId, setPropertyId] = useState(
    defaults?.propertyId ?? DEMO_PROPERTIES[0]?.id ?? ""
  );
  const [name, setName] = useState(defaults?.name ?? "");
  const [phone, setPhone] = useState(defaults?.phone ?? "");
  const [email, setEmail] = useState(defaults?.email ?? "");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          residentName: name,
          residentPhone: phone,
          residentEmail: email || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not start session");
        return;
      }
      router.push(`/intake/${data.sessionId}`);
    } catch {
      setError("Network error — try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <label className="block space-y-1.5">
        <span className="text-sm font-medium text-ink">Your property</span>
        <select
          className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-accent/30"
          value={propertyId}
          onChange={(e) => setPropertyId(e.target.value)}
          required
        >
          {DEMO_PROPERTIES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.addressLine}, {p.city}, {p.state} {p.zip}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1.5">
        <span className="text-sm font-medium text-ink">Full name</span>
        <input
          className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-accent/30"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          autoComplete="name"
          placeholder="Your name"
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-sm font-medium text-ink">Mobile phone</span>
        <input
          className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-accent/30"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          required
          autoComplete="tel"
          placeholder="(512) 555-0123"
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-sm font-medium text-ink">
          Email <span className="text-ink-muted font-normal">(optional)</span>
        </span>
        <input
          type="email"
          className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-accent/30"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          placeholder="you@email.com"
        />
      </label>

      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={loading}
        className="w-full rounded-xl bg-accent text-accent-foreground py-3 text-sm font-medium shadow-float hover:opacity-95 disabled:opacity-60 transition-opacity"
      >
        {loading ? "Starting…" : "Continue to chat"}
      </button>
    </form>
  );
}
