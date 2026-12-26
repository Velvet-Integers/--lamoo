import { checkLine, diffSpec } from "@/lib/lab/evolve";
import { VARIANT_LETTERS, type Project, type Revision } from "@/lib/lab/types";
import { Label } from "./Wordmark";

const KIND: Partial<Record<Revision["kind"], string>> = {
  combine: "Combined from",
  challenge: "Challenger to",
  repair: "Repair of",
  "follow-up": "Evolved from",
};

/** Where a revision came from, the evidence it used and what really changed in the open interface. */
export function Lineage({ p, rev, index }: { p: Project; rev: Revision; index: number | null }) {
  const parents = rev.parents ?? [];
  if (!parents.length && !rev.evidence?.length) return null;
  const mine =
    rev.kind === "repair" && index != null ? parents.filter((q) => q.variant === index) : parents;
  const child = index != null ? rev.specs[index] : undefined;
  const name = (q: (typeof parents)[number]) => `${VARIANT_LETTERS[q.variant]} of v${q.version}`;
  return (
    <section aria-label="Lineage" className="mt-4 border border-ink bg-card text-sm">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink px-4 py-2.5">
        <Label>Lineage</Label>
        <span className="font-mono text-xs">
          {KIND[rev.kind] ?? "Made from"}{" "}
          {parents.map(name).join(rev.kind === "combine" ? " + " : ", ")}
        </span>
      </header>
      <div className="space-y-3 p-4">
        {rev.kind === "combine" && (
          <>
            <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1 font-mono text-xs">
              {parents.map((q, i) => (
                <div key={i} className="contents">
                  <dt className="text-muted-foreground">Keep from {VARIANT_LETTERS[q.variant]}</dt>
                  <dd className="break-words">{rev.keep?.[i] || "nothing stated"}</dd>
                </div>
              ))}
            </dl>
            {rev.unmet?.length ? (
              <div role="alert" className="border border-signal p-3">
                <Label className="text-signal">Merge not fully satisfied</Label>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  {rev.unmet.map((u) => (
                    <li key={u}>{u}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="font-mono text-xs text-muted-foreground">
                The AI service reported nothing left out, and the structure check found controls
                from both parents in A. Try it yourself before trusting it.
              </p>
            )}
          </>
        )}
        {rev.evidence?.length ? (
          <div>
            <Label className="text-muted-foreground">Evidence sent with this request</Label>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 font-mono text-xs">
              {rev.evidence.map((e) => (
                <li key={e} className="break-words">
                  {e}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          rev.kind === "challenge" && (
            <p className="font-mono text-xs text-muted-foreground">
              No recorded evidence existed. Only your stated goal was sent.
            </p>
          )
        )}
        {child &&
          index != null &&
          mine.map((q) => {
            const parent = p.revisions.find((r) => r.id === q.revision);
            const spec = parent?.specs[q.variant];
            if (!spec)
              return (
                <p key={name(q)} className="font-mono text-xs text-muted-foreground">
                  {name(q)} is no longer kept, so it cannot be compared.
                </p>
              );
            const d = diffSpec(spec, child);
            const none = !d.added.length && !d.removed.length && !d.changed.length;
            return (
              <div key={name(q)} data-testid="lineage-diff">
                <Label className="text-muted-foreground">
                  {VARIANT_LETTERS[index]} compared with {name(q)}
                </Label>
                <p className="mt-1 font-mono text-xs">
                  {name(q)}: {checkLine(p.measures[`${q.revision}:${q.variant}`]?.tests)} ·{" "}
                  {VARIANT_LETTERS[index]} now: {checkLine(p.measures[`${rev.id}:${index}`]?.tests)}
                </p>
                {none ? (
                  <p className="mt-1 font-mono text-xs text-muted-foreground">
                    No field or control differences.
                  </p>
                ) : (
                  <ul className="mt-1 space-y-0.5 font-mono text-xs">
                    {d.added.map((x) => (
                      <li key={`a${x}`}>
                        <span className="text-sage-deep">+ </span>
                        {x}
                      </li>
                    ))}
                    {d.removed.map((x) => (
                      <li key={`r${x}`}>
                        <span className="text-signal">- </span>
                        {x}
                      </li>
                    ))}
                    {d.changed.map((x) => (
                      <li key={`c${x}`} className="break-words">
                        <span className="text-muted-foreground">~ </span>
                        {x}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
      </div>
    </section>
  );
}
