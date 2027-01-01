import { createFileRoute, Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { DailyCatalogue, DailyPropose, DailyRecord } from "@/components/lab/DailyExtras";
import { DailyPlay } from "@/components/lab/DailyPlay";
import { recordKey, resolve, utcDay, type DailySearch } from "@/lib/lab/daily/engine";

const DESCRIPTION =
  "One short case a day. Read the receipt, call what happens next, then run it and see the trace. No account needed.";

export const Route = createFileRoute("/daily")({
  validateSearch: (search: Record<string, unknown>): DailySearch => {
    const out: DailySearch = {};
    for (const k of ["date", "case", "v"] as const) {
      const v = search[k];
      if (typeof v === "string" || typeof v === "number") out[k] = String(v).slice(0, 240);
    }
    return out;
  },
  loader: () => ({ today: utcDay(Date.now()) }),
  head: () => ({
    meta: [
      { title: "What happens next? · ???" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "What happens next? · ???" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  errorComponent: DailyError,
  notFoundComponent: () => (
    <main className="mx-auto max-w-[1180px] px-4 py-16 sm:px-8">
      <p className="text-lg">That challenge was not found.</p>
      <Link to="/daily" className="btn-ink mt-4">
        Today's challenge
      </Link>
    </main>
  ),
  component: Daily,
});

function DailyError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <main className="mx-auto max-w-[1180px] px-4 py-16 sm:px-8">
      <p role="alert" className="text-lg">
        The challenge could not be shown.
      </p>
      <button
        type="button"
        className="btn-ink mt-4"
        onClick={() => void router.invalidate().then(reset)}
      >
        Try again
      </button>
    </main>
  );
}

function Daily() {
  const { today } = Route.useLoaderData();
  const search = Route.useSearch();
  const r = resolve(search, today);
  return (
    <main>
      <DailyPlay
        key={`${r.mode}:${r.day ?? ""}:${recordKey(r.def, r.params)}`}
        r={r}
        today={today}
      />
      <DailyCatalogue currentId={r.def.id} today={today} />
      <DailyRecord />
      <DailyPropose />
    </main>
  );
}
