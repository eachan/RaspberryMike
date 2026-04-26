import { useCallback, useEffect, useState } from "react";
import { apiGet } from "../../api";
import { NewMaintenanceRequestCard } from "./NewMaintenanceRequestCard";
import { OpenMaintenanceJobCard } from "./OpenMaintenanceJobCard";
import type { MaintenanceJob } from "./maintenanceTypes";

type Props = {
  leaseAddress: string;
};

export function MaintenanceDispatchSidebar({ leaseAddress }: Props) {
  const [jobs, setJobs] = useState<MaintenanceJob[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    apiGet<{ jobs: MaintenanceJob[] }>("/maintenance/jobs")
      .then((r) => {
        setJobs(r.jobs);
        setLoadError(null);
      })
      .catch((e) => setLoadError(String(e)));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const openJobs = jobs.filter((j) => j.status !== "completed");

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-lg font-semibold text-ink">Open maintenance jobs</h3>
        <p className="text-sm text-slate-600 mt-1">
          Track vendor assignment, visits, and feedback—modeled on the AutoMike resident dashboard.
        </p>
        {loadError ? (
          <p className="text-sm text-rose-600 mt-2" role="alert">
            {loadError}
          </p>
        ) : null}
        <div className="mt-4 space-y-4 max-h-[min(52vh,480px)] overflow-y-auto pr-1">
          {openJobs.length === 0 ? (
            <p className="text-sm text-slate-500 rounded-xl border border-dashed border-slate-200 bg-slate-50/80 px-4 py-6 text-center">
              No open work orders. Submit a new request below when something needs attention.
            </p>
          ) : (
            openJobs.map((job) => <OpenMaintenanceJobCard key={job.id} job={job} onJobUpdated={refresh} />)
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 sm:p-5 shadow-sm">
        <h3 className="text-lg font-semibold text-ink mb-1">New maintenance request</h3>
        <p className="text-sm text-slate-600 mb-4">
          Structured intake replaces the old single-field “concierge dispatch” box—same backend case numbering as before.
        </p>
        <NewMaintenanceRequestCard leaseHint={leaseAddress} onCreated={() => refresh()} />
      </div>
    </div>
  );
}
