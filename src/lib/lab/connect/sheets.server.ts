import { z } from "zod";
import { review } from "./services.server";
import { datasetFromCsv, uniqueKeys } from "../csv";
import { env, secret, remote, Failure, external, jsonHeaders, type Actor } from "./guard.server";
import type { Dataset } from "../types";
const services = z.enum(["sheets", "excel"]);
const nango = "https://api.nango.dev";
const headers = () => ({ ...jsonHeaders, Authorization: "Bearer " + secret("NANGO_SECRET_KEY") });
const partner = (app: string) =>
  app === "sheets"
    ? env("NANGO_SHEETS_ID") || "google-sheets"
    : env("NANGO_EXCEL_ID") || "microsoft-excel";
const config = z.object({ service: services });
const records = z.object({
  connections: z.array(
    z.object({
      connection_id: z.string(),
      provider_config_key: z.string(),
      tags: z.record(z.string(), z.unknown()).nullable().optional(),
      created: z.string().optional(),
    }),
  ),
});
export async function authorize(raw: unknown, user: Actor) {
  const { service } = config.parse(raw);
  const { data } = await remote(
    "Nango",
    nango + "/connect/sessions",
    z.object({ data: z.object({ connect_link: z.string().url() }) }),
    {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        tags: { lab_user: user.id },
        allowed_integrations: [partner(service)],
      }),
    },
  );
  const target = new URL(data.connect_link);
  if (target.protocol !== "https:" || !target.hostname.endsWith(".nango.dev"))
    throw new Failure("Unexpected authorization host.", 502);
  return { url: data.connect_link };
}
export async function connections(user: Actor) {
  const { connections } = await remote(
    "Nango",
    nango + "/connections?" + new URLSearchParams({ "tags[lab_user]": user.id, limit: "100" }),
    records,
    { headers: headers() },
  );
  return connections
    .filter(
      (r) =>
        r.tags?.["lab_user"] === user.id &&
        [partner("sheets"), partner("excel")].includes(r.provider_config_key),
    )
    .map((r) => ({
      id: r.connection_id,
      service: r.provider_config_key === partner("sheets") ? "sheets" : "excel",
      created: r.created,
    }));
}
export const range = z
  .string()
  .regex(/^[A-Z]{1,3}[1-9][0-9]{0,6}:[A-Z]{1,3}[1-9][0-9]{0,6}$/)
  .refine((s) => {
    const [a, b] = s.split(":").map((c) => ({
      col: [...c.replace(/\d/g, "")].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0),
      row: Number(c.replace(/[A-Z]/g, "")),
    }));
    return (
      !!a && !!b && b.col >= a.col && b.col - a.col < 30 && b.row > a.row && b.row - a.row <= 500
    );
  }, "Use a range of up to 30 columns and 501 rows, including the header.");
const query = z.object({
  book: z.string().regex(/^[A-Za-z0-9_!-]{5,192}$/),
  sheet: z
    .string()
    .trim()
    .min(1)
    .max(90)
    .regex(/^[\p{L}\p{N} _.-]+$/u)
    .refine((v) => v !== "." && v !== ".."),
  range,
});
const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export function fromRows(name: string, values: (string | number | boolean | null)[][]): Dataset {
  const [head, ...data] = values;
  if (
    !head?.length ||
    head.length > 30 ||
    data.length > 500 ||
    data.some((row) => row.length > head.length)
  )
    throw new Failure("Use a complete header and up to 500 data rows.");
  const labels = head.map((v) =>
      String(v ?? "")
        .trim()
        .slice(0, 80),
    ),
    columns = uniqueKeys(labels);
  if (!labels.some(Boolean)) throw new Failure("The first row must contain column names.");
  let cells = 0;
  const rows = data.map((r) =>
    columns.map((_, i) => {
      const s = String(r[i] ?? "");
      if (s.length > 400) cells++;
      return s.slice(0, 400);
    }),
  );
  return {
    name,
    columns,
    labels,
    rows,
    totalRows: rows.length,
    truncated: cells > 0 || head.some((v) => String(v).length > 80),
    truncation: {
      cells,
      columns: 0,
      rows: 0,
      headers: head.filter((v) => String(v).length > 80).length,
    },
  };
}
export async function sheet(raw: unknown, user: Actor) {
  const d = query
    .extend({
      service: services,
      drive: z
        .string()
        .regex(/^[A-Za-z0-9_!-]{5,192}$/)
        .optional(),
      connection: z.string().min(1).max(250),
    })
    .parse(raw);
  if (!(await connections(user)).some((c) => c.service === d.service && c.id === d.connection))
    throw new Failure("Connect this account first.", 403);
  const path =
    d.service === "sheets"
      ? "/v4/spreadsheets/" +
        d.book +
        "/values/" +
        encodeURIComponent("'" + d.sheet + "'!" + d.range)
      : "/v1.0/" +
        (d.drive ? "drives/" + d.drive : "me/drive") +
        "/items/" +
        d.book +
        "/workbook/worksheets/" +
        encodeURIComponent(d.sheet) +
        "/range(address='" +
        d.range +
        "')";
  const { values } = await remote(
    d.service,
    nango + "/proxy" + path,
    z.object({ values: z.array(z.array(cell)) }),
    {
      headers: {
        ...headers(),
        "Connection-Id": d.connection,
        "Provider-Config-Key": partner(d.service),
      },
    },
  );
  return fromRows(d.sheet + " " + d.range, values);
}
export async function publicSheet(raw: unknown) {
  const d = query.parse(raw);
  const url =
    "https://docs.google.com/spreadsheets/d/" +
    d.book +
    "/gviz/tq?" +
    new URLSearchParams({ sheet: d.sheet, range: d.range, headers: "1", tqx: "out:csv" });
  const csv = await external("Google Sheets", url, {}, 15000, 1500000);
  if (!csv.trimStart().startsWith('"'))
    throw new Failure("Use a publicly readable Google Sheet, or connect through Nango.");
  try {
    return datasetFromCsv(d.sheet + " " + d.range, csv);
  } catch {
    throw new Failure("Unable to read the selected range. Check the worksheet and column names.");
  }
}
export async function appendReview(raw: unknown, user: Actor) {
  const d = review
    .extend({
      book: query.shape.book,
      sheet: query.shape.sheet,
      connection: z.string().min(1).max(250),
    })
    .parse(raw);
  if (!(await connections(user)).some((c) => c.service === "sheets" && c.id === d.connection))
    throw new Failure("Connect Google Sheets first.", 403);
  const path =
    "/v4/spreadsheets/" +
    d.book +
    "/values/" +
    encodeURIComponent("'" + d.sheet + "'!A:G") +
    ":append?valueInputOption=RAW&insertDataOption=INSERT_ROWS";
  const data = await remote(
    "Google Sheets",
    nango + "/proxy" + path,
    z.object({ updates: z.object({ updatedRows: z.literal(1), updatedRange: z.string() }) }),
    {
      method: "POST",
      headers: {
        ...headers(),
        "Connection-Id": d.connection,
        "Provider-Config-Key": partner("sheets"),
      },
      body: JSON.stringify({
        values: [[d.name, d.revision, d.winner, d.title, d.passed, d.failed, d.skipped]],
      }),
    },
  );
  return { range: data.updates.updatedRange };
}
