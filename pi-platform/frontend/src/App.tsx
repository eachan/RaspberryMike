import type { ReactNode } from "react";
import { Link, Navigate, Route, Routes } from "react-router-dom";
import MorganHome from "./pages/MorganHome";
import SettingsPage from "./pages/SettingsPage";

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-accent text-white shadow-sm flex items-center justify-center font-semibold">
              M
            </div>
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Resident console</p>
              <p className="text-lg font-semibold text-ink">Morgan@Home</p>
            </div>
          </div>
          <nav className="flex gap-2 text-sm font-medium">
            <Link
              className="rounded-full px-4 py-2 text-slate-600 hover:bg-slate-100"
              to="/"
            >
              Morgan@Home
            </Link>
            <Link
              className="rounded-full px-4 py-2 text-slate-600 hover:bg-slate-100"
              to="/settings"
            >
              Settings
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}

export default function App() {
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<MorganHome />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
