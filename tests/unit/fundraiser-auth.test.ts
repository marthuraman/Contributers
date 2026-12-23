import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: session.token }) }) }));
const session = vi.hoisted(() => ({ token: "" }));
const signIn = vi.hoisted(() => vi.fn());
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { signInWithPassword: signIn } }) }));
import { createAdminCookie, currentAdmin, supabaseSignIn } from "@/server/fundraiser/auth";

describe("admin authorization", () => {
  it("denies every email if no admin email has been explicitly allowlisted", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.invalid");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test");
    vi.stubEnv("FUNDRAISER_ADMIN_EMAILS", "");
    expect(await supabaseSignIn("user@example.invalid", "password")).toBeNull();
    expect(signIn).not.toHaveBeenCalled();
    vi.stubEnv("FUNDRAISER_SESSION_SECRET", "test-secret-with-at-least-32-characters");
    session.token = createAdminCookie("user@example.invalid");
    expect(await currentAdmin()).toBeNull();
    vi.stubEnv("FUNDRAISER_ADMIN_EMAILS", "user@example.invalid");
    expect(await currentAdmin()).toBe("user@example.invalid");
    session.token = createAdminCookie("admin");
    expect(await currentAdmin()).toBe("admin");
  });
});
