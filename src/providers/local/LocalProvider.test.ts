import { describe, expect, it } from "vitest";
import { LocalProvider, type StoredCredential } from "./LocalProvider.js";

function createInMemoryLocalProvider() {
  const store = new Map<string, StoredCredential>();

  const provider = new LocalProvider({
    async findCredential(identifier) {
      return store.get(identifier) ?? null;
    },
    async createCredential(identifier, passwordHash) {
      if (store.has(identifier)) return null;
      const user = { provider: "local", providerUserId: identifier, email: identifier };
      store.set(identifier, { passwordHash, user });
      return user;
    },
  });

  return { provider, store };
}

describe("LocalProvider", () => {
  it("registers a user via createCredential and hashes the password", async () => {
    const { provider, store } = createInMemoryLocalProvider();

    const user = await provider.register({ identifier: "a@example.com", password: "hunter2" });

    expect(user.providerUserId).toBe("a@example.com");
    expect(store.get("a@example.com")?.passwordHash).not.toBe("hunter2");
  });

  it("logs in with the correct password", async () => {
    const { provider } = createInMemoryLocalProvider();
    await provider.register({ identifier: "a@example.com", password: "hunter2" });

    const user = await provider.login({ identifier: "a@example.com", password: "hunter2" });

    expect(user.providerUserId).toBe("a@example.com");
  });

  it("rejects an incorrect password with INVALID_CREDENTIALS", async () => {
    const { provider } = createInMemoryLocalProvider();
    await provider.register({ identifier: "a@example.com", password: "hunter2" });

    await expect(
      provider.login({ identifier: "a@example.com", password: "wrong" }),
    ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  });

  it("rejects an unknown identifier with the same INVALID_CREDENTIALS code (no user enumeration)", async () => {
    const { provider } = createInMemoryLocalProvider();

    await expect(
      provider.login({ identifier: "missing@example.com", password: "hunter2" }),
    ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  });

  it("rejects registering an identifier that is already taken with IDENTIFIER_TAKEN", async () => {
    const { provider, store } = createInMemoryLocalProvider();
    await provider.register({ identifier: "a@example.com", password: "original-password" });
    const originalHash = store.get("a@example.com")?.passwordHash;

    await expect(
      provider.register({ identifier: "a@example.com", password: "attacker-password" }),
    ).rejects.toMatchObject({ code: "IDENTIFIER_TAKEN" });

    // The original credential must be untouched: no silent account takeover via re-registration.
    expect(store.get("a@example.com")?.passwordHash).toBe(originalHash);
    await expect(
      provider.login({ identifier: "a@example.com", password: "original-password" }),
    ).resolves.toMatchObject({ providerUserId: "a@example.com" });
  });
});
