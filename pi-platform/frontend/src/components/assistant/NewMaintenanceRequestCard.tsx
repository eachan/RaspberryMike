import { useState } from "react";
import { apiPost } from "../../api";
import type { MaintenanceJob } from "./maintenanceTypes";

const TRADES = ["Plumbing", "Electrical", "HVAC", "General"] as const;

type Props = {
  leaseHint: string;
  onCreated: (job: MaintenanceJob) => void;
};

export function NewMaintenanceRequestCard({ leaseHint, onCreated }: Props) {
  const [trade, setTrade] = useState<string>("General");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [urgency, setUrgency] = useState<"routine" | "soon" | "urgent">("routine");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    const t = title.trim();
    const d = description.trim();
    if (t.length < 3) {
      setError("Add a short title (what’s wrong).");
      return;
    }
    if (d.length < 8) {
      setError("Describe the issue in a bit more detail (at least 8 characters).");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const job = await apiPost<MaintenanceJob>("/maintenance/jobs", {
        trade,
        title: t,
        description: d,
        urgency,
      });
      onCreated(job);
      setTitle("");
      setDescription("");
      setUrgency("routine");
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        New work order at <span className="font-medium text-slate-900">{leaseHint || "your home"}</span>. Morgan assigns
        a preferred vendor profile and opens a dispatch case (same flow as AutoMike).
      </p>
      <label className="block text-sm text-slate-600">
        Trade
        <select
          className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-accent bg-white"
          value={trade}
          onChange={(e) => setTrade(e.target.value)}
          disabled={loading}
        >
          {TRADES.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm text-slate-600">
        Urgency
        <select
          className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-accent bg-white"
          value={urgency}
          onChange={(e) => setUrgency(e.target.value as typeof urgency)}
          disabled={loading}
        >
          <option value="routine">Routine</option>
          <option value="soon">Soon (1–2 business days)</option>
          <option value="urgent">Urgent (safety or loss risk)</option>
        </select>
      </label>
      <label className="block text-sm text-slate-600">
        Short title
        <input
          className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-accent"
          placeholder="e.g. Guest bath sink draining slowly"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          disabled={loading}
        />
      </label>
      <label className="block text-sm text-slate-600">
        Details
        <textarea
          className="mt-1 w-full min-h-[120px] rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-accent resize-y"
          placeholder="What you’ve noticed, when it started, any photos you added elsewhere, pets, gate codes…"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={loading}
        />
      </label>
      <button
        type="button"
        onClick={() => void submit()}
        disabled={loading}
        className="w-full rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white shadow hover:opacity-95 disabled:opacity-50"
      >
        {loading ? "Opening work order…" : "Open work order & dispatch"}
      </button>
      {error ? (
        <p className="text-sm text-rose-600" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
