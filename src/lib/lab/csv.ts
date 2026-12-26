import { LIMITS, type Dataset } from "./types";

const DELIMITERS = [",", ";", "\t", "|"] as const;

/** Counts each candidate separator in the first record, ignoring anything inside quotes. */
export function detectDelimiter(text: string): string {
  const counts = new Map<string, number>(DELIMITERS.map((d) => [d, 0]));
  let quoted = false;
  let cellStart = true;
  let seen = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (ch !== "\n" && ch !== "\r") seen = true;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') i++;
        else quoted = false;
      }
      continue;
    }
    if (ch === '"' && cellStart) {
      quoted = true;
      cellStart = false;
    } else if (ch === "\n" || ch === "\r") {
      if (seen) break;
    } else if (counts.has(ch)) {
      counts.set(ch, (counts.get(ch) ?? 0) + 1);
      cellStart = true;
    } else cellStart = false;
  }
  let best: string = DELIMITERS[0];
  for (const d of DELIMITERS) if ((counts.get(d) ?? 0) > (counts.get(best) ?? 0)) best = d;
  return best;
}

/** RFC 4180 style parser: BOM, quoted cells, escaped quotes, CR, LF, CRLF, auto delimiter. */
export function parseDelimited(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const delim = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let wasQuoted = false;
  let openedAt = 0;
  let line = 1;
  const endRow = () => {
    row.push(cell);
    cell = "";
    wasQuoted = false;
    if (row.some((c) => c.trim() !== "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (ch === "\n") line++;
        cell += ch;
      }
    } else if (ch === '"' && cell === "" && !wasQuoted) {
      quoted = true;
      wasQuoted = true;
      openedAt = line;
    } else if (ch === delim) {
      row.push(cell);
      cell = "";
      wasQuoted = false;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      line++;
      endRow();
    } else cell += ch;
  }
  if (quoted)
    throw new Error(
      `A quoted value that starts on line ${openedAt} is never closed. Add the missing " and import the file again.`,
    );
  endRow();
  return rows;
}

function flat(v: unknown): string {
  return (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)).trim();
}

/** Unique column keys within the key length. Names written in the file win over generated ones. */
export function uniqueKeys(headers: string[]): string[] {
  const base = headers.map((h, i) => h.trim().slice(0, LIMITS.key).trim() || `column_${i + 1}`);
  const used = new Set<string>();
  const out: (string | null)[] = base.map((k) => {
    if (used.has(k)) return null;
    used.add(k);
    return k;
  });
  return out.map((k, i) => {
    if (k != null) return k;
    const stem = base[i] as string;
    for (let n = 2; ; n++) {
      const tail = `_${n}`;
      const candidate = stem.slice(0, LIMITS.key - tail.length) + tail;
      if (!used.has(candidate)) {
        used.add(candidate);
        return candidate;
      }
    }
  });
}

function finish(name: string, headers: string[], rows: string[][]): Dataset {
  const kept = headers.slice(0, LIMITS.datasetCols).map(flat);
  const columns = uniqueKeys(kept);
  const labels = kept.map((h, i) => h.slice(0, LIMITS.label) || (columns[i] as string));
  let cells = 0;
  const out = rows.slice(0, LIMITS.datasetRows).map((r) =>
    columns.map((_, i) => {
      const s = flat(r[i]);
      if (s.length > LIMITS.cell) cells++;
      return s.slice(0, LIMITS.cell);
    }),
  );
  const widest = rows.reduce((m, r) => Math.max(m, r.length), headers.length);
  const truncation = {
    rows: rows.length - out.length,
    columns: Math.max(0, widest - columns.length),
    cells,
    headers: kept.filter((h) => h.length > LIMITS.label).length,
  };
  return {
    name,
    columns,
    labels,
    rows: out,
    totalRows: rows.length,
    truncated: Object.values(truncation).some((n) => n > 0),
    truncation,
  };
}

export function datasetFromCsv(name: string, text: string): Dataset {
  const table = parseDelimited(text);
  const header = table[0];
  if (!header) throw new Error("The file has no rows.");
  return finish(name, header, table.slice(1));
}

export function datasetFromJson(name: string, text: string): Dataset {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This JSON file could not be parsed.");
  }
  let list: unknown = data;
  if (!Array.isArray(list) && list && typeof list === "object") {
    const firstArray = Object.values(list as Record<string, unknown>).find((v) => Array.isArray(v));
    list = firstArray ?? [list];
  }
  if (!Array.isArray(list) || list.length === 0)
    throw new Error("The JSON holds no list of records.");
  const columns: string[] = [];
  for (const item of list.slice(0, LIMITS.datasetRows)) {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      for (const k of Object.keys(item)) if (!columns.includes(k)) columns.push(k);
    }
  }
  if (columns.length === 0) {
    return finish(
      name,
      ["value"],
      list.map((v) => [flat(v)]),
    );
  }
  const rows = list.map((item) => {
    const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    return columns.map((c) => flat(rec[c]));
  });
  return finish(name, columns, rows);
}

export function toCsv(columns: string[], rows: (string | number | boolean)[][]): string {
  const esc = (v: string | number | boolean) => {
    const s = String(v);
    return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
}

export function download(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "untitled"
  );
}
