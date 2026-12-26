/** Public build flags only. The AI credential is read exclusively by the server SDK. */
export const aiEnabled = import.meta.env["VITE_LAB_AI"] === "true";
export const cloudEnabled = Boolean(
  import.meta.env["VITE_SUPABASE_URL"] && import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
);
export const hostedOAuth = cloudEnabled && import.meta.env["VITE_LAB_OAUTH"] === "true";
export const firstRun = aiEnabled ? "generate" : "local";
