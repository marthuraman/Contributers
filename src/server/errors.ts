import type { ErrorCode } from "@/lib/contract";

const RESPONSES: Record<ErrorCode, { status: number; message: string }> = {
  invalid_request: {
    status: 400,
    message: "That request wasn’t valid. Reload the page and retry.",
  },
  cross_site_request: { status: 403, message: "Requests from other sites aren’t accepted." },
  admin_sign_in_required: {
    status: 401,
    message: "Sign in as the fundraiser admin to do this.",
  },
  admin_sign_in_failed: {
    status: 401,
    message: "Those credentials don’t match. Check them and try again.",
  },
  admin_not_configured: {
    status: 503,
    message:
      "Admin sign-in isn’t set up. Set FUNDRAISER_ADMIN_PASSWORD and FUNDRAISER_SESSION_SECRET, or configure Supabase Auth.",
  },
  upload_unreadable: {
    status: 422,
    message: "We couldn’t read any transactions from that file. Try the bank’s CSV or Excel export.",
  },
  database_unavailable: { status: 503, message: "The statement could not be saved to the database. Check Supabase and retry." },
  internal: { status: 500, message: "Something broke on our side. Try again." },
};

interface Options {
  /** Shown to the visitor instead of the default text. */
  message?: string;
  /** Written to the server log only. Must never contain keys or signatures. */
  detail?: string;
  retryAfterSeconds?: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail?: string;
  readonly retryAfterSeconds?: number;

  constructor(
    readonly code: ErrorCode,
    { message, detail, retryAfterSeconds }: Options = {},
  ) {
    super(message ?? RESPONSES[code].message);
    this.name = "ApiError";
    this.status = RESPONSES[code].status;
    this.detail = detail;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
