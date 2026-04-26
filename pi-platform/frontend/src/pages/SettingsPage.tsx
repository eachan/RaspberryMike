import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiGet, apiPost, apiPut, apiUploadLease } from "../api";

type ServiceStatus = { name: string; healthy: boolean; detail: string };
type SensorSnapshot = {
  pir_motion: boolean;
  temperature_c: number | null;
  water_temperature_c?: number | null;
  humidity_pct: number | null;
  pressure_hpa: number | null;
  mic_level_rms: number | null;
  mic_event_badges?: string[];
};

type StatusBoard = { services: ServiceStatus[]; sensors: SensorSnapshot };

type UtilityAccount = { provider: string; account_number: string; suspend_requested: boolean };

type PublicSettings = {
  lease: {
    address: string;
    resident_names: string;
    occupants_on_lease: number;
    rent_amount: number;
    pets_on_lease: string;
    renewal_date: string | null;
    occupancy_start_date: string | null;
    raw_document_name: string;
  };
  floorplan: {
    bedrooms: number;
    bathrooms: number;
    attached_garage: "yes" | "no";
    sqft: number;
    hvac_present: "yes" | "no";
    hvac_serial: string;
    morgan_room: string;
    hvac_room: string;
    smoke_room: string;
  };
  ai: { assistant_prompt: string; model: string };
  utilities: {
    electric: UtilityAccount;
    water: UtilityAccount;
    internet: UtilityAccount;
  };
  maintenance: {
    hvac_filter_interval_days: number;
    smoke_battery_interval_days: number;
    last_hvac_filter_change: string | null;
    last_smoke_battery_change: string | null;
  };
  hardware: { flow_sensor_enabled: boolean };
  contractor_case_seq: number;
};

function normalizeLeaseDates(lease: PublicSettings["lease"]): PublicSettings["lease"] {
  const rd = lease.renewal_date;
  const od = lease.occupancy_start_date;
  return {
    ...lease,
    renewal_date: rd ? String(rd).slice(0, 10) : null,
    occupancy_start_date: od ? String(od).slice(0, 10) : null,
  };
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="text-lg font-semibold text-ink">{title}</h3>
      <div className="mt-4 space-y-3">{children}</div>
    </div>
  );
}

export default function SettingsPage() {
  const [tab, setTab] = useState<"status" | "lease" | "floorplan" | "ai">("status");
  const [status, setStatus] = useState<StatusBoard | null>(null);
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [mask, setMask] = useState(false);
  const [leaseUploadError, setLeaseUploadError] = useState<string | null>(null);
  const [leaseUploadBusy, setLeaseUploadBusy] = useState(false);
  const leaseFileRef = useRef<HTMLInputElement>(null);
  const settingsRef = useRef<PublicSettings | null>(null);
  const [leaseDirty, setLeaseDirty] = useState(false);
  const [leaseSaveState, setLeaseSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [floorplanDirty, setFloorplanDirty] = useState(false);
  const [floorplanSaveState, setFloorplanSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [aiConfigDirty, setAiConfigDirty] = useState(false);
  const [aiConfigSaveState, setAiConfigSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const refreshFromServer = useCallback(() => {
    apiGet<PublicSettings>("/settings").then((s) =>
      setSettings({ ...s, lease: normalizeLeaseDates(s.lease) }),
    );
    apiGet<{ openai_api_key_set: boolean }>("/settings/secrets/masked").then((m) => setMask(m.openai_api_key_set));
  }, []);

  useEffect(() => {
    refreshFromServer();
  }, [refreshFromServer]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible") {
        if (!leaseDirty && !floorplanDirty && !aiConfigDirty) {
          refreshFromServer();
        }
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [refreshFromServer, leaseDirty, floorplanDirty, aiConfigDirty]);

  useEffect(() => {
    if (tab === "status") {
      apiGet<StatusBoard>("/status/services").then(setStatus);
    }
  }, [tab]);

  const roomOptions = useMemo(() => {
    if (!settings) return [];
    const fp = settings.floorplan;
    const opts: { id: string; label: string }[] = [
      { id: "living", label: "Living" },
      { id: "kitchen", label: "Kitchen" },
      { id: "hall", label: "Hall" },
      { id: "utility", label: "Utility" },
    ];
    for (let i = 0; i < fp.bedrooms; i += 1) {
      opts.push({ id: `bed${i + 1}`, label: `Bed ${i + 1}` });
    }
    for (let i = 0; i < fp.bathrooms; i += 1) {
      opts.push({ id: `bath${i + 1}`, label: `Bath ${i + 1}` });
    }
    if (fp.attached_garage === "yes") {
      opts.push({ id: "garage", label: "Garage" });
    }
    return opts;
  }, [settings]);

  settingsRef.current = settings;

  const patchLease = useCallback((patch: Partial<PublicSettings["lease"]>) => {
    setLeaseDirty(true);
    setLeaseSaveState("idle");
    setSettings((prev) => (prev ? { ...prev, lease: { ...prev.lease, ...patch } } : prev));
  }, []);

  const persistLease = useCallback(async (lease: PublicSettings["lease"]) => {
    const saved = await apiPut<PublicSettings>("/settings", { lease });
    setSettings({ ...saved, lease: normalizeLeaseDates(saved.lease) });
  }, []);

  const leaseSig = useMemo(() => (settings ? JSON.stringify(settings.lease) : ""), [settings]);

  useEffect(() => {
    if (!leaseDirty || !settings) return;
    const t = window.setTimeout(() => {
      void (async () => {
        const lease = settingsRef.current?.lease;
        if (!lease) return;
        setLeaseSaveState("saving");
        try {
          await persistLease(lease);
          setLeaseSaveState("saved");
          setLeaseDirty(false);
        } catch {
          setLeaseSaveState("error");
        }
      })();
    }, 1200);
    return () => window.clearTimeout(t);
  }, [leaseDirty, leaseSig, persistLease, settings]);

  const patchHomePrefs = useCallback(
    (patch: {
      floorplan?: Partial<PublicSettings["floorplan"]>;
      hardware?: Partial<PublicSettings["hardware"]>;
      maintenance?: Partial<PublicSettings["maintenance"]>;
    }) => {
      setFloorplanDirty(true);
      setFloorplanSaveState("idle");
      setSettings((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          floorplan: patch.floorplan ? { ...prev.floorplan, ...patch.floorplan } : prev.floorplan,
          hardware: patch.hardware ? { ...prev.hardware, ...patch.hardware } : prev.hardware,
          maintenance: patch.maintenance ? { ...prev.maintenance, ...patch.maintenance } : prev.maintenance,
        };
      });
    },
    [],
  );

  const homePrefsSig = useMemo(
    () =>
      settings
        ? JSON.stringify({
            floorplan: settings.floorplan,
            hardware: settings.hardware,
            maintenance: settings.maintenance,
          })
        : "",
    [settings],
  );

  const persistHomePrefs = useCallback(async () => {
    const s = settingsRef.current;
    if (!s) return;
    const saved = await apiPut<PublicSettings>("/settings", {
      floorplan: s.floorplan,
      hardware: s.hardware,
      maintenance: s.maintenance,
    });
    setSettings({ ...saved, lease: normalizeLeaseDates(saved.lease) });
  }, []);

  useEffect(() => {
    if (!floorplanDirty || !settings) return;
    const t = window.setTimeout(() => {
      void (async () => {
        setFloorplanSaveState("saving");
        try {
          await persistHomePrefs();
          setFloorplanSaveState("saved");
          setFloorplanDirty(false);
        } catch {
          setFloorplanSaveState("error");
        }
      })();
    }, 1200);
    return () => window.clearTimeout(t);
  }, [floorplanDirty, homePrefsSig, persistHomePrefs, settings]);

  const patchAIConfig = useCallback((patch: Partial<PublicSettings["ai"]>) => {
    setAiConfigDirty(true);
    setAiConfigSaveState("idle");
    setSettings((prev) => (prev ? { ...prev, ai: { ...prev.ai, ...patch } } : prev));
  }, []);

  const aiConfigSig = useMemo(() => (settings ? JSON.stringify(settings.ai) : ""), [settings]);

  const persistAIConfig = useCallback(async () => {
    const s = settingsRef.current;
    if (!s) return;
    const saved = await apiPut<PublicSettings>("/settings", { ai: s.ai });
    setSettings({ ...saved, lease: normalizeLeaseDates(saved.lease) });
  }, []);

  useEffect(() => {
    if (!aiConfigDirty || !settings) return;
    const t = window.setTimeout(() => {
      void (async () => {
        setAiConfigSaveState("saving");
        try {
          await persistAIConfig();
          setAiConfigSaveState("saved");
          setAiConfigDirty(false);
        } catch {
          setAiConfigSaveState("error");
        }
      })();
    }, 1200);
    return () => window.clearTimeout(t);
  }, [aiConfigDirty, aiConfigSig, persistAIConfig, settings]);

  const saveSettings = async (patch: Partial<PublicSettings>) => {
    const saved = await apiPut<PublicSettings>("/settings", patch);
    setSettings({ ...saved, lease: normalizeLeaseDates(saved.lease) });
  };

  const saveAISection = async () => {
    if (!settings) return;
    setAiConfigSaveState("saving");
    try {
      if (apiKey.trim()) {
        await apiPut("/settings/secrets", { openai_api_key: apiKey.trim() });
        setApiKey("");
      }
      await saveSettings({ ai: settings.ai });
      setAiConfigSaveState("saved");
      setAiConfigDirty(false);
      const m = await apiGet<{ openai_api_key_set: boolean }>("/settings/secrets/masked");
      setMask(m.openai_api_key_set);
    } catch {
      setAiConfigSaveState("error");
    }
  };

  const uploadLease = async (file: File | null) => {
    if (!file) return;
    setLeaseUploadError(null);
    setLeaseUploadBusy(true);
    try {
      const saved = await apiUploadLease(file);
      setSettings({ ...(saved as PublicSettings), lease: normalizeLeaseDates((saved as PublicSettings).lease) });
      setLeaseDirty(false);
      setLeaseSaveState("idle");
    } catch (e) {
      setLeaseUploadError(e instanceof Error ? e.message : String(e));
    } finally {
      setLeaseUploadBusy(false);
      if (leaseFileRef.current) leaseFileRef.current.value = "";
    }
  };

  const restart = async (unit: string) => {
    await apiPost(`/services/${unit}/restart`);
    const refreshed = await apiGet<StatusBoard>("/status/services");
    setStatus(refreshed);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {(["status", "lease", "floorplan", "ai"] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-full px-4 py-2 text-sm font-medium ${
              tab === key ? "bg-ink text-white shadow" : "bg-white text-slate-600 border border-slate-200"
            }`}
          >
            {key === "status" && "Status"}
            {key === "lease" && "Lease"}
            {key === "floorplan" && "Floorplan"}
            {key === "ai" && "AI"}
          </button>
        ))}
      </div>

      {tab === "status" && status && (
        <div className="space-y-4">
          <Section title="Services">
            {status.services.map((svc) => (
              <div
                key={svc.name}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 px-3 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-slate-900">{svc.name}</p>
                  <p className="text-sm text-slate-600 break-words">{svc.detail}</p>
                </div>
                {svc.name === "Microphone worker" && (status.sensors.mic_event_badges?.length ?? 0) > 0 ? (
                  <div className="flex max-w-full flex-wrap justify-end gap-1.5">
                    {(status.sensors.mic_event_badges ?? []).map((b) => (
                      <span
                        key={b}
                        className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-950"
                      >
                        {b}
                      </span>
                    ))}
                  </div>
                ) : null}
                <span
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                    svc.healthy ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"
                  }`}
                >
                  {svc.healthy ? "Healthy" : "Issue"}
                </span>
              </div>
            ))}
            <button
              type="button"
              onClick={() => restart("morgan-web.service")}
              className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white shadow"
            >
              Restart Morgan web service
            </button>
          </Section>
          <Section title="Live sensors">
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-slate-100 px-3 py-3">
                <p className="text-xs uppercase tracking-wide text-slate-500">PIR motion</p>
                <p className="text-2xl font-semibold">{status.sensors.pir_motion ? "Motion" : "Still"}</p>
              </div>
              <div className="rounded-xl border border-slate-100 px-3 py-3">
                <p className="text-xs uppercase tracking-wide text-slate-500">Air temp (BME280)</p>
                <p className="text-2xl font-semibold">
                  {status.sensors.temperature_c !== null ? `${status.sensors.temperature_c.toFixed(1)}°C` : "—"}
                </p>
              </div>
              <div className="rounded-xl border border-slate-100 px-3 py-3">
                <p className="text-xs uppercase tracking-wide text-slate-500">Water / probe (DS18B20)</p>
                <p className="text-2xl font-semibold">
                  {status.sensors.water_temperature_c != null
                    ? `${status.sensors.water_temperature_c.toFixed(1)}°C`
                    : "—"}
                </p>
              </div>
              <div className="rounded-xl border border-slate-100 px-3 py-3">
                <p className="text-xs uppercase tracking-wide text-slate-500">Humidity</p>
                <p className="text-2xl font-semibold">
                  {status.sensors.humidity_pct !== null ? `${status.sensors.humidity_pct.toFixed(1)}%` : "—"}
                </p>
              </div>
              <div className="rounded-xl border border-slate-100 px-3 py-3">
                <p className="text-xs uppercase tracking-wide text-slate-500">Mic RMS</p>
                <p className="text-2xl font-semibold">
                  {status.sensors.mic_level_rms !== null ? status.sensors.mic_level_rms.toFixed(4) : "—"}
                </p>
              </div>
            </div>
          </Section>
        </div>
      )}

      {tab === "lease" && settings && (
        <div className="space-y-4">
          <Section title="Lease document">
            <input
              ref={leaseFileRef}
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              disabled={leaseUploadBusy}
              onChange={(e) => uploadLease(e.target.files?.[0] || null)}
              className="text-sm"
            />
            <p className="text-sm text-slate-600">
              Upload a PDF or DOCX. Morgan extracts address, tenants, rent, pets, dates, and fills the fields below.
              You need an OpenAI API key (Settings → AI). Text-based files work best; scanned PDFs may extract little
              text unless you OCR or export to Word.
            </p>
            {leaseUploadBusy ? <p className="text-sm text-slate-500 mt-2">Reading and parsing document…</p> : null}
            {leaseUploadError ? (
              <p className="text-sm text-rose-600 mt-2 whitespace-pre-wrap" role="alert">
                {leaseUploadError}
              </p>
            ) : null}
          </Section>
          <Section title="Lease fields">
            <label className="block text-sm text-slate-600">
              Address
              <input
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.lease.address}
                onChange={(e) => patchLease({ address: e.target.value })}
              />
            </label>
            <label className="block text-sm text-slate-600">
              Residents
              <input
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.lease.resident_names}
                onChange={(e) => patchLease({ resident_names: e.target.value })}
              />
            </label>
            <label className="block text-sm text-slate-600">
              Pets
              <input
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.lease.pets_on_lease}
                onChange={(e) => patchLease({ pets_on_lease: e.target.value })}
              />
            </label>
            <label className="block text-sm text-slate-600">
              Document name
              <input
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.lease.raw_document_name}
                onChange={(e) => patchLease({ raw_document_name: e.target.value })}
              />
            </label>
            <label className="block text-sm text-slate-600">
              Occupants on lease
              <input
                type="number"
                min={1}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.lease.occupants_on_lease}
                onChange={(e) => patchLease({ occupants_on_lease: Number(e.target.value) })}
              />
            </label>
            <label className="block text-sm text-slate-600">
              Monthly rent
              <input
                type="number"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.lease.rent_amount}
                onChange={(e) => patchLease({ rent_amount: Number(e.target.value) })}
              />
            </label>
            <label className="block text-sm text-slate-600">
              Renewal date
              <input
                type="date"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.lease.renewal_date || ""}
                onChange={(e) => patchLease({ renewal_date: e.target.value || null })}
              />
            </label>
            <label className="block text-sm text-slate-600">
              Occupancy since (optional)
              <input
                type="date"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.lease.occupancy_start_date || ""}
                onChange={(e) => patchLease({ occupancy_start_date: e.target.value || null })}
              />
              <span className="mt-1 block text-xs text-slate-500">
                Used for maintenance turnover likelihood. Leave blank to estimate from your profile.
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={async () => {
                  setLeaseSaveState("saving");
                  try {
                    await persistLease(settings.lease);
                    setLeaseSaveState("saved");
                    setLeaseDirty(false);
                  } catch {
                    setLeaseSaveState("error");
                  }
                }}
                className="rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white shadow"
              >
                Save lease fields now
              </button>
              {leaseSaveState === "saving" ? (
                <span className="text-sm text-slate-500">Saving…</span>
              ) : null}
              {leaseSaveState === "saved" ? (
                <span className="text-sm text-emerald-700">Saved to device</span>
              ) : null}
              {leaseSaveState === "error" ? (
                <span className="text-sm text-rose-600">Save failed — check connection</span>
              ) : null}
            </div>
            <p className="text-xs text-slate-500">
              Edits are written to the Pi database after a short pause and survive reboots and deploys (deploy never
              replaces your SQLite file).
            </p>
          </Section>
        </div>
      )}

      {tab === "floorplan" && settings && (
        <Section title="Floorplan parameters">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-sm text-slate-600">
              Bedrooms
              <select
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.floorplan.bedrooms}
                onChange={(e) => patchHomePrefs({ floorplan: { bedrooms: Number(e.target.value) } })}
              >
                {Array.from({ length: 9 }).map((_, i) => (
                  <option key={i} value={i}>
                    {i}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-slate-600">
              Bathrooms
              <select
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.floorplan.bathrooms}
                onChange={(e) => patchHomePrefs({ floorplan: { bathrooms: Number(e.target.value) } })}
              >
                {Array.from({ length: 7 }).map((_, i) => (
                  <option key={i} value={i}>
                    {i}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-slate-600">
              Attached garage
              <select
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.floorplan.attached_garage}
                onChange={(e) =>
                  patchHomePrefs({ floorplan: { attached_garage: e.target.value as "yes" | "no" } })
                }
              >
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </select>
            </label>
            <label className="text-sm text-slate-600">
              Square feet
              <input
                type="number"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.floorplan.sqft}
                onChange={(e) => patchHomePrefs({ floorplan: { sqft: Number(e.target.value) } })}
              />
            </label>
            <label className="text-sm text-slate-600">
              HVAC present
              <select
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.floorplan.hvac_present}
                onChange={(e) =>
                  patchHomePrefs({ floorplan: { hvac_present: e.target.value as "yes" | "no" } })
                }
              >
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </label>
            <label className="text-sm text-slate-600">
              HVAC serial
              <input
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.floorplan.hvac_serial}
                onChange={(e) => patchHomePrefs({ floorplan: { hvac_serial: e.target.value } })}
              />
            </label>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="text-sm text-slate-600">
              Morgan device room
              <select
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.floorplan.morgan_room}
                onChange={(e) => patchHomePrefs({ floorplan: { morgan_room: e.target.value } })}
              >
                {roomOptions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-slate-600">
              HVAC room
              <select
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.floorplan.hvac_room}
                onChange={(e) => patchHomePrefs({ floorplan: { hvac_room: e.target.value } })}
              >
                {roomOptions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-slate-600">
              Smoke alarms room
              <select
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.floorplan.smoke_room}
                onChange={(e) => patchHomePrefs({ floorplan: { smoke_room: e.target.value } })}
              >
                {roomOptions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={settings.hardware.flow_sensor_enabled}
              onChange={(e) => patchHomePrefs({ hardware: { flow_sensor_enabled: e.target.checked } })}
            />
            Flow meter installed (utilities water status uses 12h activity)
          </label>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-sm text-slate-600">
              HVAC filter interval (days)
              <input
                type="number"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.maintenance.hvac_filter_interval_days}
                onChange={(e) =>
                  patchHomePrefs({ maintenance: { hvac_filter_interval_days: Number(e.target.value) } })
                }
              />
            </label>
            <label className="text-sm text-slate-600">
              Smoke battery interval (days)
              <input
                type="number"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.maintenance.smoke_battery_interval_days}
                onChange={(e) =>
                  patchHomePrefs({ maintenance: { smoke_battery_interval_days: Number(e.target.value) } })
                }
              />
            </label>
            <label className="text-sm text-slate-600">
              Last HVAC filter change
              <input
                type="datetime-local"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.maintenance.last_hvac_filter_change?.slice(0, 16) || ""}
                onChange={(e) =>
                  patchHomePrefs({
                    maintenance: {
                      last_hvac_filter_change: e.target.value ? `${e.target.value}:00` : null,
                    },
                  })
                }
              />
            </label>
            <label className="text-sm text-slate-600">
              Last smoke battery change
              <input
                type="datetime-local"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                value={settings.maintenance.last_smoke_battery_change?.slice(0, 16) || ""}
                onChange={(e) =>
                  patchHomePrefs({
                    maintenance: {
                      last_smoke_battery_change: e.target.value ? `${e.target.value}:00` : null,
                    },
                  })
                }
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={async () => {
                setFloorplanSaveState("saving");
                try {
                  await persistHomePrefs();
                  setFloorplanSaveState("saved");
                  setFloorplanDirty(false);
                } catch {
                  setFloorplanSaveState("error");
                }
              }}
              className="rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white shadow"
            >
              Save floorplan &amp; maintenance now
            </button>
            {floorplanSaveState === "saving" ? (
              <span className="text-sm text-slate-500">Saving…</span>
            ) : null}
            {floorplanSaveState === "saved" ? (
              <span className="text-sm text-emerald-700">Saved to device</span>
            ) : null}
            {floorplanSaveState === "error" ? (
              <span className="text-sm text-rose-600">Save failed</span>
            ) : null}
          </div>
          <p className="text-xs text-slate-500">
            Changes auto-save to the Pi after a short pause (same SQLite DB as lease and utilities).
          </p>
        </Section>
      )}

      {tab === "ai" && settings && (
        <Section title="AI configuration">
          <p className="text-sm text-slate-600">
            OpenAI key: {mask ? "saved on the Pi (SQLite)" : "not configured yet"}. Enter a new key only to replace it;
            leave blank to keep the stored key and only update prompt/model.
          </p>
          <label className="block text-sm text-slate-600">
            OpenAI API key
            <input
              type="password"
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              placeholder={mask ? "•••••••• (unchanged if left blank)" : "sk-..."}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
          </label>
          <label className="block text-sm text-slate-600">
            Assistant prompt
            <textarea
              className="mt-1 min-h-[140px] w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              value={settings.ai.assistant_prompt}
              onChange={(e) => patchAIConfig({ assistant_prompt: e.target.value })}
            />
          </label>
          <label className="block text-sm text-slate-600">
            Model name
            <input
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              value={settings.ai.model}
              onChange={(e) => patchAIConfig({ model: e.target.value })}
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={saveAISection}
              className="rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white shadow"
            >
              Save API key &amp; sync AI settings
            </button>
            {aiConfigSaveState === "saving" ? (
              <span className="text-sm text-slate-500">Saving…</span>
            ) : null}
            {aiConfigSaveState === "saved" ? (
              <span className="text-sm text-emerald-700">Saved to device</span>
            ) : null}
            {aiConfigSaveState === "error" ? (
              <span className="text-sm text-rose-600">Save failed</span>
            ) : null}
          </div>
          <p className="text-xs text-slate-500">
            Prompt and model auto-save after you pause typing. Use the button when you enter a new API key (keys are not
            auto-submitted).
          </p>
        </Section>
      )}
    </div>
  );
}
