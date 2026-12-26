import {
  LIMITS,
  SpecSchema,
  clampSpec,
  type Dataset,
  type Evidence,
  type Field,
  type Spec,
} from "./types";

function squash(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

export function evidenceCorpus(e: Evidence): string {
  return squash(
    [
      e.title,
      e.description,
      ...e.headings,
      ...e.links.flatMap((l) => [l.text, l.href]),
      e.text,
    ].join(" \n "),
  );
}

function uniqueFields(fields: Field[]): Field[] {
  const seen = new Set<string>();
  const out: Field[] = [];
  for (const f of fields) {
    const key = f.key.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ ...f, key, label: f.label.trim() || key });
  }
  return out;
}

/**
 * Validates a generated spec and binds it to real data. Rows only ever come from the user's
 * dataset or from text found in the captured source; anything else is removed, never guessed.
 */
export function normalizeSpec(
  raw: unknown,
  ctx: { dataset?: Dataset | undefined; evidence?: Evidence | undefined },
): { spec: Spec; notes: string[] } {
  const parsed = SpecSchema.safeParse(clampSpec(raw));
  if (!parsed.success) throw new Error("A generated interface did not pass validation.");
  const spec: Spec = structuredClone(parsed.data);
  const notes: string[] = [];
  spec.fields = uniqueFields(spec.fields);

  if (ctx.dataset && spec.rowSource !== "dataset") {
    spec.rowSource = "dataset";
    notes.push("This version did not ask for your file, so your rows were attached anyway.");
  }
  if (spec.rowSource === "dataset" && ctx.dataset) {
    const ds = ctx.dataset;
    const matched = columnMap(spec.fields, ds);
    // Keep the designer's chosen columns first, then add every other column so none is lost.
    const fields: Field[] = [];
    const taken = new Set<number>();
    spec.fields.forEach((f, i) => {
      const c = matched[i] ?? -1;
      if (c < 0 || taken.has(c)) return;
      taken.add(c);
      fields.push({ ...f, key: ds.columns[c] as string });
    });
    const added = ds.columns.length - taken.size;
    ds.columns.forEach((c, i) => {
      if (!taken.has(i))
        fields.push({
          key: c,
          label: (ds.labels?.[i] ?? c).slice(0, LIMITS.label),
          type: "text",
          options: [],
        });
    });
    if (!taken.size)
      notes.push("Column names did not match your data, so all of your columns are shown as text.");
    else if (added)
      notes.push(
        `${added} of your columns were not placed by this version and were added at the end.`,
      );
    spec.fields = fields;
    spec.rows = bindRows(spec, ds).rows;
    notes.push(
      `${spec.rows.length} rows and ${ds.columns.length} columns taken unchanged from ${ds.name}.`,
    );
  } else if (spec.rowSource === "source" && ctx.evidence) {
    const corpus = evidenceCorpus(ctx.evidence);
    let kept = 0;
    let removed = 0;
    const rows: string[][] = [];
    for (const row of spec.rows) {
      const clean = spec.fields.map((_, i) => {
        const cell = (row[i] ?? "").trim();
        if (!cell) return "";
        if (corpus.includes(squash(cell))) {
          kept++;
          return cell;
        }
        removed++;
        return "";
      });
      if (clean.some((c) => c !== "")) rows.push(clean);
    }
    spec.rows = rows;
    notes.push(
      `${kept} values matched the captured source word for word` +
        (removed ? `; ${removed} that could not be found there were removed.` : "."),
    );
  } else {
    if (spec.rows.length)
      notes.push("Rows without a real source were removed. Inputs start empty.");
    spec.rows = [];
    spec.rowSource = "empty";
  }

  if (spec.pattern === "calculator" && !spec.outputs.length) {
    spec.pattern = "table";
    notes.push("The calculator had no formulas, so it is shown as a table.");
  }
  if (spec.pattern === "form") {
    if (!spec.inputs.length) {
      spec.inputs = [{ key: "notes", label: "Notes", type: "longtext", options: [], unit: "" }];
    }
    const asFields: Field[] = spec.inputs.map((i) => ({
      key: i.key,
      label: i.label,
      type: i.type === "number" ? "number" : i.type === "choice" ? "choice" : "text",
      options: i.options,
    }));
    if (spec.rows.length) {
      // A form over real rows keeps them: saved entries land in matching columns.
      const have = new Set(spec.fields.map((f) => f.key));
      const room = LIMITS.specFields - spec.fields.length;
      const extra = asFields.filter((f) => !have.has(f.key)).slice(0, Math.max(0, room));
      spec.fields = [...spec.fields, ...extra];
      notes.push("The form keeps your rows. Saved entries are added below them.");
    } else {
      spec.fields = asFields;
      spec.rows = [];
    }
    const known = new Set(spec.inputs.map((i) => i.key));
    const unknown = [...spec.template.matchAll(/\{\{\s*([^}\s]+)\s*\}\}/g)]
      .map((m) => m[1] ?? "")
      .filter((k) => !known.has(k));
    if (unknown.length)
      notes.push(
        `The form text refers to inputs that do not exist: ${[...new Set(unknown)].join(", ")}.`,
      );
    if (!spec.template.trim())
      spec.template = spec.inputs.map((i) => `${i.label}: {{${i.key}}}`).join("\n");
  }
  if (!spec.fields.length) {
    spec.fields = [{ key: "item", label: "Item", type: "text", options: [] }];
    spec.rows = [];
  }
  const keys = spec.fields.map((f) => f.key);
  if (!keys.includes(spec.titleField)) {
    spec.titleField = (spec.fields.find((f) => f.type === "text") ?? spec.fields[0])?.key ?? "";
  }
  if (spec.pattern === "board" && !keys.includes(spec.groupBy)) {
    const choice = spec.fields.find((f) => f.type === "choice" && f.key !== spec.titleField);
    if (choice) spec.groupBy = choice.key;
    else {
      spec.fields.push({
        key: "status",
        label: "Status",
        type: "choice",
        options: ["To do", "Doing", "Done"],
      });
      spec.groupBy = "status";
    }
  }
  spec.facets = spec.facets.filter((k) => keys.includes(k));
  if (spec.pattern === "matrix" && !spec.criteria.length) {
    spec.criteria = [
      { label: "Criterion 1", weight: 1 },
      { label: "Criterion 2", weight: 1 },
    ];
    notes.push("No criteria were proposed. Rename the two placeholders to your own.");
  }
  spec.rows = spec.rows.map((r) => spec.fields.map((_, i) => r[i] ?? ""));
  spec.title = spec.title.trim() || "Untitled interface";
  return { spec, notes };
}

/** Strips rows before a spec is sent back to the model as context. */
export function outline(spec: Spec): Spec {
  return { ...spec, rows: [] };
}

function columnMap(fields: Field[], dataset: Dataset): number[] {
  const lower = dataset.columns.map((c) => c.toLowerCase());
  const labels = (dataset.labels ?? []).map((c) => c.toLowerCase());
  return fields.map((f) => {
    const i = dataset.columns.indexOf(f.key);
    if (i >= 0) return i;
    const k = f.key.toLowerCase();
    const j = lower.indexOf(k);
    return j >= 0 ? j : labels.indexOf(k);
  });
}

/** Reattaches the person's dataset rows to a stored spec. Stored specs keep no copy of them. */
export function bindRows(spec: Spec, dataset?: Dataset): Spec {
  if (spec.rowSource !== "dataset" || !dataset) return spec;
  const map = columnMap(spec.fields, dataset);
  return { ...spec, rows: dataset.rows.map((r) => map.map((i) => (i >= 0 ? (r[i] ?? "") : ""))) };
}

export function stripRows(spec: Spec): Spec {
  return spec.rowSource === "dataset" ? { ...spec, rows: [] } : spec;
}
