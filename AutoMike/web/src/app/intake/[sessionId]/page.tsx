import Link from "next/link";
import { IntakeWorkspace } from "@/components/IntakeWorkspace";

export default async function IntakePage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;

  return (
    <div className="min-h-screen flex flex-col bg-surface">
      <header className="border-b border-line bg-surface/90 backdrop-blur-sm">
        <div className="mx-auto max-w-6xl px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-widest text-ink-muted">
              Hazel Valley Homes
            </p>
            <div>
              <h1 className="font-display text-lg text-ink">Live intake</h1>
              <p className="text-xs text-ink-muted mt-0.5">Chat with Morgan</p>
            </div>
          </div>
          <Link
            href="/"
            className="text-sm text-accent hover:underline underline-offset-4"
          >
            Exit
          </Link>
        </div>
      </header>
      <IntakeWorkspace sessionId={sessionId} />
    </div>
  );
}
