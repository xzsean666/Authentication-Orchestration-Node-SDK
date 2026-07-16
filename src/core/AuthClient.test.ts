import { describe, expect, it } from "vitest";
import type { AuthProvider } from "../providers/base/AuthProvider.js";
import { AuthClient } from "./AuthClient.js";
import { AuthError } from "./Errors.js";
import type { IdentityRecord, UserStore } from "./UserStore.js";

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
  };
}

describe("AuthClient", () => {
  it("login() returns a unified identity and a session token", async () => {
    const local = fakeProvider("local");
    const auth = new AuthClient({ secret: "s", providers: [local], userStore: inMemoryUserStore() });

    const { user, session } = await auth.login("local", { identifier: "a", password: "b" });

    expect(user.id).toBeTruthy();
    expect(typeof session).toBe("string");
  });

  it("repeat logins resolve to the same identity id", async () => {
    const local = fakeProvider("local", {
      login: async () => ({ provider: "local", providerUserId: "same-user" }),
    });
    const auth = new AuthClient({ secret: "s", providers: [local], userStore: inMemoryUserStore() });

    const first = await auth.login("local", {});
    const second = await auth.login("local", {});

    expect(second.user.id).toBe(first.user.id);
  });

  it("verifySession() round-trips back to the same identity", async () => {
    const local = fakeProvider("local");
    const auth = new AuthClient({ secret: "s", providers: [local], userStore: inMemoryUserStore() });

    const { user, session } = await auth.login("local", {});
    const verified = await auth.verifySession(session);

    expect(verified.id).toBe(user.id);
  });

  it("verifySession() rejects a garbage token with AuthError(TOKEN_INVALID)", async () => {
    const auth = new AuthClient({
      secret: "s",
      providers: [fakeProvider("local")],
      userStore: inMemoryUserStore(),
    });

    await expect(auth.verifySession("garbage")).rejects.toBeInstanceOf(AuthError);
  });

  it("updateMetadata() shallow-merges and getUser() reflects the change", async () => {
    const local = fakeProvider("local");
    const auth = new AuthClient({ secret: "s", providers: [local], userStore: inMemoryUserStore() });

    const { user } = await auth.login("local", {});
    await auth.updateMetadata(user.id, { plan: "pro" });

    const fetched = await auth.getUser(user.id);
    expect(fetched?.metadata).toEqual({ plan: "pro" });
  });

  it("updateMetadata() throws USER_NOT_FOUND for an unknown id", async () => {
    const auth = new AuthClient({
      secret: "s",
      providers: [fakeProvider("local")],
      userStore: inMemoryUserStore(),
    });

    await expect(auth.updateMetadata("missing", { plan: "pro" })).rejects.toMatchObject({
      code: "USER_NOT_FOUND",
    });
  });

  it("login() with an unregistered provider throws PROVIDER_NOT_FOUND", async () => {
    const auth = new AuthClient({
      secret: "s",
      providers: [fakeProvider("local")],
      userStore: inMemoryUserStore(),
    });

    await expect(auth.login("github", {})).rejects.toMatchObject({ code: "PROVIDER_NOT_FOUND" });
  });
});
