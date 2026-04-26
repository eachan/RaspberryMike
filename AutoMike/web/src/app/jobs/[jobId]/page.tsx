import Link from "next/link";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";
import { eq } from "drizzle-orm";
import { db, runMigrations } from "@/lib/db";
import { dispatchJobs, intakeSessions } from "@/lib/db/schema";
import { getProperty } from "@/lib/properties";

type TimelineEntry = { at: string; label: string; detail: string };

export default async function JobPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  runMigrations();
  const { jobId } = await params;
  const job = db
    .select()
    .from(dispatchJobs)
    .where(eq(dispatchJobs.id, jobId))
    .get();
  if (!job) notFound();

  const session = db
    .select()
    .from(intakeSessions)
    .where(eq(intakeSessions.id, job.sessionId))
    .get();
  const property = session ? getProperty(session.propertyId) : undefined;

  let timeline: TimelineEntry[] = [];
  try {
    timeline = JSON.parse(job.timeline) as TimelineEntry[];
  } catch {
    timeline = [];
  }

  let parts: string[] = [];
  try {
    parts = JSON.parse(job.partsList ?? "[]") as string[];
  } catch {
    parts = [];
  }

  const start = new Date(job.scheduledStart);
  const end = new Date(job.scheduledEnd);

  return (
    <div className="min-h-screen flex flex-col bg-surface">
      <header className="border-b border-line">
        <div className="mx-auto max-w-3xl px-4 py-4 flex items-center justify-between">
          <Link href="/" className="text-sm text-accent hover:underline">
            ← Home
          </Link>
          {session ? (
            <Link
              href={`/intake/${session.id}`}
              className="text-sm text-ink-muted hover:text-ink"
            >
              Intake transcript
            </Link>
          ) : null}
        </div>
      </header>

      <main className="mx-auto max-w-3xl w-full px-4 py-10 space-y-8">
        <div>
          <p className="text-xs uppercase tracking-widest text-ink-muted">
            Repair tracking (demo)
          </p>
          <h1 className="font-display text-3xl mt-1 text-ink">{job.id}</h1>
          <p className="text-ink-muted text-sm mt-2">
            {property
              ? `${property.addressLine}, ${property.city}, ${property.state}`
              : "Property on file"}
          </p>
        </div>

        <section className="rounded-2xl border border-line bg-surface-muted/40 p-6 shadow-card space-y-4">
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center rounded-full bg-surface px-3 py-1 text-xs font-medium capitalize border border-line">
              {job.priority}
            </span>
            <span className="inline-flex items-center rounded-full bg-surface px-3 py-1 text-xs font-medium border border-line">
              {job.trade}
            </span>
            <span className="inline-flex items-center rounded-full bg-surface px-3 py-1 text-xs font-medium border border-line">
              {job.status.replace("_", " ")}
            </span>
          </div>

          <div className="grid sm:grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-ink-muted text-xs uppercase tracking-wide">
                Assigned provider
              </p>
              <p className="font-medium text-ink mt-1">{job.contractorName}</p>
              <a
                href={`tel:${job.contractorPhone.replace(/\D/g, "")}`}
                className="text-accent text-sm hover:underline"
              >
                {job.contractorPhone}
              </a>
            </div>
            <div>
              <p className="text-ink-muted text-xs uppercase tracking-wide">
                Scheduled window
              </p>
              <p className="font-medium text-ink mt-1">
                {start.toLocaleString()} – {end.toLocaleTimeString()}
              </p>
              <p className="text-xs text-ink-muted mt-1">
                Demo data — confirmation flows will connect to dispatch later.
              </p>
            </div>
          </div>
        </section>

        {parts.length > 0 ? (
          <section>
            <h2 className="font-display text-lg text-ink mb-3">
              Preliminary parts / materials
            </h2>
            <ul className="list-disc pl-5 text-sm text-ink-muted space-y-1">
              {parts.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </section>
        ) : null}

        <section>
          <h2 className="font-display text-lg text-ink mb-4">Timeline</h2>
          <ul className="space-y-5 border-l border-line pl-4 ml-1">
            {timeline.map((ev, i) => (
              <li key={i} className="relative -translate-x-[3px]">
                <span
                  className="absolute left-[-17px] top-1.5 h-2.5 w-2.5 rounded-full bg-accent ring-4 ring-surface"
                  aria-hidden
                />
                <time className="text-xs text-ink-muted">
                  {new Date(ev.at).toLocaleString()}
                </time>
                <p className="font-medium text-ink">{ev.label}</p>
                <p className="text-sm text-ink-muted mt-1">{ev.detail}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
