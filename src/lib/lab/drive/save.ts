import { download } from "@/lib/lab/csv";
export function saveJSON(name: string, payload: unknown) {
  download("lamoo-" + name + ".json", JSON.stringify(payload, null, 2), "application/json");
}
