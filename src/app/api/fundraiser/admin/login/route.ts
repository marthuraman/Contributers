import type { NextRequest } from "next/server";
import { z } from "zod";
import { json, parseJson, route } from "@/server/http";
import { ApiError } from "@/server/errors";
import { ADMIN_COOKIE, supabaseAuthConfigured, supabaseSignIn } from "@/server/fundraiser/auth";

const bodySchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(256),
});

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/",
};

export const POST = route(async (request: NextRequest) => {
  if (!supabaseAuthConfigured()) throw new ApiError("admin_not_configured");
  const parsed = bodySchema.safeParse(parseJson(await request.text()));
  if (!parsed.success) throw new ApiError("invalid_request");

  const session = await supabaseSignIn(parsed.data.email, parsed.data.password);
  if (!session) throw new ApiError("admin_sign_in_failed");

  // The access token is never returned to browser JavaScript. Refresh tokens
  // are not retained; signing in again is required when this token expires.
  const response = json({ ok: true, actor: session.actor });
  response.cookies.set(ADMIN_COOKIE, session.accessToken, { ...cookieOptions, maxAge: session.maxAge });
  response.cookies.set("fundraiser_admin", "", { ...cookieOptions, maxAge: 0 });
  return response;
});

export const DELETE = route(async () => {
  const response = json({ ok: true });
  response.cookies.set(ADMIN_COOKIE, "", { ...cookieOptions, maxAge: 0 });
  response.cookies.set("fundraiser_admin", "", { ...cookieOptions, maxAge: 0 });
  return response;
});
