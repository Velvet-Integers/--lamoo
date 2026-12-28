import { z } from "zod";
import { buildDecision } from "./variantkit/decision";
import { SpecSchema, uid, VARIANT_LETTERS, type Spec, type Revision, type Project } from "./types";
import { dropOrphans, pruneRevisions } from "./store";

const count = z.number().int().nonnegative().safe();
const completion = z
  .object({
    completed: count,
    attempts: count,
    title: z.string().max(1024),
    medianDurationMs: z.number().nonnegative().nullable(),
    friction: z.object({ rageClicks: count, deadClicks: count, tabSwitches: count }),
  })
  .refine((s) => s.completed <= s.attempts);
export const cueReport = z.object({
  report: z.object({
    totals: z
      .object({ participants: count, completed: count })
      .refine((s) => s.completed <= s.participants),
    steps: z.array(completion).max(512),
  }),
});
export type CueReport = z.infer<typeof cueReport>["report"];

export function moveFirst(spec: Spec, key: string) {
  const i = spec.fields.findIndex((f) => f.key === key);
  if (i <= 0) return spec;
  const order = [i, ...spec.fields.map((_, j) => j).filter((j) => j !== i)];
  return {
    ...spec,
    fields: order.map((j) => spec.fields[j]!),
    rows: spec.rows.map((row) => order.map((j) => row[j] ?? "")),
  };
}

function controls(s: Spec) {
  return {
    title: s.title,
    approach: s.approach,
    titleField: s.titleField,
    groupBy: s.groupBy,
    order: s.fields.map((f) => f.key).join(", "),
    columns: Object.fromEntries(
      s.fields.map((f) => ["field_" + encodeURIComponent(f.key).replaceAll(".", "%2E"), f.label]),
    ),
    inputs: Object.fromEntries(s.inputs.map((f, i) => [i, f.label])),
  };
}
export function decision(specs: Spec[], i: number, base: Revision) {
  return buildDecision(
    "???/" + base.id,
    { variant: VARIANT_LETTERS[i], ...controls(specs[i]!) },
    controls(base.specs[i]!),
    Object.fromEntries(specs.map((_, j) => [VARIANT_LETTERS[j]!, true])),
  );
}
export function adopt(p: Project, base: Revision, drafts: Spec[], winner: number): Project {
  if (
    p.paused ||
    p.release ||
    !drafts[winner] ||
    drafts.length !== base.specs.length ||
    (p.currentRevision ?? p.revisions.at(-1)?.id) !== base.id
  )
    throw Error("Reopen the current revision before saving.");
  const id = uid(),
    at = new Date().toISOString();
  const rev: Revision = {
    id,
    at,
    kind: "local",
    engine: "local",
    ms: 0,
    specs: drafts.map((s) => SpecSchema.parse(s)),
    notes: ["Manually tuned in the variant studio. Winner " + VARIANT_LETTERS[winner] + "."],
  };
  const revisions = pruneRevisions([...p.revisions, rev], [id, base.id, p.winner?.revisionId]);
  return {
    ...p,
    revisions,
    states: dropOrphans(p.states, revisions),
    measures: dropOrphans(p.measures, revisions),
    currentRevision: id,
    winner: { revisionId: id, variant: winner, at },
    focus: winner,
  };
}

export const events = ["clicks", "deadClicks", "rageClicks"] as const;
export type Metric = (typeof events)[number];
export type Observation = Record<Metric, number> & {
  task: string;
  variant: string;
  tabSwitches: number;
  durationMs: number;
  completed: boolean;
  at: string;
  revision: string;
  settings: ReturnType<typeof controls>;
};
export function startObservation(revision: string, task: string, variant: string, spec: Spec) {
  const record: Observation = {
    revision,
    task,
    variant,
    at: new Date().toISOString(),
    settings: controls(spec),
    clicks: 0,
    deadClicks: 0,
    rageClicks: 0,
    tabSwitches: 0,
    durationMs: 0,
    completed: false,
  };
  return record;
}
// This constant is only added to the observed preview after opt-in. No text or coordinates leave the frame.
export const observer = `<script>
(()=>{
  let cluster=[];
  const emit=event=>parent.postMessage({q:"???",type:"cue",event},"*");
  document.addEventListener("click",e=>{
    if(!e.isTrusted)return;
    emit("clicks");
    if(!e.target.closest('button,input,select,textarea,a,label,summary,[role="button"],[contenteditable],[tabindex]'))emit("deadClicks");
    const t=performance.now();
    cluster=cluster.filter(p=>t-p.t<750&&Math.hypot(e.clientX-p.x,e.clientY-p.y)<35);
    cluster.push({t,x:e.clientX,y:e.clientY});
    if(cluster.length>=3){emit("rageClicks");cluster=[]}
  },true)
})()
</script>`;
