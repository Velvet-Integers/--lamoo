import { datasetFromCsv, datasetFromJson } from "./csv";
import { pasteEvidence } from "./engine";
import { putExperiment, putProject } from "./store";
import {
  ExperimentSchema,
  LIMITS,
  ProjectSchema,
  uid,
  type Dataset,
  type Evidence,
  type Experiment,
  type Project,
} from "./types";

export type Imported =
  | { kind: "dataset"; dataset: Dataset }
  | { kind: "text"; evidence: Evidence }
  | { kind: "project"; project: Project }
  | { kind: "experiment"; experiment: Experiment };

export const ACCEPT = ".csv,.tsv,.json,.txt,.md,text/csv,application/json,text/plain";

/** Reads a file the person picked. Nothing is uploaded; parsing happens in the browser. */
export async function readImport(file: File): Promise<Imported> {
  if (file.size > LIMITS.fileBytes) {
    throw new Error(
      `This file is ${(file.size / 1e6).toFixed(1)} MB. The limit is ${(LIMITS.fileBytes / 1e6).toFixed(1)} MB.`,
    );
  }
  const text = await file.text();
  const name = file.name;
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "json") {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("This JSON file could not be parsed.");
    }
    const tagged = data as { qqq?: unknown; project?: unknown; experiment?: unknown } | null;
    if (
      tagged &&
      typeof tagged === "object" &&
      !Array.isArray(tagged) &&
      typeof tagged.qqq === "string"
    ) {
      return readBackup(tagged, name);
    }
    return { kind: "dataset", dataset: datasetFromJson(name, text) };
  }
  if (ext === "csv" || ext === "tsv")
    return { kind: "dataset", dataset: datasetFromCsv(name, text) };
  if (ext === "txt" || ext === "md") {
    if (!text.trim()) throw new Error("This file is empty.");
    return { kind: "text", evidence: pasteEvidence(text, "file", name) };
  }
  throw new Error("Use a CSV, JSON or plain text file.");
}

const DAMAGED = "This backup is damaged or was changed by hand, so nothing was imported.";

/** Checks an exported agent or experiment in full before any of it is used. */
export function readBackup(
  tagged: { qqq?: unknown; project?: unknown; experiment?: unknown },
  name: string,
): Imported {
  const now = new Date().toISOString();
  if (tagged.qqq === "project") {
    const parsed = ProjectSchema.safeParse(tagged.project);
    if (!parsed.success) throw new Error(DAMAGED);
    const p = parsed.data as Project;
    const ids = new Set(p.revisions.map((r) => r.id));
    if (
      ids.size !== p.revisions.length ||
      (p.currentRevision && !ids.has(p.currentRevision)) ||
      (p.winner && !ids.has(p.winner.revisionId))
    )
      throw new Error(DAMAGED);
    const width = p.dataset?.columns.length ?? 0;
    if (
      p.dataset &&
      (new Set(p.dataset.columns).size !== width || p.dataset.rows.some((r) => r.length !== width))
    )
      throw new Error(DAMAGED);
    const project: Project = {
      ...p,
      id: uid(),
      updatedAt: now,
      paused: false,
      events: [...p.events, { at: now, label: `Imported from ${name}`.slice(0, 300) }].slice(-200),
    };
    return { kind: "project", project };
  }
  if (tagged.qqq === "experiment") {
    const parsed = ExperimentSchema.safeParse(tagged.experiment);
    if (!parsed.success) throw new Error(DAMAGED);
    return {
      kind: "experiment",
      experiment: { ...(parsed.data as Experiment), id: uid(), updatedAt: now },
    };
  }
  throw new Error("This file is marked as a ??? backup of a kind this version does not know.");
}

export function saveImported(i: Imported): void {
  if (i.kind === "project") putProject(i.project);
  if (i.kind === "experiment") putExperiment(i.experiment, false);
}

export function pickFile(accept = ACCEPT): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export function projectExport(p: Project): string {
  const { shareToken: _s, ...project } = p;
  return JSON.stringify(
    { qqq: "project", version: 1, exportedAt: new Date().toISOString(), project },
    null,
    2,
  );
}

export function experimentExport(e: Experiment): string {
  const { inviteToken: _t, ...experiment } = e;
  return JSON.stringify(
    { qqq: "experiment", version: 1, exportedAt: new Date().toISOString(), experiment },
    null,
    2,
  );
}
