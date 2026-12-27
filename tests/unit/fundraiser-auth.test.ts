import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  token: "",
  createClient: vi.fn(),
  signIn: vi.fn(),
  getUser: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => mocks.token ? { value: mocks.token } : undefined }),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

import { currentAdmin, supabaseAuthConfigured, supabaseSignIn } from "@/server/fundraiser/auth";

const adminUser = { email: "admin@example.invalid", app_metadata: { fundraiser_admin: true } };
const regularUser = {
  email: "user@example.invalid",
  app_metadata: {},
  user_metadata: { fundraiser_admin: true },
};
const session = { access_token: "supabase-token", expires_in: 3600 };

describe("Supabase admin authentication", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.token = "";
    mocks.createClient.mockReturnValue({ auth: { signInWithPassword: mocks.signIn, getUser: mocks.getUser } });
    vi.stubEnv("SUPABASE_URL", "https://example.invalid");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
  });

  afterEach(() => vi.unstubAllEnvs());

  it("uses only the existing Supabase connection to sign in", async () => {
    mocks.signIn.mockResolvedValue({ data: { user: adminUser, session }, error: null });
    expect(supabaseAuthConfigured()).toBe(true);
    expect(await supabaseSignIn(adminUser.email, "password")).toEqual({
      actor: adminUser.email, accessToken: "supabase-token", maxAge: 3600,
    });
    expect(mocks.createClient).toHaveBeenCalledWith("https://example.invalid", "test-service-key", expect.any(Object));
    expect(mocks.signIn).toHaveBeenCalledWith({ email: adminUser.email, password: "password" });
  });

  it("ignores user-editable metadata and denies accounts without a trusted admin role", async () => {
    mocks.signIn.mockResolvedValue({ data: { user: regularUser, session }, error: null });
    expect(await supabaseSignIn(regularUser.email, "password")).toBeNull();
    mocks.token = "valid-user-token";
    mocks.getUser.mockResolvedValue({ data: { user: regularUser }, error: null });
    expect(await currentAdmin()).toBeNull();
  });

  it("denies bad credentials and expired login sessions", async () => {
    mocks.signIn.mockResolvedValueOnce({ data: { user: null, session: null }, error: new Error("bad credentials") });
    expect(await supabaseSignIn(adminUser.email, "wrong")).toBeNull();
    mocks.signIn.mockResolvedValueOnce({ data: { user: adminUser, session: { ...session, expires_in: 0 } }, error: null });
    expect(await supabaseSignIn(adminUser.email, "password")).toBeNull();
  });

  it("checks the verified Supabase user and live admin role for every request", async () => {
    expect(await currentAdmin()).toBeNull();
    expect(mocks.getUser).not.toHaveBeenCalled();
    mocks.token = "supabase-token";
    mocks.getUser.mockResolvedValueOnce({ data: { user: adminUser }, error: null });
    expect(await currentAdmin()).toBe(adminUser.email);
    expect(mocks.getUser).toHaveBeenCalledWith("supabase-token");
    mocks.getUser.mockResolvedValueOnce({ data: { user: { ...adminUser, app_metadata: {} } }, error: null });
    expect(await currentAdmin()).toBeNull();
    expect(mocks.getUser).toHaveBeenCalledTimes(2);
  });

  it("fails closed on invalid/expired tokens and Auth outages", async () => {
    mocks.token = "invalid-token";
    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: new Error("expired") });
    expect(await currentAdmin()).toBeNull();
    mocks.getUser.mockRejectedValueOnce(new Error("network"));
    expect(await currentAdmin()).toBeNull();
  });

  it("never falls back to legacy password or session environment variables", async () => {
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("FUNDRAISER_ADMIN_PASSWORD", "legacy-password");
    vi.stubEnv("FUNDRAISER_SESSION_SECRET", "legacy-secret-with-at-least-32-characters");
    vi.stubEnv("FUNDRAISER_ADMIN_EMAILS", adminUser.email);
    mocks.token = "legacy-hmac-cookie";
    expect(supabaseAuthConfigured()).toBe(false);
    expect(await supabaseSignIn(adminUser.email, "legacy-password")).toBeNull();
    expect(await currentAdmin()).toBeNull();
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
});
