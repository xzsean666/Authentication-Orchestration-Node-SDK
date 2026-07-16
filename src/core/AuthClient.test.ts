import { describe, expect, it, vi } from "vitest";
import type { AuthProvider } from "../providers/base/AuthProvider.js";
import { AuthClient } from "./AuthClient.js";
import { AuthError } from "./Errors.js";
import type { RateLimiter } from "./RateLimiter.js";
import type { IdentityRecord, UserStore } from "./UserStore.js";

const SECRET = "x".repeat(32);

function fakeProvider(name: string, behavior: Partial<AuthProvider> = {}): AuthProvider {
  return {
    name,
    login: async () => ({ provider: name, providerUserId: "1" }),
    register: async () => ({ provider: name, providerUserId: "1" }),
    verify: async () => ({ provider: name, providerUserId: "1" }),
    ...behavior,
  };
}

function inMemoryUserStore(): UserStore {
  const byId = new Map<string, IdentityRecord>();
  const byIdentity = new Map<string, string>();
  let counter = 0;

  return {
    async findOrCreate(input) {
      const key = `${input.provider}:${input.providerUserId}`;
      const existingId = byIdentity.get(key);
      if (existingId) {
        const existing = byId.get(existingId)!;
        const refreshed = { ...existing, email: input.email ?? existing.email };
        byId.set(existingId, refreshed);
        return refreshed;
      }
      const id = `id-${++counter}`;
      const record: IdentityRecord = {
        id,
        provider: input.provider,
        providerUserId: input.providerUserId,
        email: input.email,
        metadata: input.metadata ?? {},
        tokenVersion: 0,
      };
      byId.set(id, record);
      byIdentity.set(key, id);
      return record;
    },
    async getById(id) {
      return byId.get(id) ?? null;
    },
    async updateMetadata(id, patch) {
      const existing = byId.get(id);
      if (!existing) return null;
      const updated = { ...existing, metadata: { ...existing.metadata, ...patch } };
      byId.set(id, updated);
      return updated;
    },
    async revokeSessions(id) {
      const existing = byId.get(id);
      if (!existing) return null;
      const updated = { ...existing, tokenVersion: existing.tokenVersion + 1 };
      byId.set(id, updated);
      return updated;
    },
  };
}

describe("AuthClient", () => {
  it("login() returns a unified identity and a session token", async () => {
    const local = fakeProvider("local");
    const auth = new AuthClient({ secret: SECRET, providers: [local], userStore: inMemoryUserStore() });

    const { user, session } = await auth.login("local", { identifier: "a", password: "b" });

    expect(user.id).toBeTruthy();
    expect(typeof session).toBe("string");
  });

  it("repeat logins resolve to the same identity id", async () => {
    const local = fakeProvider("local", {
      login: async () => ({ provider: "local", providerUserId: "same-user" }),
    });
    const auth = new AuthClient({ secret: SECRET, providers: [local], userStore: inMemoryUserStore() });

    const first = await auth.login("local", {});
    const second = await auth.login("local", {});

    expect(second.user.id).toBe(first.user.id);
  });

  it("verifySession() round-trips back to the same identity", async () => {
    const local = fakeProvider("local");
    const auth = new AuthClient({ secret: SECRET, providers: [local], userStore: inMemoryUserStore() });

    const { user, session } = await auth.login("local", {});
    const verified = await auth.verifySession(session);

    expect(verified.id).toBe(user.id);
  });

  it("verifySession() rejects a garbage token with AuthError(TOKEN_INVALID)", async () => {
    const auth = new AuthClient({
      secret: SECRET,
      providers: [fakeProvider("local")],
      userStore: inMemoryUserStore(),
    });

    await expect(auth.verifySession("garbage")).rejects.toBeInstanceOf(AuthError);
  });

  it("updateMetadata() shallow-merges and getUser() reflects the change", async () => {
    const local = fakeProvider("local");
    const auth = new AuthClient({ secret: SECRET, providers: [local], userStore: inMemoryUserStore() });

    const { user } = await auth.login("local", {});
    await auth.updateMetadata(user.id, { plan: "pro" });

    const fetched = await auth.getUser(user.id);
    expect(fetched?.metadata).toEqual({ plan: "pro" });
  });

  it("updateMetadata() throws USER_NOT_FOUND for an unknown id", async () => {
    const auth = new AuthClient({
      secret: SECRET,
      providers: [fakeProvider("local")],
      userStore: inMemoryUserStore(),
    });

    await expect(auth.updateMetadata("missing", { plan: "pro" })).rejects.toMatchObject({
      code: "USER_NOT_FOUND",
    });
  });

  it("login() with an unregistered provider throws PROVIDER_NOT_FOUND", async () => {
    const auth = new AuthClient({
      secret: SECRET,
      providers: [fakeProvider("local")],
      userStore: inMemoryUserStore(),
    });

    await expect(auth.login("github", {})).rejects.toMatchObject({ code: "PROVIDER_NOT_FOUND" });
  });

  it("revokeSessions() invalidates previously issued sessions but not new ones", async () => {
    const local = fakeProvider("local");
    const auth = new AuthClient({ secret: SECRET, providers: [local], userStore: inMemoryUserStore() });

    const { user, session: oldSession } = await auth.login("local", {});
    await auth.revokeSessions(user.id);

    await expect(auth.verifySession(oldSession)).rejects.toMatchObject({ code: "SESSION_REVOKED" });

    const { session: newSession } = await auth.login("local", {});
    await expect(auth.verifySession(newSession)).resolves.toMatchObject({ id: user.id });
  });

  it("revokeSessions() throws USER_NOT_FOUND for an unknown id", async () => {
    const auth = new AuthClient({
      secret: SECRET,
      providers: [fakeProvider("local")],
      userStore: inMemoryUserStore(),
    });

    await expect(auth.revokeSessions("missing")).rejects.toMatchObject({ code: "USER_NOT_FOUND" });
  });

  it("login() is rejected with RATE_LIMITED when the injected RateLimiter denies the call", async () => {
    const providerLogin = vi.fn(async () => ({ provider: "local", providerUserId: "1" }));
    const local = fakeProvider("local", { login: providerLogin });
    const rateLimiter: RateLimiter = { consume: async () => false };
    const auth = new AuthClient({
      secret: SECRET,
      providers: [local],
      userStore: inMemoryUserStore(),
      rateLimiter,
    });

    await expect(auth.login("local", { identifier: "a", password: "b" })).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
    expect(providerLogin).not.toHaveBeenCalled();
  });

  it("login() proceeds normally when the injected RateLimiter allows the call", async () => {
    const local = fakeProvider("local");
    const rateLimiter: RateLimiter = { consume: async () => true };
    const auth = new AuthClient({
      secret: SECRET,
      providers: [local],
      userStore: inMemoryUserStore(),
      rateLimiter,
    });

    await expect(auth.login("local", {})).resolves.toMatchObject({ user: { provider: "local" } });
  });

  it("login() fails closed with RATE_LIMITED when the RateLimiter itself throws", async () => {
    const providerLogin = vi.fn(async () => ({ provider: "local", providerUserId: "1" }));
    const local = fakeProvider("local", { login: providerLogin });
    const rateLimiter: RateLimiter = {
      consume: async () => {
        throw new Error("redis connection lost");
      },
    };
    const auth = new AuthClient({
      secret: SECRET,
      providers: [local],
      userStore: inMemoryUserStore(),
      rateLimiter,
    });

    await expect(auth.login("local", { identifier: "a", password: "b" })).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
    expect(providerLogin).not.toHaveBeenCalled();
  });

  it("verifySession() tolerates a legacy identity record with no tokenVersion field", async () => {
    // A minimal UserStore stub simulating data persisted before tokenVersion existed:
    // getById returns a record whose tokenVersion field is simply absent.
    const legacyRecord = {
      id: "legacy-1",
      provider: "local",
      providerUserId: "1",
      metadata: {},
    } as IdentityRecord;
    const legacyUserStore: UserStore = {
      findOrCreate: async () => legacyRecord,
      getById: async (id) => (id === legacyRecord.id ? legacyRecord : null),
      updateMetadata: async () => null,
      revokeSessions: async () => null,
    };
    const local = fakeProvider("local");
    const auth = new AuthClient({ secret: SECRET, providers: [local], userStore: legacyUserStore });

    const { session } = await auth.login("local", {});

    await expect(auth.verifySession(session)).resolves.toMatchObject({ id: legacyRecord.id });
  });
});
