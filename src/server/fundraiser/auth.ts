import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";

export const ADMIN_COOKIE = "fundraiser_admin";
const LIFETIME_SECONDS = 12 * 60 * 60;

export function adminSecret(): string | null {
  const secret = process.env.FUNDRAISER_SESSION_SECRET?.trim() || process.env.SESSION_SECRET?.trim();
  return secret && secret.length >= 32 ? secret : null;
}

export function adminPasswordConfigured(): boolean {
  return (process.env.FUNDRAISER_ADMIN_PASSWORD?.length ?? 0) >= 8;
}

export function supabaseAuthConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim());
}

function allowedAdminEmails(): string[] {
  return (process.env.FUNDRAISER_ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

function sign(payload: string): string {
  return createHmac("sha256", adminSecret()!).update(payload).digest("base64url");
}

export function createAdminCookie(actor: string): string {
  const payload = Buffer.from(JSON.stringify({ actor, expiresAt: Date.now() + LIFETIME_SECONDS * 1000 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export async function currentAdmin(): Promise<string | null> {
  if (!adminSecret()) return null;
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { actor?: string; expiresAt?: number };
    if (!claims.actor || !claims.expiresAt || claims.expiresAt <= Date.now()) return null;
    if (claims.actor !== "admin" && !allowedAdminEmails().includes(claims.actor.toLowerCase())) return null;
    const expected = Buffer.from(sign(payload));
    const actual = Buffer.from(signature);
    return expected.length === actual.length && timingSafeEqual(expected, actual) ? claims.actor : null;
  } catch {
    return null;
  }
}

export function passwordMatches(candidate: string): boolean {
  const expected = process.env.FUNDRAISER_ADMIN_PASSWORD ?? "";
  if (!expected) return false;
  const a = createHash("sha256").update(candidate).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/** Supabase Auth sign-in, restricted to allowlisted admin emails. */
export async function supabaseSignIn(email: string, password: string): Promise<string | null> {
  if (!supabaseAuthConfigured()) return null;
  const allowlist = allowedAdminEmails();
  if (!allowlist.includes(email.toLowerCase())) return null;
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user?.email) return null;
  if (!allowlist.includes(data.user.email.toLowerCase())) return null;
  return data.user.email;
}
