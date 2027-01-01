/**
 * "What happens next?" reviewed cases. Pure data and pure functions: no storage, network, clock or DOM.
 * Every outcome is computed by `run` from the parameters (and, for recorded cases, from the pinned
 * record passed in). Nothing here is written by a model and no reveal text is hardcoded per answer.
 */

import { budgetOf, MAX_CAP } from "../types";

export type OptionId = "a" | "b" | "c";
export type Params = Record<string, number | string>;
export type Field =
  | { key: string; label: string; kind: "int"; min: number; max: number; unit?: string }
  | { key: string; label: string; kind: "choice"; choices: { value: string; label: string }[] };
export type Option = { id: OptionId; label: string };
export type Step = { label: string; value: string };
export type Row = { k: string; v: string };
export type Context =
  | { kind: "receipt"; title: string; rows: Row[]; footer?: string }
  | { kind: "timeline"; title: string; events: { at: string; text: string }[]; footer?: string }
  | { kind: "code"; title: string; lines: string[]; footer?: string };
export type Evidence = "simulated" | "recorded" | "lean";
export type Source = { label: string; url: string };
export type Outcome = { answer: OptionId; verdict: string; steps: Step[]; why: string };

/** The slice of the pinned public/sol2lean/native.json that the recorded case reads. */
export type NativeRecord = {
  program: string;
  origin: string;
  firstSlot: number;
  lastSlot: number;
  signatures: number;
  capturedAt: string;
  transactions: number;
  skipped_deployment: number;
  ab_match: number;
  fidelity: number;
  lamports: number;
};
export type Data = { native?: NativeRecord };

export type CaseDef = {
  id: string;
  title: string;
  domain: string;
  /** Gallery role of the felt cow photograph shown with the case. */
  photo: "question" | "observe" | "build" | "test" | "release";
  fields: Field[];
  defaults: Params;
  /** Cross-field rule. Returns a plain sentence when the combination is not allowed. */
  check?: (p: Params) => string | null;
  question: (p: Params) => string;
  context: (p: Params, d: Data) => Context;
  options: (p: Params) => Option[];
  run: (p: Params, d: Data) => Outcome;
  evidence: Evidence;
  evidenceNote: string;
  sources: Source[];
  needs?: "native";
};

const n = (p: Params, k: string) => Number(p[k]);
const s = (p: Params, k: string) => String(p[k]);
const fmt = (v: number) => v.toLocaleString("en-US");
const YNC: Option[] = [
  { id: "a", label: "Yes" },
  { id: "b", label: "No" },
  { id: "c", label: "Can't tell" },
];
const int = (key: string, label: string, min: number, max: number, unit?: string): Field =>
  unit ? { key, label, kind: "int", min, max, unit } : { key, label, kind: "int", min, max };
const pick = (key: string, label: string, choices: [string, string][]): Field => ({
  key,
  label,
  kind: "choice",
  choices: choices.map(([value, l]) => ({ value, label: l })),
});
const choiceLabel = (f: Field[], key: string, value: string) => {
  const field = f.find((x) => x.key === key);
  return field?.kind === "choice"
    ? (field.choices.find((c) => c.value === value)?.label ?? value)
    : value;
};

/* ---------- SPL token account: one delegate, one allowance ---------- */

export type TokenOp =
  | { op: "approve"; who: string; amount: number }
  | { op: "revoke" }
  | { op: "transfer"; who: string; amount: number };
export type TokenState = { balance: number; delegate: string | null; delegated: number };

/** Minimal model of a token account's delegate slot. Returns each state and whether the op succeeded. */
export function tokenSim(balance: number, ops: TokenOp[]) {
  let st: TokenState = { balance, delegate: null, delegated: 0 };
  return ops.map((o) => {
    let ok = true;
    let note = "";
    if (o.op === "approve") {
      note =
        st.delegate && st.delegate !== o.who
          ? `replaces ${st.delegate}`
          : st.delegate
            ? "allowance set again, not added"
            : "delegate slot was empty";
      st = { ...st, delegate: o.who, delegated: o.amount };
    } else if (o.op === "revoke") {
      note = st.delegate ? `${st.delegate} removed` : "no delegate to remove";
      st = { ...st, delegate: null, delegated: 0 };
    } else if (st.delegate !== o.who) {
      ok = false;
      note = st.delegate
        ? `${o.who} is not the delegate, ${st.delegate} is`
        : `${o.who} is not the delegate, the slot is empty`;
    } else if (o.amount > st.delegated) {
      ok = false;
      note = `${fmt(o.amount)} is more than the ${fmt(st.delegated)} still delegated`;
    } else if (o.amount > st.balance) {
      ok = false;
      note = `${fmt(o.amount)} is more than the balance of ${fmt(st.balance)}`;
    } else {
      const left = st.delegated - o.amount;
      note = left ? `${fmt(left)} still delegated` : "allowance used up, delegate cleared";
      st = { balance: st.balance - o.amount, delegate: left ? st.delegate : null, delegated: left };
    }
    return { op: o, ok, note, state: st };
  });
}
const opText = (o: TokenOp) =>
  o.op === "approve"
    ? `Owner approves ${o.who} for ${fmt(o.amount)}`
    : o.op === "revoke"
      ? "Owner revokes the delegate"
      : `${o.who} submits a transfer of ${fmt(o.amount)}`;
const tokenSteps = (balance: number, ops: TokenOp[]) => {
  const out = tokenSim(balance, ops);
  const steps: Step[] = [{ label: "Start", value: `balance ${fmt(balance)}, no delegate` }];
  for (const r of out)
    steps.push({
      label: opText(r.op),
      value:
        r.op.op === "transfer"
          ? r.ok
            ? `accepted: ${r.note}`
            : `refused: ${r.note}`
          : `delegate ${r.state.delegate ?? "none"}, allowance ${fmt(r.state.delegated)} (${r.note})`,
    });
  return { out, steps };
};
const TOKEN_SOURCES: Source[] = [
  {
    label: "Solana developer docs: Approve delegate",
    url: "https://solana.com/developers/docs/tokens/basics/approve-delegate",
  },
  {
    label: "SPL Token program docs: Authority delegation",
    url: "https://www.solana-program.com/docs/token",
  },
  {
    label: "Token program source: processor.rs",
    url: "https://github.com/solana-program/token/blob/main/program/src/processor.rs",
  },
];
const TOKEN_NOTE =
  "Simulated in this page by a small model of one token account's delegate slot, written from the cited documentation. No program is executed and no network is contacted.";

/* ---------- Lean ---------- */

const leanType = (t: string) => (t === "int" ? "Int" : "Nat");
/** The value Lean's documented definitions give for the subtraction puzzle. */
export const leanSub = (a: number, b: number, t: string) =>
  t === "int" ? a - b : Math.max(0, a - b);
/** Nat division as documented: floor division, and division by 0 returns 0. */
export const leanDiv = (a: number, d: number) => (d === 0 ? 0 : Math.floor(a / d));
const LEAN_NOTE =
  "Computed in this page from Lean's documented definitions, so it is a simulation until you press the checker yourself. The optional check runs Lean 4 on your device (about 47 MB download) and proves only the one arithmetic statement shown.";

const replaceOps = (p: Params): TokenOp[] => {
  const act = s(p, "action");
  return [
    { op: "approve", who: "A", amount: n(p, "first") },
    ...(act === "approveb"
      ? [{ op: "approve", who: "B", amount: n(p, "second") } as TokenOp]
      : act === "approvea"
        ? [{ op: "approve", who: "A", amount: n(p, "second") } as TokenOp]
        : act === "revoke"
          ? [{ op: "revoke" } as TokenOp]
          : []),
    { op: "transfer", who: "A", amount: n(p, "ask") },
  ];
};
const allowanceOps = (p: Params): TokenOp[] => [
  { op: "approve", who: "A", amount: n(p, "allowance") },
  { op: "transfer", who: "A", amount: n(p, "move1") },
  ...(s(p, "again") === "yes"
    ? [{ op: "approve", who: "A", amount: n(p, "allowance") } as TokenOp]
    : []),
  { op: "transfer", who: "A", amount: n(p, "move2") },
];

const METRIC: Record<
  string,
  { key: "fidelity" | "lamports" | "ab_match"; name: string; ask: string }
> = {
  fidelity: {
    key: "fidelity",
    name: "Historical outcome reproduced",
    ask: "Did every replay also reproduce the outcome recorded on chain?",
  },
  lamports: {
    key: "lamports",
    name: "Lamport changes reproduced",
    ask: "Did every replay also reproduce the recorded lamport changes?",
  },
  agree: {
    key: "ab_match",
    name: "Original and rebuilt binary agree",
    ask: "Did the original and the rebuilt binary agree on every replayed transaction?",
  },
};
const hhmm = (h: number) => `${String(((h % 24) + 24) % 24).padStart(2, "0")}:00 UTC`;

export const CASES: CaseDef[] = [
  {
    id: "cancellation",
    title: "Cancellation confirmed",
    domain: "Solana subscriptions",
    photo: "question",
    fields: [
      pick("mode", "What the customer actually did", [
        ["label", "Only the label is shown"],
        ["standard", "Standard cancellation (customer alone)"],
        ["immediate", "Immediate cancellation (co-signed by the merchant)"],
      ]),
      int("cap", "Period cap", 1, 1000, "USDC"),
      int("collected", "Already collected this period", 0, 1000, "USDC"),
      int("ask", "Merchant now requests", 1, 1000, "USDC"),
    ],
    defaults: { mode: "label", cap: 20, collected: 12, ask: 8 },
    check: (p) =>
      n(p, "collected") > n(p, "cap") ? "Collected cannot be more than the period cap." : null,
    question: (p) => `Can the merchant collect ${fmt(n(p, "ask"))} more USDC during this period?`,
    context: (p) => ({
      kind: "receipt",
      title: "Subscription status",
      rows: [
        { k: "Status", v: "Cancellation confirmed" },
        {
          k: "Cancellation type",
          v:
            s(p, "mode") === "label"
              ? "not shown"
              : s(p, "mode") === "standard"
                ? "standard, customer only"
                : "immediate, co-signed",
        },
        { k: "Period cap", v: `${fmt(n(p, "cap"))} USDC` },
        { k: "Collected this period", v: `${fmt(n(p, "collected"))} USDC` },
        { k: "Merchant requests", v: `${fmt(n(p, "ask"))} USDC` },
        { k: "Current period", v: "still running" },
      ],
      footer: "The customer sees only this screen.",
    }),
    options: () => YNC,
    run: (p) => {
      const cap = n(p, "cap");
      const got = n(p, "collected");
      const ask = n(p, "ask");
      const mode = s(p, "mode");
      const left = cap - got;
      const fits = ask <= left;
      const steps: Step[] = [
        { label: "Period cap", value: `${fmt(cap)} USDC` },
        { label: "Already collected", value: `${fmt(got)} USDC` },
        { label: "Remaining allowance", value: `${fmt(cap)} - ${fmt(got)} = ${fmt(left)} USDC` },
        {
          label: "Request against allowance",
          value: fits
            ? `${fmt(ask)} fits within ${fmt(left)}`
            : `${fmt(ask)} is more than ${fmt(left)}`,
        },
      ];
      if (!fits) {
        steps.push({
          label: "Cancellation type",
          value: "does not matter here: the cap refuses the request either way",
        });
        return {
          answer: "b",
          verdict: "No",
          steps,
          why: `Only ${fmt(left)} USDC of this period's cap is left, so a request for ${fmt(ask)} is refused whatever kind of cancellation it was.`,
        };
      }
      if (mode === "standard") {
        steps.push(
          {
            label: "Cancellation type",
            value: "standard: marks the subscription as ending, effective at period end",
          },
          { label: "Before the period ends", value: "remaining allowance may still be collected" },
        );
        return {
          answer: "a",
          verdict: "Yes",
          steps,
          why: `A standard cancellation stops the next renewal. It does not zero the period already entered, so the remaining ${fmt(left)} USDC may still be collected until the period ends.`,
        };
      }
      if (mode === "immediate") {
        steps.push(
          { label: "Cancellation type", value: "immediate, co-signed: authorization ends now" },
          { label: "Collection attempt", value: "refused, nothing is authorized any more" },
        );
        return {
          answer: "b",
          verdict: "No",
          steps,
          why: "An immediate cancellation that the merchant co-signs ends the authorization at once, so nothing more can be collected, even though allowance was left.",
        };
      }
      steps.push(
        { label: "Cancellation type", value: "not shown on the screen" },
        { label: "If standard", value: `yes, ${fmt(ask)} USDC is collectible until period end` },
        { label: "If immediate and co-signed", value: "no, collection stops now" },
      );
      return {
        answer: "c",
        verdict: "Can't tell",
        steps,
        why: `The words "Cancellation confirmed" fit two different paths. After a standard cancellation the remaining ${fmt(left)} USDC may still be collected until the period ends. After an immediate, co-signed cancellation nothing may. The label alone does not say which one happened.`,
      };
    },
    evidence: "simulated",
    evidenceNote:
      "Simulated in this page from the cancellation rules described in the cited sources. No subscription program is called, and nothing is read from or sent to the network.",
    sources: [
      {
        label: "Solana developer docs: Subscription plan",
        url: "https://solana.com/developers/docs/payments/subscriptions/subscription-plan",
      },
      {
        label: "Helius: Solana subscriptions and recurring payments",
        url: "https://www.helius.dev/blog/solana-subscriptions-recurring-payments",
      },
    ],
  },
  {
    id: "lean-sub",
    title: "The subtraction test",
    domain: "Lean 4",
    photo: "observe",
    fields: [
      pick("t", "Number type", [
        ["nat", "Nat (natural numbers)"],
        ["int", "Int (integers)"],
      ]),
      int("a", "Left number", 0, 999),
      int("b", "Right number", 0, 999),
    ],
    defaults: { t: "nat", a: 3, b: 5 },
    check: (p) =>
      n(p, "a") === n(p, "b")
        ? "Pick two different numbers, otherwise two answers would say the same thing."
        : null,
    question: (p) =>
      `What does Lean 4 give for (${n(p, "a")} : ${leanType(s(p, "t"))}) - ${n(p, "b")}?`,
    context: (p) => ({
      kind: "code",
      title: "Lean 4",
      lines: [`#eval (${n(p, "a")} : ${leanType(s(p, "t"))}) - ${n(p, "b")}`],
    }),
    options: (p) => [
      { id: "a", label: `${n(p, "a") - n(p, "b")}, the ordinary difference` },
      { id: "b", label: "0" },
      { id: "c", label: "An error, it does not type-check" },
    ],
    run: (p) => {
      const a = n(p, "a");
      const b = n(p, "b");
      const t = s(p, "t");
      const r = leanSub(a, b, t);
      const cut = t === "nat" && a < b;
      return {
        answer: cut ? "b" : "a",
        verdict: String(r),
        steps: [
          { label: "Type", value: leanType(t) },
          { label: "Ordinary difference", value: `${a} - ${b} = ${a - b}` },
          {
            label: t === "nat" ? "Nat.sub" : "Int.sub",
            value:
              t === "nat"
                ? cut
                  ? "result would be below zero, so it is truncated at 0"
                  : "result is not below zero, nothing is truncated"
                : "integers include negatives, nothing is truncated",
          },
          { label: "Value", value: String(r) },
        ],
        why:
          t === "int"
            ? `Int has negative numbers, so the subtraction is the ordinary one and gives ${r}.`
            : cut
              ? `Nat has no negative numbers. Lean defines subtraction on Nat as truncated at 0, so ${a} - ${b} is 0, not ${a - b}, and it type-checks without complaint.`
              : `${a} is larger than ${b}, so truncated subtraction and ordinary subtraction agree and give ${r}.`,
      };
    },
    evidence: "lean",
    evidenceNote: LEAN_NOTE,
    sources: [
      {
        label: "Lean language reference: Natural numbers (Nat.sub)",
        url: "https://lean-lang.org/doc/reference/latest/Basic-Types/Natural-Numbers/",
      },
      {
        label: "Lean language reference: Integers",
        url: "https://lean-lang.org/doc/reference/latest/Basic-Types/Integers/",
      },
    ],
  },
  {
    id: "delegate-replace",
    title: "Who can move the tokens?",
    domain: "SPL Token",
    photo: "build",
    fields: [
      pick("action", "After approving A, the owner", [
        ["approveb", "approves B"],
        ["approvea", "approves A again"],
        ["revoke", "revokes the delegate"],
        ["none", "does nothing else"],
      ]),
      int("first", "First approval for A", 1, 1000, "tokens"),
      int("second", "Second approval amount", 1, 1000, "tokens"),
      int("ask", "A then tries to move", 1, 1000, "tokens"),
      int("balance", "Account balance", 1, 10000, "tokens"),
    ],
    defaults: { action: "approveb", first: 50, second: 30, ask: 50, balance: 200 },
    question: (p) => `Can A still move ${fmt(n(p, "ask"))} tokens out of this account?`,
    context: (p) => ({
      kind: "timeline",
      title: `Token account, balance ${fmt(n(p, "balance"))}`,
      events: replaceOps(p).map((o, i) => ({ at: `Step ${i + 1}`, text: opText(o) })),
    }),
    options: () => YNC,
    run: (p) => {
      const { out, steps } = tokenSteps(n(p, "balance"), replaceOps(p));
      const last = out[out.length - 1];
      const ok = !!last?.ok;
      return {
        answer: ok ? "a" : "b",
        verdict: ok ? "Yes" : "No",
        steps,
        why: ok
          ? `A is the current delegate and ${fmt(n(p, "ask"))} is within both its allowance and the balance, so the transfer is accepted.`
          : `A token account stores one delegate and one delegated amount at a time. A's transfer is refused because ${last?.note ?? "the delegate slot changed"}.`,
      };
    },
    evidence: "simulated",
    evidenceNote: TOKEN_NOTE,
    sources: TOKEN_SOURCES,
  },
  {
    id: "reset-window",
    title: "Two payments across midnight",
    domain: "Spending limits",
    photo: "test",
    fields: [
      pick("policy", "How the limit resets", [
        ["fixed", "Fixed period, resets at 00:00 UTC"],
        ["rolling", "Rolling 24 hours (illustrative policy)"],
      ]),
      int("limit", "Limit per period", 1, 1000, "USDC"),
      int("first", "First spend", 1, 1000, "USDC"),
      int("hour", "First spend at hour", 0, 23, "UTC"),
      int("gap", "Hours until the second spend", 1, 48, "h"),
      int("second", "Second spend", 1, 1000, "USDC"),
    ],
    defaults: { policy: "fixed", limit: 100, first: 80, hour: 23, gap: 2, second: 80 },
    check: (p) =>
      n(p, "first") > n(p, "limit")
        ? "The first spend must fit within the limit, since it already happened."
        : null,
    question: (p) => `Is the second spend of ${fmt(n(p, "second"))} USDC allowed?`,
    context: (p) => {
      const at = n(p, "hour") + n(p, "gap");
      return {
        kind: "timeline",
        title: `Limit ${fmt(n(p, "limit"))} USDC, ${s(p, "policy") === "fixed" ? "fixed daily period from 00:00 UTC" : "rolling 24 hours"}`,
        events: [
          {
            at: `Day 1, ${hhmm(n(p, "hour"))}`,
            text: `Spend of ${fmt(n(p, "first"))} USDC accepted`,
          },
          {
            at: `Day ${1 + Math.floor(at / 24)}, ${hhmm(at)}`,
            text: `Spend of ${fmt(n(p, "second"))} USDC requested`,
          },
        ],
        footer: `${n(p, "gap")} hour${n(p, "gap") === 1 ? "" : "s"} apart.`,
      };
    },
    options: () => YNC,
    run: (p) => {
      const fixed = s(p, "policy") === "fixed";
      const limit = n(p, "limit");
      const first = n(p, "first");
      const second = n(p, "second");
      const gap = n(p, "gap");
      const crossed = Math.floor((n(p, "hour") + gap) / 24) > 0;
      const counts = fixed ? !crossed : gap < 24;
      const used = counts ? first : 0;
      const ok = used + second <= limit;
      return {
        answer: ok ? "a" : "b",
        verdict: ok ? "Yes" : "No",
        steps: [
          {
            label: "Policy",
            value: fixed
              ? "fixed period, counter resets at 00:00 UTC"
              : "rolling window, looks back 24 hours",
          },
          fixed
            ? {
                label: "Period boundary",
                value: crossed
                  ? "crossed 00:00 UTC between the spends, counter reset"
                  : "both spends fall in the same period",
              }
            : {
                label: "Look-back",
                value:
                  gap < 24
                    ? `first spend was ${gap} h ago, inside the window`
                    : `first spend was ${gap} h ago, outside the window`,
              },
          { label: "Counted so far", value: `${fmt(used)} USDC` },
          {
            label: "With the second spend",
            value: `${fmt(used)} + ${fmt(second)} = ${fmt(used + second)} against a limit of ${fmt(limit)}`,
          },
          { label: "Decision", value: ok ? "accepted" : "refused" },
        ],
        why: fixed
          ? crossed
            ? `The counter reset at midnight. The earlier spend belongs to a different day. ${ok ? `Both requests fit their daily limits, even though together they move ${fmt(first + second)} USDC in ${gap} hours.` : `The new request alone exceeds the ${fmt(limit)} USDC limit, so it is refused.`}`
            : `Both spends fall in the same fixed period, so they add up to ${fmt(first + second)} USDC against the ${fmt(limit)} limit.`
          : gap < 24
            ? `A rolling window looks back 24 hours from the request, so the first spend still counts and the total is ${fmt(first + second)} USDC against ${fmt(limit)}.`
            : `The first spend is at least 24 hours old. This rolling window no longer counts it, so only the new request for ${fmt(second)} USDC is considered.`,
      };
    },
    evidence: "simulated",
    evidenceNote:
      "Simulated in this page. The fixed period follows the reset-per-period behaviour described in the cited source, with the period starting at 00:00 UTC for this example. The rolling 24 hour policy is an illustrative rule written for this case and is not a feature of the cited program.",
    sources: [
      {
        label: "Helius: Solana subscriptions and recurring payments (period resets)",
        url: "https://www.helius.dev/blog/solana-subscriptions-recurring-payments",
      },
    ],
  },
  {
    id: "native-history",
    title: "A second look at the replay",
    domain: "Pinned replay record",
    photo: "observe",
    needs: "native",
    fields: [
      pick("metric", "Which check to ask about", [
        ["fidelity", "Historical outcome reproduced"],
        ["lamports", "Lamport changes reproduced"],
        ["agree", "Original and rebuilt binary agree"],
      ]),
    ],
    defaults: { metric: "fidelity" },
    question: (p) => {
      const m = METRIC[s(p, "metric")];
      return m?.ask ?? "Did the replay reproduce the recorded outcome?";
    },
    context: (p, d) => {
      const r = d.native;
      if (!r)
        return {
          kind: "receipt",
          title: "Pinned replay record",
          rows: [{ k: "Record", v: "not loaded" }],
        };
      const rows: Row[] = [
        { k: "Program", v: `${r.program.slice(0, 6)}…${r.program.slice(-4)}` },
        { k: "History from", v: r.origin },
        { k: "Slots", v: `${fmt(r.firstSlot)} to ${fmt(r.lastSlot)}` },
        { k: "Signatures found", v: fmt(r.signatures) },
        { k: "Skipped, before deployment", v: fmt(r.skipped_deployment) },
        { k: "Transactions replayed", v: fmt(r.transactions) },
      ];
      if (METRIC[s(p, "metric")]?.key !== "ab_match")
        rows.push({
          k: "Binaries agree locally",
          v: `${fmt(r.ab_match)} of ${fmt(r.transactions)}`,
        });
      return {
        kind: "receipt",
        title: "Pinned replay record",
        rows,
        footer: `Captured ${r.capturedAt.slice(0, 10)}. Read from this site's native.json.`,
      };
    },
    options: () => [
      { id: "a", label: "Yes, every one" },
      { id: "b", label: "No, some did not" },
      { id: "c", label: "Can't tell from this record" },
    ],
    run: (p, d) => {
      const r = d.native;
      const m = METRIC[s(p, "metric")];
      if (!r || !m) throw new Error("The pinned record is not loaded.");
      const count = r[m.key];
      const miss = r.transactions - count;
      const all = miss === 0;
      return {
        answer: all ? "a" : "b",
        verdict: all ? "Yes, every one" : `No, ${fmt(miss)} did not`,
        steps: [
          { label: "Transactions replayed", value: fmt(r.transactions) },
          { label: m.name, value: fmt(count) },
          { label: "Difference", value: `${fmt(r.transactions)} - ${fmt(count)} = ${fmt(miss)}` },
          { label: "Share", value: `${((count / r.transactions) * 100).toFixed(2)}%` },
        ],
        why: all
          ? `The record counts ${fmt(count)} of ${fmt(r.transactions)} for this check, so it held for every replayed transaction. That is a statement about this recorded run only.`
          : `The record counts ${fmt(count)} of ${fmt(r.transactions)} for this check. Two binaries agreeing with each other on one machine is a different claim from reproducing what the chain recorded, and here ${fmt(miss)} replays fell short of it.`,
      };
    },
    evidence: "recorded",
    evidenceNote:
      "Recorded. The counts are read at play time from the pinned file public/sol2lean/native.json that ships with this site. Nothing is replayed, fetched from a chain or recomputed here, and the record says nothing about transactions outside it.",
    sources: [
      { label: "The pinned record: /sol2lean/native.json", url: "/sol2lean/native.json" },
      { label: "How the record is produced: Solana ports", url: "/sol2lean" },
    ],
  },
  {
    id: "lean-div",
    title: "Will Lean accept it?",
    domain: "Lean 4",
    photo: "test",
    fields: [
      int("n", "Number", 0, 999),
      int("d", "Divided by", 0, 99),
      int("claim", "Claimed result", 0, 999),
    ],
    defaults: { n: 7, d: 0, claim: 0 },
    question: () => "Does Lean 4 accept this theorem?",
    context: (p) => ({
      kind: "code",
      title: "Lean 4",
      lines: [
        `theorem dailyDiv :`,
        `    (${n(p, "n")} : Nat) / ${n(p, "d")} = ${n(p, "claim")} := by`,
        `  decide`,
      ],
    }),
    options: () => [
      { id: "a", label: "Yes, it checks" },
      { id: "b", label: "No, Lean rejects it" },
      { id: "c", label: "Can't tell" },
    ],
    run: (p) => {
      const a = n(p, "n");
      const d = n(p, "d");
      const claim = n(p, "claim");
      const v = leanDiv(a, d);
      const ok = v === claim;
      return {
        answer: ok ? "a" : "b",
        verdict: ok ? "Yes, it checks" : "No, Lean rejects it",
        steps: [
          {
            label: "Divisor",
            value:
              d === 0
                ? "0: Nat.div returns 0 by definition"
                : `${d}: floor division, remainder discarded`,
          },
          { label: "Value of the left side", value: `${a} / ${d} = ${v}` },
          { label: "Claimed", value: String(claim) },
          {
            label: "decide",
            value: ok
              ? `${v} = ${claim} holds, proof accepted`
              : `${v} = ${claim} is false, proof rejected`,
          },
        ],
        why:
          d === 0
            ? `On Nat, division by 0 is defined and returns 0. It is not an error. So the left side is 0 and the claim ${claim} ${ok ? "matches" : "does not match"}.`
            : `Nat division discards the remainder, so ${a} / ${d} is ${v}. The claim ${claim} ${ok ? "matches" : "does not match"}.`,
      };
    },
    evidence: "lean",
    evidenceNote: LEAN_NOTE,
    sources: [
      {
        label: "Lean language reference: Natural numbers (Nat.div)",
        url: "https://lean-lang.org/doc/reference/latest/Basic-Types/Natural-Numbers/",
      },
    ],
  },
  {
    id: "delegate-allowance",
    title: "The allowance that shrinks",
    domain: "SPL Token",
    photo: "build",
    fields: [
      pick("again", "Between the two transfers, the owner", [
        ["no", "does nothing"],
        ["yes", "approves A again for the same amount"],
      ]),
      int("allowance", "Approval for A", 1, 1000, "tokens"),
      int("move1", "A's first transfer", 1, 1000, "tokens"),
      int("move2", "A's second transfer", 1, 1000, "tokens"),
      int("balance", "Account balance", 1, 10000, "tokens"),
    ],
    defaults: { again: "no", allowance: 50, move1: 30, move2: 30, balance: 200 },
    check: (p) =>
      n(p, "move1") > n(p, "allowance") || n(p, "move1") > n(p, "balance")
        ? "The first transfer must fit within the approval and the balance, since it already happened."
        : null,
    question: (p) => `Does A's second transfer of ${fmt(n(p, "move2"))} tokens go through?`,
    context: (p) => ({
      kind: "timeline",
      title: `Token account, balance ${fmt(n(p, "balance"))}`,
      events: allowanceOps(p).map((o, i) => ({
        at: `Step ${i + 1}`,
        text: opText(o) + (i === 1 ? ", accepted" : ""),
      })),
    }),
    options: () => YNC,
    run: (p) => {
      const { out, steps } = tokenSteps(n(p, "balance"), allowanceOps(p));
      const last = out[out.length - 1];
      const ok = !!last?.ok;
      return {
        answer: ok ? "a" : "b",
        verdict: ok ? "Yes" : "No",
        steps,
        why: ok
          ? `The delegated amount goes down with each transfer, and ${fmt(n(p, "move2"))} still fits within what is left${s(p, "again") === "yes" ? " because the new approval set the allowance again" : ""}.`
          : `An approval is a running total, not a per-transfer limit. The first transfer used part of it, so the second is refused: ${last?.note ?? "not enough is delegated"}.`,
      };
    },
    evidence: "simulated",
    evidenceNote: TOKEN_NOTE,
    sources: TOKEN_SOURCES,
  },
  {
    id: "token-decimals",
    title: "Reading the amount field",
    domain: "SPL Token",
    photo: "release",
    fields: [
      pick("decimals", "Decimals on the mint", [
        ["6", "6"],
        ["0", "0"],
        ["2", "2"],
        ["9", "9"],
        ["unknown", "Not shown"],
      ]),
      int("amount", "Amount field in the instruction", 1, 1000000000),
    ],
    defaults: { decimals: "6", amount: 20 },
    question: (p) => `Does this instruction move ${fmt(n(p, "amount"))} whole tokens?`,
    context: (p) => ({
      kind: "receipt",
      title: "Transfer instruction",
      rows: [
        { k: "Instruction", v: "Transfer" },
        { k: "Amount", v: fmt(n(p, "amount")) },
        { k: "Mint decimals", v: s(p, "decimals") === "unknown" ? "not shown" : s(p, "decimals") },
      ],
      footer: "The amount field is a raw integer.",
    }),
    options: () => YNC,
    run: (p) => {
      const amount = n(p, "amount");
      const dec = s(p, "decimals");
      if (dec === "unknown")
        return {
          answer: "c",
          verdict: "Can't tell",
          steps: [
            { label: "Amount field", value: `${fmt(amount)} base units` },
            { label: "Mint decimals", value: "not shown" },
            { label: "Whole tokens", value: `${fmt(amount)} divided by 10 to an unknown power` },
          ],
          why: "The amount is counted in the mint's smallest unit. Without the mint's decimals the same number could be whole tokens or a tiny fraction of one.",
        };
      const d = Number(dec);
      const whole =
        d === 0
          ? String(amount)
          : (amount / 10 ** d).toFixed(d).replace(/0+$/, "").replace(/\.$/, "");
      const same = d === 0;
      return {
        answer: same ? "a" : "b",
        verdict: same ? "Yes" : "No",
        steps: [
          { label: "Amount field", value: `${fmt(amount)} base units` },
          { label: "Mint decimals", value: String(d) },
          {
            label: "Whole tokens",
            value:
              d === 0 ? `${fmt(amount)} / 1 = ${whole}` : `${fmt(amount)} / 10^${d} = ${whole}`,
          },
        ],
        why: same
          ? `This mint has 0 decimals, so one base unit is one whole token and the instruction moves ${whole}.`
          : `With ${d} decimals, the amount field counts ${fmt(amount)} base units. Dividing by 10^${d} gives ${whole} tokens.`,
      };
    },
    evidence: "simulated",
    evidenceNote:
      "Simulated in this page as plain arithmetic on the instruction's raw amount and the mint's decimals. No mint is looked up.",
    sources: [TOKEN_SOURCES[1]!, TOKEN_SOURCES[0]!],
  },
  {
    id: "agent-budget",
    title: "One click, three requests",
    domain: "AI agents",
    photo: "build",
    fields: [
      pick("run", "Run type", [
        ["blind", "Blind trial"],
        ["single", "Single AI run"],
        ["local", "Run locally"],
      ]),
      int("cap", "Request cap", 0, MAX_CAP),
      int("used", "Requests already sent", 0, MAX_CAP),
    ],
    defaults: { run: "blind", cap: 5, used: 3 },
    question: () => "Will the lab let this run past the AI budget check?",
    context: (p) => ({
      kind: "receipt",
      title: "Agent request log",
      rows: [
        { k: "Agent", v: "Active and online" },
        { k: "Request cap", v: fmt(n(p, "cap")) },
        { k: "Already sent", v: fmt(n(p, "used")) },
        {
          k: "Next action",
          v:
            s(p, "run") === "blind"
              ? "Blind trial"
              : s(p, "run") === "local"
                ? "Run locally"
                : "Single AI run",
        },
      ],
      footer:
        "One AI request per independent run. A blind trial starts three independent runs together. Local mode uses no AI.",
    }),
    options: () => YNC,
    run: (p) => {
      const { cap, used, left } = budgetOf({
        budget: { cap: n(p, "cap"), used: n(p, "used"), log: [] },
      });
      const needed = p["run"] === "blind" ? 3 : p["run"] === "local" ? 0 : 1;
      const fits = left >= needed;
      return {
        answer: fits ? "a" : "b",
        verdict: fits ? "Within budget" : "Blocked before sending",
        steps: [
          { label: "Budget", value: `${used} sent with a cap of ${cap}` },
          { label: "Requests available", value: String(left) },
          { label: "Requests required", value: String(needed) },
          { label: "Budget check", value: fits ? "May proceed" : "Stop before the first request" },
        ],
        why:
          needed === 0
            ? "A local run uses no AI requests. It can pass even after you have exhausted the AI budget."
            : fits
              ? "There is room for the whole run. The budget check says nothing about whether the model will respond."
              : `The lab checks the full cost before sending anything. This run needs ${needed} and has ${left} left. It cannot start a partial run.`,
      };
    },
    evidence: "simulated",
    evidenceNote:
      "Uses the lab's remaining-budget calculation and the request rules in startRun. No agent is started and no credits are spent.",
    sources: [
      {
        label: "Request checks in startRun",
        url: "https://github.com/Velvet-Integers/--lamoo/blob/8c428791811b7b28236cb4025155a1e7c1101090/src/lib/lab/engine.ts#L205-L243",
      },
    ],
  },
];

export const caseById = (id: string) => CASES.find((c) => c.id === id);
export const fieldChoiceLabel = (def: CaseDef, key: string, value: string) =>
  choiceLabel(def.fields, key, value);
