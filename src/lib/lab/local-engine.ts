import { LIMITS, type Dataset, type Evidence, type Field, type Spec } from "./types";

const base = {
  rows: [] as string[][],
  titleField: "",
  groupBy: "",
  facets: [] as string[],
  inputs: [],
  outputs: [],
  criteria: [],
  template: "",
} satisfies Partial<Spec>;

function inferType(values: string[]): Field["type"] {
  const filled = values.filter((v) => v !== "");
  if (!filled.length) return "text";
  if (filled.every((v) => /^-?[\d,]*\.?\d+%?$/.test(v.replace(/^[$€£]/, "")))) return "number";
  if (filled.every((v) => /^\d{4}-\d{2}-\d{2}/.test(v))) return "date";
  if (filled.every((v) => /^https:\/\//i.test(v))) return "url";
  if (filled.every((v) => /^(true|false|yes|no)$/i.test(v))) return "bool";
  const distinct = new Set(filled);
  if (
    distinct.size >= 2 &&
    distinct.size <= 8 &&
    filled.length >= distinct.size * 2 &&
    filled.every((v) => v.length <= LIMITS.option)
  )
    return "choice";
  return "text";
}

export function inferFields(ds: Dataset): Field[] {
  return ds.columns.map((c, i) => {
    const values = ds.rows.map((r) => r[i] ?? "");
    const type = inferType(values);
    const options =
      type === "choice" ? [...new Set(values.filter((v) => v !== ""))].slice(0, 12) : [];
    return {
      key: c,
      label: (ds.labels?.[i] ?? c).slice(0, LIMITS.label),
      type: type === "bool" ? "text" : type,
      options,
    };
  });
}

function short(task: string): string {
  const t = task.trim().replace(/\s+/g, " ");
  return t.length > 60 ? `${t.slice(0, 57)}...` : t || "Your task";
}

/**
 * Rule-based fallback used when the AI service is unavailable or the user asks for it.
 * It only arranges data the user supplied. It never writes content of its own.
 */
export function buildLocalSpecs(task: string, dataset?: Dataset, evidence?: Evidence): Spec[] {
  const name = short(task);
  if (dataset && dataset.columns.length) {
    const fields = inferFields(dataset);
    const titleField = (fields.find((f) => f.type === "text") ?? fields[0])?.key ?? "";
    const choice = fields.find((f) => f.type === "choice");
    const numbers = fields.filter((f) => f.type === "number");
    const a: Spec = {
      ...base,
      title: `${name}: table`,
      approach:
        "Every row and column of your file in one grid. Sort by any header, search, filter and edit in place.",
      pattern: "table",
      rowSource: "dataset",
      fields,
      titleField,
    };
    const b: Spec = choice
      ? {
          ...base,
          title: `${name}: board`,
          approach: `Rows grouped into columns by ${choice.label}. Move a card to change its group.`,
          pattern: "board",
          rowSource: "dataset",
          fields,
          titleField,
          groupBy: choice.key,
        }
      : {
          ...base,
          title: `${name}: shortlist`,
          approach:
            "A reading list of your rows. Search, star the ones that matter and view only the shortlist.",
          pattern: "finder",
          rowSource: "dataset",
          fields,
          titleField,
          facets: fields
            .filter((f) => f.type === "choice")
            .map((f) => f.key)
            .slice(0, 3),
        };
    const c: Spec =
      numbers.length && dataset.rows.length <= 40
        ? {
            ...base,
            title: `${name}: decision matrix`,
            approach:
              "Each row is an option. Name your own criteria, weight them and score each option to rank them.",
            pattern: "matrix",
            rowSource: "dataset",
            fields,
            titleField,
            criteria: [
              { label: "Criterion 1", weight: 1 },
              { label: "Criterion 2", weight: 1 },
            ],
          }
        : {
            ...base,
            title: `${name}: checklist`,
            approach:
              "Work through your rows one at a time. Tick each off, reorder them and watch what is left.",
            pattern: "checklist",
            rowSource: "dataset",
            fields,
            titleField,
          };
    return [a, b, c];
  }
  if (evidence && (evidence.links.length || evidence.headings.length)) {
    const linkFields: Field[] = [
      { key: "text", label: "Link text", type: "text", options: [] },
      { key: "href", label: "Address", type: "url", options: [] },
    ];
    const linkRows = evidence.links
      .slice(0, LIMITS.specRows)
      .map((l) => [l.text.slice(0, LIMITS.cell), l.href.slice(0, LIMITS.cell)]);
    const headFields: Field[] = [
      { key: "heading", label: "Section", type: "text", options: [] },
      { key: "note", label: "My note", type: "text", options: [] },
    ];
    const headRows = (
      evidence.headings.length ? evidence.headings : evidence.links.map((l) => l.text)
    )
      .slice(0, LIMITS.specRows)
      .map((x) => [x.slice(0, LIMITS.cell), ""]);
    return [
      {
        ...base,
        title: `${name}: link finder`,
        approach:
          "Every link captured from the page in one searchable list. Star the ones you need.",
        pattern: "finder",
        rowSource: "source",
        fields: linkFields,
        rows: linkRows,
        titleField: "text",
      },
      {
        ...base,
        title: `${name}: section checklist`,
        approach:
          "The page's own headings as a checklist. Tick off sections as you finish and add notes.",
        pattern: "checklist",
        rowSource: "source",
        fields: headFields,
        rows: headRows,
        titleField: "heading",
      },
      {
        ...base,
        title: `${name}: link table`,
        approach: "The same captured links as a sortable, editable table.",
        pattern: "table",
        rowSource: "source",
        fields: linkFields,
        rows: linkRows,
        titleField: "text",
      },
    ];
  }
  const fields: Field[] = [
    { key: "item", label: "Item", type: "text", options: [] },
    { key: "status", label: "Status", type: "choice", options: ["To do", "Doing", "Done"] },
    { key: "notes", label: "Notes", type: "text", options: [] },
  ];
  return [
    {
      ...base,
      title: `${name}: list`,
      approach: "An empty, editable table to capture the items in your task.",
      pattern: "table",
      rowSource: "empty",
      fields,
      titleField: "item",
    },
    {
      ...base,
      title: `${name}: board`,
      approach: "An empty board with To do, Doing and Done columns.",
      pattern: "board",
      rowSource: "empty",
      fields,
      titleField: "item",
      groupBy: "status",
    },
    {
      ...base,
      title: `${name}: checklist`,
      approach: "An empty step list you write and tick off yourself.",
      pattern: "checklist",
      rowSource: "empty",
      fields,
      titleField: "item",
    },
  ];
}
