import { ApiError } from "@/server/errors";

/** Turn storage failures into safe, actionable admin messages without exposing data or keys. */
export function statementDatabaseError(error: unknown, stage: "load" | "save" | "audit"): ApiError {
  const rawCode = error && typeof error === "object" && "code" in error ? error.code : null;
  const code = typeof rawCode === "string" && /^[A-Z0-9]{5,8}$/.test(rawCode) ? rawCode : "unknown";
  const detail = `statement database stage=${stage} code=${code}`;
  const prefix = stage === "audit" ? "Your statement draft was saved, but its audit entry failed. Open Imported statements after fixing the database; do not upload again. " : "The statement was read successfully, but ";
  let reason: string;
  if (["PGRST204", "PGRST205", "42703", "42P01", "PGRST116"].includes(code)) {
    reason = "the Supabase fundraiser schema is incomplete. Run the initial fundraiser and review SQL migrations in order (including 20261223010000_review_and_recognition.sql), then retry.";
  } else if (["42501", "PGRST301", "PGRST302", "28000", "28P01"].includes(code)) {
    reason = "Supabase denied database access. Check that SUPABASE_SERVICE_ROLE_KEY is the server-side service role/secret key and run the latest fundraiser migration.";
  } else if (error instanceof Error && /Supabase storage requires both|Invalid supabaseUrl|supabaseKey is required/i.test(error.message)) {
    reason = "the database configuration is missing or invalid. Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your production environment.";
  } else {
    reason = "the database request failed. Check SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and Vercel runtime logs, then retry.";
  }
  return new ApiError("database_unavailable", { message: prefix + reason, detail });
}
