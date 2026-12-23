/** Shapes shared by the API routes and the browser. */

export type ErrorCode =
  | "invalid_request"
  | "cross_site_request"
  | "admin_sign_in_required"
  | "admin_sign_in_failed"
  | "admin_not_configured"
  | "upload_unreadable"
  | "database_unavailable"
  | "internal";

export interface ErrorResponse {
  error: { code: ErrorCode; message: string };
}
