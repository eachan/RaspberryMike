import Image from "next/image";
import Link from "next/link";
import { NewMaintenanceRequestCard } from "@/components/NewMaintenanceRequestCard";
import { OpenMaintenanceJobCard } from "@/components/OpenMaintenanceJobCard";
import { RecentChatsPanel } from "@/components/RecentChatsPanel";
import { getDashboardOpenJobsForProperty } from "@/lib/mock-open-work-orders";
import { getProperty } from "@/lib/properties";
import { getRecentChatsForResident } from "@/lib/recent-chats";
import { DEMO_RESIDENT } from "@/lib/resident-demo";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const property = getProperty(DEMO_RESIDENT.propertyId);
  const address = property
    ? `${property.addressLine}, ${property.city}, ${property.state} ${property.zip}`
    : "4421 Maple Ridge Dr, Austin, TX 78731";

  const openJobs = getDashboardOpenJobsForProperty(DEMO_RESIDENT.propertyId);
  const recentChats = getRecentChatsForResident(
    DEMO_RESIDENT.propertyId,
    DEMO_RESIDENT.name,
    8
  );

  return (
    <div className="min-h-screen flex flex-col bg-surface">
      <header className="border-b border-line bg-surface/90 backdrop-blur-sm sticky top-0 z-10">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-ink-muted">
              Hazel Valley Homes
            </p>
            <h1 className="font-display text-lg sm:text-xl text-ink">
              Resident dashboard
            </h1>
          </div>
          <Link
            className="text-sm text-accent hover:underline underline-offset-4"
            href="/help"
          >
            Help
          </Link>
        </div>
      </header>

      <main className="flex-1 mx-auto max-w-6xl w-full px-4 sm:px-6 py-8 sm:py-10 space-y-10">
        {/* Logged-in resident */}
        <section className="rounded-2xl border border-line bg-surface-muted/50 shadow-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-5">
          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl ring-2 ring-line/80 shadow-sm">
            <Image
              src={DEMO_RESIDENT.photoUrl}
              alt={`${DEMO_RESIDENT.name}`}
              fill
              className="object-cover"
              sizes="80px"
              priority
            />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs uppercase tracking-widest text-ink-muted">
              Signed in
            </p>
            <h2 className="font-display text-2xl sm:text-3xl text-ink mt-0.5">
              {DEMO_RESIDENT.name}
            </h2>
            <p className="text-ink-muted text-sm mt-1">{address}</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-sm">
              <a
                href={`tel:${DEMO_RESIDENT.phone.replace(/\D/g, "")}`}
                className="text-accent hover:underline"
              >
                {DEMO_RESIDENT.phone}
              </a>
              <span className="text-ink-muted hidden sm:inline">·</span>
              <span className="text-ink-muted">{DEMO_RESIDENT.email}</span>
            </div>
          </div>
          <div className="sm:text-right text-sm text-ink-muted shrink-0">
            <p className="text-xs uppercase tracking-wide">Property ID</p>
            <p className="font-mono text-xs text-ink mt-1">
              {property?.salesforcePropertyId ?? "SF-PROP-008421"}
            </p>
          </div>
        </section>

        <div className="grid lg:grid-cols-3 gap-8 lg:gap-10 items-start">
          <section className="lg:col-span-2 space-y-4">
            <div className="flex items-end justify-between gap-4 flex-wrap">
              <div>
                <h3 className="font-display text-xl text-ink">
                  Open maintenance jobs
                </h3>
                <p className="text-sm text-ink-muted mt-1">
                  Active work orders for your home (demo routing + contractor
                  profiles).
                </p>
              </div>
            </div>
            <div className="grid gap-5 sm:grid-cols-1 xl:grid-cols-2">
              {openJobs.map((job) => (
                <OpenMaintenanceJobCard key={job.id} job={job} />
              ))}
            </div>
          </section>

          <section className="space-y-4 lg:sticky lg:top-24">
            <div className="rounded-2xl border border-line bg-surface shadow-card p-5 sm:p-6">
              <h3 className="font-display text-lg text-ink mb-1">
                New maintenance request
              </h3>
              <p className="text-sm text-ink-muted mb-4">
                Chat with <strong>Morgan</strong> — type what&apos;s going on or add
                a photo to open a new thread.
              </p>
              <NewMaintenanceRequestCard />
            </div>

            <div>
              <h3 className="font-display text-xl text-ink">Recent chats</h3>
              <p className="text-sm text-ink-muted mt-1">
                Your maintenance conversations for this address.
              </p>
            </div>
            <RecentChatsPanel
              chats={recentChats}
              propertyId={DEMO_RESIDENT.propertyId}
              residentName={DEMO_RESIDENT.name}
            />
          </section>
        </div>
      </main>

      <footer className="border-t border-line py-6 text-center text-xs text-ink-muted">
        Demo resident experience · OpenAI-powered · Local data under{" "}
        <code className="text-ink/80">.data/</code>
      </footer>
    </div>
  );
}
