import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { ErrorResponse } from "@/lib/contract";
import { ApiError } from "@/server/errors";

type Handler = (request: NextRequest) => Promise<NextResponse>;

/** Wraps a route handler with the same-origin check and uniform JSON errors. */
export function route(handler: Handler): Handler {
  return async (request) => {
    try {
      assertSameOrigin(request);
      return await handler(request);
    } catch (error) {
      return errorResponse(error, request);
    }
  };
}

export function json(body: unknown, init?: ResponseInit): NextResponse {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function assertSameOrigin(request: NextRequest): void {
  const site = request.headers.get("sec-fetch-site");
  if (site) {
    if (site !== "same-origin") throw new ApiError("cross_site_request");
    return;
  }
  // Older browsers only send Origin. Tools like curl send neither, and carry no session to abuse.
  const origin = request.headers.get("origin");
  if (!origin) return;
  const originHost = URL.canParse(origin) ? new URL(origin).host : null;
  if (originHost !== request.headers.get("host")) throw new ApiError("cross_site_request");
}

function errorResponse(error: unknown, request: NextRequest): NextResponse {
  const apiError = error instanceof ApiError ? error : new ApiError("internal");
  if (apiError.status >= 500 || apiError.detail) {
    console.error(
      `[api] ${request.method} ${request.nextUrl.pathname} ${apiError.status} ${apiError.code}`,
      apiError === error ? (apiError.detail ?? "") : error,
    );
  }

  const body: ErrorResponse = { error: { code: apiError.code, message: apiError.message } };
  const response = json(body, { status: apiError.status });
  if (apiError.retryAfterSeconds) {
    response.headers.set("Retry-After", String(apiError.retryAfterSeconds));
  }
  return response;
}
