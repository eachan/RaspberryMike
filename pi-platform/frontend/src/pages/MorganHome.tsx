import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MaintenanceDispatchSidebar } from "../components/assistant/MaintenanceDispatchSidebar";
import { apiGet, apiPost, apiPut } from "../api";

type TabKey = "home" | "assistant" | "lease" | "maintenance" | "utilities";

type Floorplan = {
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

type LeaseDashboard = {
  rent_ok: boolean;
  rent_total: number;
  rent_note: string;
  occupied_green: boolean;
  occupied_note: string;
  occupants_estimated: number;
  occupants_lease: number;
  pets_ok: boolean;
  pets_note: string;
  renewal_label: string;
  renewal_state: "red" | "yellow" | "green";
};

type MaintenanceTask = {
  id: string;
  title: string;
  due: string | null;
  severity: "info" | "warn" | "alert";
  category: string;
};

type MaintenanceRisk = {
  id: string;
  title: string;
  detail: string;
  severity: "info" | "warn" | "alert";
  chance_pct: number;
};

type CostBand = { low: number; mid: number; high: number; currency: string };

type MaintenanceCostsPayload = {
  bands: Record<string, CostBand>;
  turn_likelihood_pct?: number;
  last_turn_date?: string | null;
  resident_years?: number;
  residency_estimated?: boolean;
  turnover_note?: string;
};

type MaintenanceSummary = {
  tasks: MaintenanceTask[];
  risks: MaintenanceRisk[];
  costs: MaintenanceCostsPayload;
  air_temperature_c?: number | null;
  water_temperature_c?: number | null;
  air_temperature_status?: string;
  water_temperature_status?: string;
};

function formatTaskDue(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

type UtilitiesDashboard = {
  electric_on: boolean;
  water_on: boolean;
  internet_connected: boolean;
  public_ip: string | null;
};

type UtilityAccount = { provider: string; account_number: string; suspend_requested: boolean };

type PublicSettings = {
  lease: Record<string, unknown>;
  floorplan: Floorplan;
  utilities: {
    electric: UtilityAccount;
    water: UtilityAccount;
    internet: UtilityAccount;
  };
};

type UtilityKind = keyof PublicSettings["utilities"];

type ChatMessage = { role: "user" | "assistant"; content: string };

function TabButton({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-4 py-2 text-sm font-medium transition ${
        active ? "bg-ink text-white shadow" : "bg-white text-slate-600 border border-slate-200"
      }`}
    >
      {label}
    </button>
  );
}

function Badge({ tone, children }: { tone: "green" | "yellow" | "red" | "slate"; children: string }) {
  const map = {
    green: "bg-emerald-50 text-emerald-800 border-emerald-100",
    yellow: "bg-amber-50 text-amber-900 border-amber-100",
    red: "bg-rose-50 text-rose-800 border-rose-100",
    slate: "bg-slate-50 text-slate-700 border-slate-200",
  } as const;
  return (
    <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${map[tone]}`}>
      {children}
    </span>
  );
}

function buildRooms(fp: Floorplan) {
  const rooms: { id: string; label: string; x: number; y: number; w: number; h: number }[] = [];
  rooms.push({ id: "living", label: "Living", x: 40, y: 120, w: 220, h: 160 });
  rooms.push({ id: "kitchen", label: "Kitchen", x: 280, y: 120, w: 180, h: 120 });
  let bx = 40;
  for (let i = 0; i < fp.bedrooms; i += 1) {
    rooms.push({ id: `bed${i + 1}`, label: `Bed ${i + 1}`, x: bx, y: 300, w: 140, h: 120 });
    bx += 150;
  }
  rooms.push({ id: "hall", label: "Hall", x: 280, y: 260, w: 120, h: 80 });
  rooms.push({ id: "utility", label: "Utility", x: 420, y: 260, w: 120, h: 120 });
  let by = 40;
  for (let i = 0; i < fp.bathrooms; i += 1) {
    rooms.push({ id: `bath${i + 1}`, label: `Bath ${i + 1}`, x: 480, y: by, w: 100, h: 90 });
    by += 100;
  }
  if (fp.attached_garage === "yes") {
    rooms.push({ id: "garage", label: "Garage", x: 40, y: 20, w: 160, h: 80 });
  }
  return rooms;
}

function FloorplanCanvas({ fp, address }: { fp: Floorplan; address: string }) {
  const rooms = useMemo(() => buildRooms(fp), [fp]);
  const markers = [
    { id: fp.morgan_room, label: "Morgan", color: "#0ea5e9" },
    { id: fp.hvac_room, label: "HVAC", color: "#f97316" },
    { id: fp.smoke_room, label: "Smoke", color: "#ef4444" },
  ];
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-wide text-slate-500">Floorplan</p>
          <h3 className="text-lg font-semibold text-ink">{address || "Your home"}</h3>
        </div>
        <p className="text-sm text-slate-500">{fp.sqft.toLocaleString()} sqft</p>
      </div>
      <svg viewBox="0 0 620 460" className="w-full rounded-xl bg-slate-50 ring-1 ring-slate-100">
        {rooms.map((room) => (
          <g key={room.id}>
            <rect
              x={room.x}
              y={room.y}
              width={room.w}
              height={room.h}
              rx={12}
              fill="#ffffff"
              stroke="#cbd5f5"
              strokeWidth="2"
            />
            <text x={room.x + 12} y={room.y + 28} className="fill-slate-700 text-[14px] font-semibold">
              {room.label}
            </text>
          </g>
        ))}
        {markers.map((marker) => {
          const room = rooms.find((r) => r.id === marker.id);
          if (!room) return null;
          const cx = room.x + room.w - 26;
          const cy = room.y + room.h - 26;
          return (
            <g key={marker.label}>
              <circle cx={cx} cy={cy} r={14} fill={marker.color} opacity="0.9" />
              <text x={cx - 18} y={cy + 34} className="fill-slate-700 text-[11px] font-semibold">
                {marker.label}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="mt-4 flex flex-wrap gap-3 text-xs text-slate-600">
        <span className="inline-flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-accent" /> Morgan assistant
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-orange-500" /> HVAC
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-rose-500" /> Smoke alarms
        </span>
      </div>
    </div>
  );
}

export default function MorganHome() {
  const [tab, setTab] = useState<TabKey>("home");
  const [floorplan, setFloorplan] = useState<Floorplan | null>(null);
  const [address, setAddress] = useState("");
  const [leaseBoard, setLeaseBoard] = useState<LeaseDashboard | null>(null);
  const [maint, setMaint] = useState<MaintenanceSummary | null>(null);
  const [utilsBoard, setUtilsBoard] = useState<UtilitiesDashboard | null>(null);
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const settingsRef = useRef<PublicSettings | null>(null);
  const [utilitiesDirty, setUtilitiesDirty] = useState(false);
  const [utilitiesSaveState, setUtilitiesSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content:
        "Hi, I’m Morgan. Ask for weather tips, recipes, cleaning help, or home maintenance triage—like a voice assistant, but here in chat. Say “Hey Morgan” out loud if the mic is enabled on your Pi.",
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiGet<{ floorplan: Floorplan; lease_address: string }>("/floorplan/view").then((res) => {
      setFloorplan(res.floorplan);
      setAddress(res.lease_address);
    });
  }, []);

  const refreshSettings = useCallback(() => {
    apiGet<PublicSettings>("/settings").then(setSettings);
  }, []);

  settingsRef.current = settings;

  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible" && !utilitiesDirty) {
        refreshSettings();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [refreshSettings, utilitiesDirty]);

  useEffect(() => {
    if (tab === "lease") {
      apiGet<LeaseDashboard>("/lease/dashboard").then(setLeaseBoard);
    }
    if (tab === "maintenance") {
      apiGet<MaintenanceSummary>("/maintenance/summary").then(setMaint);
    }
    if (tab === "utilities") {
      apiGet<UtilitiesDashboard>("/utilities/dashboard").then(setUtilsBoard);
    }
  }, [tab]);

  useEffect(() => {
    if (tab === "utilities" && !settings) {
      refreshSettings();
    }
  }, [tab, settings, refreshSettings]);

  const utilitiesSig = useMemo(() => (settings ? JSON.stringify(settings.utilities) : ""), [settings]);

  const persistUtilities = useCallback(async (utilities: PublicSettings["utilities"]) => {
    const saved = await apiPut<PublicSettings>("/settings", { utilities });
    setSettings(saved);
  }, []);

  useEffect(() => {
    if (!utilitiesDirty || !settings) return;
    const t = window.setTimeout(() => {
      void (async () => {
        const u = settingsRef.current?.utilities;
        if (!u) return;
        setUtilitiesSaveState("saving");
        try {
          await persistUtilities(u);
          setUtilitiesSaveState("saved");
          setUtilitiesDirty(false);
        } catch {
          setUtilitiesSaveState("error");
        }
      })();
    }, 1200);
    return () => window.clearTimeout(t);
  }, [utilitiesDirty, utilitiesSig, persistUtilities, settings]);

  const patchUtility = useCallback((key: UtilityKind, patch: Partial<UtilityAccount>) => {
    setUtilitiesDirty(true);
    setUtilitiesSaveState("idle");
    setSettings((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        utilities: {
          ...prev.utilities,
          [key]: { ...prev.utilities[key], ...patch },
        },
      };
    });
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      apiGet<{ wake_transcript: string | null; assistant_reply: string | null }>("/voice/last").then((v) => {
        if (v.wake_transcript) {
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.role === "user" && last.content === v.wake_transcript) {
              return prev;
            }
            const next = [...prev, { role: "user" as const, content: v.wake_transcript }];
            if (v.assistant_reply) {
              next.push({ role: "assistant", content: v.assistant_reply });
            }
            return next;
          });
        }
      });
    }, 2500);
    return () => clearInterval(id);
  }, []);

  const sendChat = async () => {
    if (!input.trim()) return;
    const next = [...messages, { role: "user" as const, content: input.trim() }];
    setMessages(next);
    setInput("");
    setBusy(true);
    try {
      const res = await apiPost<{ reply: string }>("/chat", {
        messages: next.map((m) => ({ role: m.role, content: m.content })),
      });
      setMessages([...next, { role: "assistant", content: res.reply }]);
    } catch (err) {
      setMessages([
        ...next,
        { role: "assistant", content: `Sorry, I could not reach the assistant (${String(err)})` },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const saveUtilities = async () => {
    if (!settings) return;
    setUtilitiesSaveState("saving");
    try {
      await persistUtilities(settings.utilities);
      setUtilitiesSaveState("saved");
      setUtilitiesDirty(false);
    } catch {
      setUtilitiesSaveState("error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <TabButton active={tab === "home"} label="Home" onClick={() => setTab("home")} />
        <TabButton active={tab === "assistant"} label="Assistant" onClick={() => setTab("assistant")} />
        <TabButton active={tab === "lease"} label="Lease" onClick={() => setTab("lease")} />
        <TabButton active={tab === "maintenance"} label="Maintenance" onClick={() => setTab("maintenance")} />
        <TabButton active={tab === "utilities"} label="Utilities" onClick={() => setTab("utilities")} />
      </div>

      {tab === "home" && floorplan && <FloorplanCanvas fp={floorplan} address={address} />}

      {tab === "assistant" && (
        <div className="flex flex-col xl:flex-row gap-6 items-start">
          <div className="min-w-0 flex-1 w-full rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-4 flex items-center justify-between gap-2 flex-wrap">
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-500">Assistant</p>
                <h3 className="text-lg font-semibold text-ink">Chat with Morgan</h3>
              </div>
              <Badge tone="slate">Wake phrase: “Hey Morgan”</Badge>
            </div>
            <div className="h-[420px] space-y-3 overflow-y-auto rounded-xl bg-slate-50 p-4">
              {messages.map((m, idx) => (
                <div
                  key={`${idx}-${m.content.slice(0, 12)}`}
                  className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm ${
                    m.role === "assistant" ? "bg-white text-slate-800" : "ml-auto bg-accent text-white"
                  }`}
                >
                  {m.content}
                </div>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <textarea
                className="min-h-[90px] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-accent"
                placeholder="Weather, recipes, cleaning, guests, pets, or safe DIY steps for leaks, breakers, HVAC filters…"
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
              <button
                type="button"
                disabled={busy}
                onClick={sendChat}
                className="self-end rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-white shadow disabled:opacity-50"
              >
                {busy ? "Sending" : "Send"}
              </button>
            </div>
          </div>
          <aside className="w-full xl:w-[430px] shrink-0 xl:sticky xl:top-4">
            <MaintenanceDispatchSidebar leaseAddress={address} />
          </aside>
        </div>
      )}

      {tab === "lease" && leaseBoard && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-ink">Rent</h3>
              <Badge tone={leaseBoard.rent_ok ? "green" : "red"}>{leaseBoard.rent_ok ? "Current" : "Review"}</Badge>
            </div>
            <p className="mt-2 text-3xl font-semibold text-ink">${leaseBoard.rent_total.toFixed(2)}</p>
            <p className="text-sm text-slate-600">{leaseBoard.rent_note}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-ink">Occupied (24h)</h3>
              <Badge tone={leaseBoard.occupied_green ? "green" : "red"}>
                {leaseBoard.occupied_green ? "Motion seen" : "No motion"}
              </Badge>
            </div>
            <p className="mt-2 text-sm text-slate-600">{leaseBoard.occupied_note}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-ink">Occupants</h3>
              <Badge tone={leaseBoard.occupants_estimated === leaseBoard.occupants_lease ? "green" : "yellow"}>
                Est. {leaseBoard.occupants_estimated} / Lease {leaseBoard.occupants_lease}
              </Badge>
            </div>
            <p className="text-sm text-slate-600">PIR occupancy proxy for the last day.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-ink">Pets</h3>
              <Badge tone={leaseBoard.pets_ok ? "green" : "red"}>{leaseBoard.pets_ok ? "Aligned" : "Review"}</Badge>
            </div>
            <p className="mt-2 text-sm text-slate-600">{leaseBoard.pets_note}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:col-span-2">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-ink">Renewal</h3>
              <Badge
                tone={
                  leaseBoard.renewal_state === "green"
                    ? "green"
                    : leaseBoard.renewal_state === "yellow"
                      ? "yellow"
                      : "red"
                }
              >
                {leaseBoard.renewal_state.toUpperCase()}
              </Badge>
            </div>
            <p className="mt-2 text-sm text-slate-600">{leaseBoard.renewal_label}</p>
          </div>
        </div>
      )}

      {tab === "maintenance" && maint && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-lg font-semibold text-ink">Maintenance tasks</h3>
            <p className="mt-1 text-sm text-slate-600">
              Proactive items from your saved maintenance schedule plus recurring home-care reminders.
            </p>
            <div className="mt-4 space-y-2 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Temperature status</p>
              <p className="text-sm text-slate-800">{maint.air_temperature_status ?? "—"}</p>
              <p className="text-sm text-slate-800">{maint.water_temperature_status ?? "—"}</p>
            </div>
            <div className="mt-4 space-y-2">
              {maint.tasks.map((task) => (
                <div
                  key={task.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900">{task.title}</p>
                    <p className="text-xs uppercase tracking-wide text-slate-500">{task.category}</p>
                    <p className="mt-0.5 text-xs text-slate-600">Next due: {formatTaskDue(task.due)}</p>
                  </div>
                  <Badge tone={task.severity === "alert" ? "red" : task.severity === "warn" ? "yellow" : "slate"}>
                    {task.severity}
                  </Badge>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-lg font-semibold text-ink">Maintenance risks</h3>
            <p className="mt-1 text-sm text-slate-600">
              Likelihood is a local heuristic (0–100%) from climate readings and overdue scheduled care — not a
              warranty or inspection.
            </p>
            <div className="mt-3 space-y-3">
              {maint.risks.map((risk) => (
                <div key={risk.id} className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <p className="font-semibold text-slate-900">{risk.title}</p>
                      <p className="text-lg font-bold tabular-nums text-ink">
                        {(risk.chance_pct ?? 0).toFixed(1)}%
                      </p>
                    </div>
                    <Badge tone={risk.severity === "alert" ? "red" : risk.severity === "warn" ? "yellow" : "slate"}>
                      {risk.severity}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{risk.detail}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-lg font-semibold text-ink">Estimated remediation costs</h3>
            <p className="text-sm text-slate-600">
              OpenAI estimates USD low / mid / high bands per risk (needs an API key in Settings). Likelihoods from the
              risks panel are sent with each category.
            </p>
            <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Unit turnover</p>
              <div className="mt-2 grid gap-2 text-sm text-slate-800 sm:grid-cols-2">
                <p>
                  <span className="text-slate-500">Turn likelihood: </span>
                  <span className="font-bold tabular-nums text-ink">
                    {(maint.costs.turn_likelihood_pct ?? 0).toFixed(1)}%
                  </span>
                </p>
                <p>
                  <span className="text-slate-500">Resident tenure: </span>
                  <span className="font-semibold tabular-nums">{(maint.costs.resident_years ?? 0).toFixed(2)} yrs</span>
                  {maint.costs.residency_estimated ? (
                    <span className="ml-1 text-xs font-normal text-amber-800">(estimated)</span>
                  ) : null}
                </p>
                <p className="sm:col-span-2">
                  <span className="text-slate-500">Illustrative last unit turn: </span>
                  <span className="font-semibold">
                    {maint.costs.last_turn_date
                      ? formatTaskDue(`${maint.costs.last_turn_date}T12:00:00`)
                      : "—"}
                  </span>
                </p>
              </div>
              {maint.costs.turnover_note ? (
                <p className="mt-2 text-xs text-slate-600">{maint.costs.turnover_note}</p>
              ) : null}
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {Object.entries(maint.costs.bands).map(([id, band]) => {
                const label = maint.risks.find((r) => r.id === id)?.title ?? id;
                return (
                  <div key={id} className="rounded-xl border border-slate-100 px-3 py-3">
                    <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
                    <p className="text-lg font-semibold text-ink">
                      ${band.low.toFixed(0)} / ${band.mid.toFixed(0)} / ${band.high.toFixed(0)}
                    </p>
                    <p className="text-xs text-slate-500">Low / Mid / High ({band.currency})</p>
                  </div>
                );
              })}
              {Object.keys(maint.costs.bands).length === 0 && (
                <p className="text-sm text-slate-600">
                  No AI cost bands yet — add an OpenAI API key under Settings → AI to populate estimates.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "utilities" && utilsBoard && (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs uppercase tracking-wide text-slate-500">Electricity</p>
              <p className="text-2xl font-semibold text-ink">{utilsBoard.electric_on ? "On" : "Off"}</p>
              <p className="text-sm text-slate-600">Pi has power — mains presumed energized.</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs uppercase tracking-wide text-slate-500">Water</p>
              <p className="text-2xl font-semibold text-ink">{utilsBoard.water_on ? "On" : "Off"}</p>
              <p className="text-sm text-slate-600">Flow activity within the last 12h (or sensorless default).</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs uppercase tracking-wide text-slate-500">Internet</p>
              <p className="text-2xl font-semibold text-ink">{utilsBoard.internet_connected ? "Connected" : "Down"}</p>
              <p className="text-sm text-slate-600">Public IP: {utilsBoard.public_ip || "unavailable"}</p>
            </div>
          </div>

          {!settings ? (
            <p className="text-sm text-slate-600">Loading saved utility accounts…</p>
          ) : (
            <>
              {(["electric", "water", "internet"] as const).map((key) => (
                <div key={key} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h3 className="text-lg font-semibold capitalize text-ink">{key}</h3>
                  <div className="mt-3 grid gap-3 md:grid-cols-2">
                    <label className="text-sm text-slate-600">
                      Provider
                      <input
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                        value={settings.utilities[key].provider}
                        onChange={(e) => patchUtility(key, { provider: e.target.value })}
                      />
                    </label>
                    <label className="text-sm text-slate-600">
                      Account number
                      <input
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                        value={settings.utilities[key].account_number}
                        onChange={(e) => patchUtility(key, { account_number: e.target.value })}
                      />
                    </label>
                    <label className="flex items-center gap-2 text-sm text-slate-700 md:col-span-2">
                      <input
                        type="checkbox"
                        checked={settings.utilities[key].suspend_requested}
                        onChange={(e) => patchUtility(key, { suspend_requested: e.target.checked })}
                      />
                      Mark account for closure / suspension
                    </label>
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={saveUtilities}
                  className="rounded-xl bg-ink px-5 py-3 text-sm font-semibold text-white shadow"
                >
                  Save utility details now
                </button>
                {utilitiesSaveState === "saving" ? (
                  <span className="text-sm text-slate-500">Saving…</span>
                ) : null}
                {utilitiesSaveState === "saved" ? (
                  <span className="text-sm text-emerald-700">Saved to Pi</span>
                ) : null}
                {utilitiesSaveState === "error" ? (
                  <span className="text-sm text-rose-600">Save failed</span>
                ) : null}
              </div>
              <p className="text-xs text-slate-500">
                Provider and account numbers are stored in the Pi database (same as other settings) and are not
                overwritten by deploy.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
