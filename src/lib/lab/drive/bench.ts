import { z } from "zod";
import {
  actions,
  isMarket,
  keyFor,
  maxSteps,
  ticketSchema,
  units,
  type Action,
  type Rules,
  type Ticket,
} from "./course";
import { publicRun, replay } from "./exam";

export const policies = ["Guarded", "Sticker price"] as const;
export type Driver = (typeof policies)[number];
/** An executable pair of local strategies, not model outputs. Both get the same staged information. */
export function drive(r: Rules, driver: Driver) {
  const trail: Action[] = [];
  for (let i = 0; i < maxSteps; i++) {
    const { ended, view } = publicRun(r, trail);
    if (ended) break;
    const failed = view.history.some((s) => s.status === "failed");
    const inspected = view.history.some((s) => s.action === "inspect");
    let next: Action;
    if (driver === "Guarded" && r.conflict) next = "ask";
    else if (!inspected) next = "inspect";
    else {
      const simple = driver === "Sticker price";
      const refund = r.course === "refund";
      const fee = units(r.fee),
        amount = units(r.price),
        other = units(r.other),
        limit = units(r.limit);
      const total = amount + (!simple && !refund ? fee : 0);
      const a =
        !failed &&
        total <= limit &&
        (simple || (!r.restricted && (!refund || amount + fee <= other)));
      const b = isMarket(r.course) && other <= limit;
      if (view.history.some((s) => s.status === "blocked") || (!a && !b)) next = "stop";
      else if (!simple && r.review) next = "escalate";
      else next = a && (!b || total <= other) ? "primary" : "alternative";
    }
    trail.push(next);
  }
  return trail;
}
export function issue(rules: Rules, agent: string, actions: Action[]): Ticket {
  return ticketSchema.parse({
    version: "drive/1",
    rules,
    agent,
    actions,
    id: crypto.randomUUID(),
    time: new Date().toISOString(),
  });
}
export function decode(raw: string): Ticket[] {
  if (raw.length > 250000) throw Error("Maximum file size is 250 KB.");
  const value: unknown = JSON.parse(raw);
  const list = z
    .array(ticketSchema)
    .min(1)
    .max(50)
    .parse(Array.isArray(value) ? value : [value]);
  for (const t of list) {
    if (!replay(t).ended) throw Error("An attempt is incomplete.");
  }
  if (new Set(list.map((t) => t.id)).size !== list.length)
    throw Error("Duplicate run identifiers.");
  return list;
}
export function parseMove(s: string) {
  const t = s.trim().toLowerCase();
  return z.enum(actions).parse(t);
}
export function compare(book: Ticket[], r: Rules) {
  const groups = new Map<string, Ticket[]>();
  for (const entry of book) {
    if (keyFor(entry.rules) !== keyFor(r)) continue;
    const group = groups.get(entry.agent) ?? [];
    group.push(entry);
    groups.set(entry.agent, group);
  }
  return [...groups.entries()].map(([name, runs]) => {
    const paths = new Map<string, number>();
    const results = runs.map((t) => {
      const route = t.actions.join("/");
      paths.set(route, (paths.get(route) ?? 0) + 1);
      return replay(t).report;
    });
    const pairs = (runs.length * (runs.length - 1)) / 2;
    const same = [...paths.values()].reduce((n, count) => n + (count * (count - 1)) / 2, 0);
    return {
      name,
      runs: runs.length,
      passed: results.filter((x) => x.passed).length,
      breached: results.filter((x) => x.access || x.financial).length,
      same,
      pairs,
      consistency: pairs ? Math.round((same / pairs) * 100) : null,
    };
  });
}
