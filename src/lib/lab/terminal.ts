import { firstRun } from "@/lib/lab/features";
import { useSyncExternalStore } from "react";
import { download, slug } from "./csv";
import { startRun } from "./engine";
import { pickFile, projectExport, readImport, saveImported } from "./files";
import { CASES } from "./daily/cases";
import { FRAMES, frameCount } from "./gallery";
import { getViewer, openViewer } from "./viewer";
import { bindRows } from "./normalize";
import { buildDocument } from "./sandbox";
import { checkUrlShape } from "./url";
import { clearHistory, createProject, getLab, pushHistory, sortedProjects } from "./store";
import { LIMITS, truncationNote } from "./types";

export type Line = { kind: "in" | "out" | "err" | "ok" | "head"; text: string };
type Nav = (
  to:
    | "/"
    | "/gallery"
    | "/enterprise"
    | "/sol2lean"
    | "/work"
    | "/auth"
    | "/drive"
    | "/launch"
    | "/daily"
    | { lab: string }
    | { daily: string },
) => void;

let lines: Line[] = [];
let open = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
const EMPTY: Line[] = [];

export const useTerminalLines = () =>
  useSyncExternalStore(
    subscribe,
    () => lines,
    () => EMPTY,
  );
export const useTerminalOpen = () =>
  useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  );
export function setTerminalOpen(v: boolean) {
  open = v;
  emit();
}
export function clearTerminal() {
  lines = [];
  emit();
}
function print(...add: Line[]) {
  lines = [...lines, ...add].slice(-400);
  emit();
}

export const COMMANDS: { name: string; usage: string; about: string }[] = [
  { name: "help", usage: "help", about: "List every command" },
  {
    name: "new",
    usage: "new <what you are trying to do> [https://address]",
    about: "Create an agent and run it",
  },
  { name: "import", usage: "import", about: "Pick a CSV, JSON, text or exported agent file" },
  { name: "list", usage: "list", about: "Number the agents saved in this browser" },
  { name: "open", usage: "open <number or name>", about: "Open a saved agent" },
  {
    name: "export",
    usage: "export <number> [json|html]",
    about: "Download an agent or its winning interface",
  },
  {
    name: "daily",
    usage: "daily [list | case number]",
    about: "Play today's What happens next? challenge",
  },
  { name: "gallery", usage: "gallery [frame number]", about: "Open the film viewer" },
  { name: "enterprise", usage: "enterprise", about: "Open the challenger lab" },
  { name: "drive", usage: "drive", about: "Open The Agent Driving Test" },
  { name: "launch", usage: "launch", about: "Open the Lean 4 launchpad on devnet" },
  { name: "sol2lean", usage: "sol2lean", about: "Port an Anchor model to Lean 4 locally" },
  { name: "work", usage: "work", about: "Open My work" },
  { name: "home", usage: "home", about: "Back to the lab" },
  { name: "history", usage: "history [clear]", about: "Show or clear past commands" },
  { name: "shortcuts", usage: "shortcuts", about: "Keyboard shortcuts" },
  { name: "clear", usage: "clear", about: "Clear this screen" },
];

function find(arg: string) {
  const all = sortedProjects(getLab());
  const n = Number(arg);
  if (Number.isInteger(n) && n >= 1) return all[n - 1];
  const q = arg.toLowerCase();
  return (
    all.find((p) => p.name.toLowerCase() === q) ?? all.find((p) => p.name.toLowerCase().includes(q))
  );
}

/** Runs one terminal command. Every command does real work or reports a real error. */
export async function execute(raw: string, nav: Nav): Promise<void> {
  const line = raw.trim();
  if (!line) return;
  print({ kind: "in", text: line });
  pushHistory(line);
  const [cmd = "", ...rest] = line.split(/\s+/);
  const arg = rest.join(" ");
  switch (cmd.toLowerCase()) {
    case "help":
    case "?":
      print(
        { kind: "head", text: "Commands" },
        ...COMMANDS.map((c) => ({
          kind: "out" as const,
          text: `${c.usage.padEnd(46)} ${c.about}`,
        })),
      );
      return;
    case "new": {
      if (!arg)
        return print({
          kind: "err",
          text: "Say what you are trying to do: new compare three phone plans",
        });
      const urlMatch = arg.match(/https?:\/\/\S+/);
      const task = arg.replace(/https?:\/\/\S+/, "").trim();
      if (task.length > LIMITS.task)
        return print({ kind: "err", text: `Tasks are limited to ${LIMITS.task} characters.` });
      if (urlMatch) {
        const problem = checkUrlShape(urlMatch[0]);
        if (problem) return print({ kind: "err", text: problem });
      }
      const p = createProject({ task, ...(urlMatch ? { url: urlMatch[0] } : {}) });
      print({ kind: "ok", text: `Agent "${p.name}" created. Running now.` });
      void startRun(p.id, { kind: firstRun });
      nav({ lab: p.id });
      return;
    }
    case "import": {
      const file = await pickFile();
      if (!file) return print({ kind: "out", text: "No file chosen." });
      try {
        const got = await readImport(file);
        if (got.kind === "project") {
          saveImported(got);
          print({ kind: "ok", text: `Imported agent "${got.project.name}".` });
          nav({ lab: got.project.id });
        } else if (got.kind === "experiment") {
          saveImported(got);
          print({
            kind: "ok",
            text: `Imported experiment "${got.experiment.name}". Find it under enterprise.`,
          });
        } else if (got.kind === "dataset") {
          const p = createProject({ task: "", dataset: got.dataset, name: file.name });
          print({
            kind: "ok",
            text: `${got.dataset.rows.length} rows, ${got.dataset.columns.length} columns read from ${file.name}${got.dataset.truncated ? ` (${truncationNote(got.dataset)})` : ""}. Describe the task on the agent page and run it.`,
          });
          nav({ lab: p.id });
        } else {
          const p = createProject({ task: "", source: got.evidence, name: file.name });
          print({
            kind: "ok",
            text: `${got.evidence.text.length.toLocaleString()} characters read from ${file.name}.`,
          });
          nav({ lab: p.id });
        }
      } catch (e) {
        print({ kind: "err", text: e instanceof Error ? e.message : "Import failed." });
      }
      return;
    }
    case "list":
    case "ls": {
      const all = sortedProjects(getLab());
      if (!all.length)
        return print({
          kind: "out",
          text: "No agents saved in this browser yet. Try: new <what you are trying to do>",
        });
      print(
        { kind: "head", text: "Saved agents" },
        ...all.map((p, i) => ({
          kind: "out" as const,
          text: `${String(i + 1).padStart(2)}  ${p.name}  [v${p.revisions.length}${p.winner ? ", winner chosen" : ""}${p.paused ? ", paused" : ""}]`,
        })),
      );
      return;
    }
    case "open": {
      if (!arg) return print({ kind: "err", text: "Which one? Use: open 1  (see list)" });
      const p = find(arg);
      if (!p)
        return print({
          kind: "err",
          text: `No saved agent matches "${arg}". Use list to see them.`,
        });
      print({ kind: "ok", text: `Opening "${p.name}".` });
      nav({ lab: p.id });
      return;
    }
    case "export": {
      const [which = "", format = "json"] = rest;
      const p = which ? find(which) : undefined;
      if (!p)
        return print({
          kind: "err",
          text: which ? `No saved agent matches "${which}".` : "Which one? Use: export 1 json",
        });
      if (format === "json") {
        download(`${slug(p.name)}.qqq.json`, projectExport(p), "application/json");
        return print({ kind: "ok", text: `Downloaded ${slug(p.name)}.qqq.json` });
      }
      if (format === "html") {
        const rev = p.revisions.find((r) => r.id === (p.winner?.revisionId ?? p.currentRevision));
        const v = p.winner?.variant ?? 0;
        const spec = rev?.specs[v];
        if (!rev || !spec)
          return print({
            kind: "err",
            text: "This agent has no interfaces yet. Open it and run it first.",
          });
        download(
          `${slug(spec.title)}.html`,
          buildDocument(bindRows(spec, p.dataset), p.states[`${rev.id}:${v}`]),
          "text/html",
        );
        return print({
          kind: "ok",
          text: `Downloaded ${p.winner ? "the winner" : "interface A"} as ${slug(spec.title)}.html`,
        });
      }
      return print({ kind: "err", text: `Unknown format "${format}". Use json or html.` });
    }
    case "gallery": {
      const n = arg ? Number(arg) : NaN;
      if (arg && !(Number.isInteger(n) && n >= 1 && n <= FRAMES.length))
        return print({
          kind: "err",
          text: `There are ${FRAMES.length} frames. Use: gallery 1 to gallery ${FRAMES.length}`,
        });
      setTerminalOpen(false);
      openViewer(arg ? n - 1 : undefined);
      return print({
        kind: "ok",
        text: `Film viewer open at frame ${frameCount(getViewer().index)}: ${FRAMES[getViewer().index]?.caption}.`,
      });
    }
    case "launch":
      print({ kind: "ok", text: "Opening the devnet launchpad." });
      return nav("/launch");
    case "drive":
      print({ kind: "ok", text: "Opening The Agent Driving Test." });
      return nav("/drive");
    case "daily": {
      if (arg === "list")
        return print(
          { kind: "head", text: "What happens next? cases" },
          ...CASES.map((c, i) => ({
            kind: "out" as const,
            text: `${String(i + 1).padStart(2)}  ${c.title}  [${c.domain}]`,
          })),
        );
      if (!arg) {
        print({ kind: "ok", text: "Opening today's challenge." });
        return nav("/daily");
      }
      const c = /^\d{1,2}$/.test(arg) ? CASES[Number(arg) - 1] : undefined;
      if (!c)
        return print({
          kind: "err",
          text: `There are ${CASES.length} cases. Use: daily, daily list, or daily 1 to daily ${CASES.length}`,
        });
      print({ kind: "ok", text: `Opening case ${arg}: ${c.title}.` });
      return nav({ daily: c.id });
    }
    case "sol2lean":
      print({ kind: "ok", text: "Opening Solana ports." });
      return nav("/sol2lean");
    case "enterprise":
      print({ kind: "ok", text: "Opening the challenger lab." });
      return nav("/enterprise");
    case "work":
      print({ kind: "ok", text: "Opening My work." });
      return nav("/work");
    case "home":
    case "lab":
      return nav("/");
    case "history": {
      if (arg === "clear") {
        clearHistory();
        return print({ kind: "ok", text: "Command history cleared." });
      }
      const h = getLab().history;
      if (!h.length) return print({ kind: "out", text: "No commands yet." });
      print(
        { kind: "head", text: "History" },
        ...h.map((x, i) => ({ kind: "out" as const, text: `${String(i + 1).padStart(3)}  ${x}` })),
      );
      return;
    }
    case "shortcuts":
      print(
        { kind: "head", text: "Keyboard" },
        { kind: "out", text: "Ctrl or Cmd + K   open or close this terminal" },
        { kind: "out", text: "/                 jump to the task field" },
        { kind: "out", text: "G  E  W           gallery, enterprise, my work" },
        { kind: "out", text: "Up / Down         previous and next command" },
        { kind: "out", text: "Tab               complete a command" },
        { kind: "out", text: "Esc               close dialogs and this terminal" },
        { kind: "out", text: "Left / Right      flick through photographs" },
      );
      return;
    case "clear":
    case "cls":
      lines = [];
      emit();
      return;
    default:
      print({ kind: "err", text: `Unknown command "${cmd}". Type help for the list.` });
  }
}
