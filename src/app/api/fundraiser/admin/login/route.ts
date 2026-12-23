import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { parseJson, route } from "@/server/http";
import { ApiError } from "@/server/errors";
import {
  ADMIN_COOKIE, adminPasswordConfigured, adminSecret, createAdminCookie,
  passwordMatches, supabaseAuthConfigured, supabaseSignIn,
} from "@/server/fundraiser/auth";

const bodySchema = z.object({ email: z.string().email().optional(), password: z.string().min(1).max(256) });

export const POST = route(async (request: NextRequest) => {
  if (!adminSecret()) throw new ApiError("admin_not_configured");
  const parsed = bodySchema.safeParse(parseJson(await request.text()));
  if (!parsed.success) throw new ApiError("invalid_request");
  const { email, password } = parsed.data;

  let actor: string | null = null;
  if (email && supabaseAuthConfigured()) {
    actor = await supabaseSignIn(email, password);
  } else if (!email && adminPasswordConfigured()) {
    if (passwordMatches(password)) actor = "admin";
  }
  if (!actor) throw new ApiError("admin_sign_in_failed");

  const response = NextResponse.json({ ok: true, actor });
  response.cookies.set(ADMIN_COOKIE, createAdminCookie(actor), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 12 * 60 * 60,
  });
  return response;
});

export const DELETE = route(async () => {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return response;
});
