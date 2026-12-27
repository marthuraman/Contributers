import "server-only";
import { cookies } from "next/headers";
import { createClient, type User } from "@supabase/supabase-js";

// Use a new cookie name so legacy password/HMAC sessions cannot survive the cutover.
export const ADMIN_COOKIE = "fundraiser_admin_access";
const MAX_SESSION_SECONDS = 12 * 60 * 60;

export function supabaseAuthConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

function authClient() {
  // Reuse the existing server-only Supabase connection, but never the cached
  // ledger client: signing in mutates the client's authenticated session.
  return createClient(
    process.env.SUPABASE_URL!.trim(),
    process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
    {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
    },
  );
}

/** Only a role set by a trusted Supabase administrator grants ledger access. */
function adminActor(user: User | null): string | null {
  if (!user?.email || user.app_metadata?.fundraiser_admin !== true) return null;
  return user.email;
}

export interface AdminSession {
  actor: string;
  accessToken: string;
  maxAge: number;
}

export async function supabaseSignIn(email: string, password: string): Promise<AdminSession | null> {
  if (!supabaseAuthConfigured()) return null;
  const { data, error } = await authClient().auth.signInWithPassword({ email, password });
  if (error || !data.session) return null;
  const actor = adminActor(data.user);
  const expiresIn = data.session.expires_at
    ? Math.floor(data.session.expires_at - Date.now() / 1000)
    : data.session.expires_in;
  const maxAge = Math.min(expiresIn, MAX_SESSION_SECONDS);
  if (!actor || !data.session.access_token || !Number.isFinite(maxAge) || maxAge <= 0) return null;
  return { actor, accessToken: data.session.access_token, maxAge };
}

export async function currentAdmin(): Promise<string | null> {
  if (!supabaseAuthConfigured()) return null;
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return null;

  try {
    // Fetch the verified user from Supabase for each privileged request.
    // This checks the token and current server-controlled role, not a local JWT
    // decode or user-editable metadata.
    const { data, error } = await authClient().auth.getUser(token);
    return error ? null : adminActor(data.user);
  } catch {
    return null; // Invalid/expired tokens and Auth outages fail closed.
  }
}
