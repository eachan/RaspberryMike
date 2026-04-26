import Link from "next/link";

export default function HelpPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-line">
        <div className="mx-auto max-w-3xl px-4 py-4 flex items-center justify-between">
          <Link href="/" className="text-accent text-sm hover:underline">
            ← Back
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-10 space-y-6 text-ink">
        <h1 className="font-display text-3xl">How this works</h1>
        <p className="text-ink-muted leading-relaxed">
          You describe what is happening in your own words. <strong>Morgan</strong>,
          your maintenance guide, may ask for photos or a short video (for
          example of a nameplate, leak, or breaker panel) so we can triage
          faster. She will suggest safe things to try first — like resetting a
          GFCI, checking a breaker, changing an HVAC filter, or clearing a simple
          clog — when that is appropriate.
        </p>
        <p className="text-ink-muted leading-relaxed">
          If the issue matches an open request we already have for your address,
          we will surface it so we do not duplicate work. If Hazel Valley Homes
          is responsible and a visit is needed, you will see a scheduled window
          and a tracking timeline (demo data in this build).
        </p>
        <p className="text-sm text-warn">
          Emergencies: if you smell gas, see sparks, or have an uncontrolled
          water leak, get to safety first and contact your utility or emergency
          services when appropriate.
        </p>
      </main>
    </div>
  );
}
