import { beforeEach, describe, expect, it, vi } from "vitest";

const signInWithPassword = vi.fn();
const signUp = vi.fn();
const getUser = vi.fn();

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: { signInWithPassword, signUp, getUser },
  }),
}));

const { SupabaseProvider } = await import("./SupabaseProvider.js");

function fakeUser(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "user-1",
    email: "a@example.com",
    phone: "",
    user_metadata: { plan: "free" },
    ...overrides,
  };
}

describe("SupabaseProvider", () => {
  beforeEach(() => {
    signInWithPassword.mockReset();
    signUp.mockReset();
    getUser.mockReset();
  });

  const provider = new SupabaseProvider({ url: "https://example.supabase.co", anonKey: "anon" });

  it("login() maps a successful signInWithPassword to AuthUser", async () => {
    signInWithPassword.mockResolvedValue({ data: { user: fakeUser() }, error: null });

    const user = await provider.login({ identifier: "a@example.com", password: "hunter2" });

    expect(user).toMatchObject({ provider: "supabase", providerUserId: "user-1", email: "a@example.com" });
  });

  it("login() converts a Supabase error into AuthError(PROVIDER_ERROR)", async () => {
    signInWithPassword.mockResolvedValue({ data: { user: null }, error: new Error("invalid credentials") });

    await expect(
      provider.login({ identifier: "a@example.com", password: "wrong" }),
    ).rejects.toMatchObject({ code: "PROVIDER_ERROR" });
  });

  it("verify() maps a successful getUser to AuthUser", async () => {
    getUser.mockResolvedValue({ data: { user: fakeUser() }, error: null });

    const user = await provider.verify({ token: "jwt-token" });

    expect(user.providerUserId).toBe("user-1");
  });

  it("verify() converts an invalid token into AuthError(TOKEN_INVALID)", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: new Error("token expired") });

    await expect(provider.verify({ token: "bad-token" })).rejects.toMatchObject({
      code: "TOKEN_INVALID",
    });
  });
});
