import { describe, expect, it } from "vitest";
import { LocalProvider, type StoredCredential } from "./LocalProvider.js";

function createInMemoryLocalProvider() {
  const store = new Map<string, StoredCredential>();

  const provider = new LocalProvider({
    async findCredential(identifier) {
      return store.get(identifier) ?? null;
    },
    async createCredential(identifier, passwordHash) {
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

  it("rejects an incorrect password with INVALID_PASSWORD", async () => {
    const { provider } = createInMemoryLocalProvider();
    await provider.register({ identifier: "a@example.com", password: "hunter2" });

    await expect(
      provider.login({ identifier: "a@example.com", password: "wrong" }),
    ).rejects.toMatchObject({ code: "INVALID_PASSWORD" });
  });

  it("rejects an unknown identifier with USER_NOT_FOUND", async () => {
    const { provider } = createInMemoryLocalProvider();

    await expect(
      provider.login({ identifier: "missing@example.com", password: "hunter2" }),
    ).rejects.toMatchObject({ code: "USER_NOT_FOUND" });
  });
});
