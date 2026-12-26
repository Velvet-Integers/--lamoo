import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  // The generated schema stub is intentionally empty. Review the SQL in migrations/
  // for the actual tables, access policies and functions before generating a diff.
  schema: "./drizzle/schema.ts",
  out: "./drizzle/migrations",
  // Only migration tooling needs this URL. Keep it out of the client environment.
  dbCredentials: {
    url: process.env["LOVABLE_DB_MIGRATION_URL"] ?? "",
  },
});
