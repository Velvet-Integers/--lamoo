import type { LabEvent } from "@/lib/lab/types";
import { fmtDate, fmtMs } from "@/lib/lab/url";

/** A perforated paper receipt. Shows only the steps it is given. */
export function Receipt({
  title,
  sub,
  events,
  footer,
  className = "",
}: {
  title: string;
  sub?: string;
  events: LabEvent[];
  footer?: string;
  className?: string;
}) {
  return (
    <div
      className={`perforated bg-card px-5 py-7 font-mono text-[12px] leading-5 text-ink shadow-(--shadow-sheet) ${className}`}
    >
      <div className="border-b border-dashed border-ink pb-3 text-center">
        <div className="text-[13px] font-semibold tracking-[0.2em]">???</div>
        <div className="label-mono mt-1">{title}</div>
        {sub && <div className="mt-1 truncate text-muted-foreground">{sub}</div>}
      </div>
      <ol className="divide-y divide-dashed divide-rule">
        {events.map((e, i) => (
          <li key={i} className="py-2">
            <div className="flex items-baseline gap-2">
              <span className="text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
              <span className={`min-w-0 flex-1 ${e.error ? "text-signal" : ""}`}>{e.label}</span>
              {e.ms != null && <span className="shrink-0 tabular-nums">{fmtMs(e.ms)}</span>}
            </div>
            {e.detail && (
              <div className="break-words pl-6 text-[11px] text-muted-foreground">{e.detail}</div>
            )}
            {e.at && (
              <div className="pl-6 text-[10px] text-muted-foreground/80">{fmtDate(e.at)}</div>
            )}
          </li>
        ))}
      </ol>
      {footer && (
        <div className="border-t border-dashed border-ink pt-3 text-center text-[11px] text-muted-foreground">
          {footer}
        </div>
      )}
    </div>
  );
}
