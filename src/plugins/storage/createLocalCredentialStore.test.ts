import { describe, expect, it } from "vitest";
import type { StoredCredential } from "../../providers/local/LocalProvider.js";
import { createLocalCredentialStore } from "./createLocalCredentialStore.js";
import type { KeyValueStore } from "./KeyValueStore.js";

function fakeKv(): KeyValueStore<StoredCredential> {
  const store = new Map<string, StoredCredential>();
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value) {
      store.set(key, value);
    },
  };
}

describe("createLocalCredentialStore", () => {
  it("createCredential stores the hash and returns an AuthUser", async () => {
    const kv = fakeKv();
    const store = createLocalCredentialStore(kv);

    const user = await store.createCredential("a@example.com", "hashed-value");

    expect(user).toMatchObject({ provider: "local", providerUserId: "a@example.com" });
    expect(await store.findCredential("a@example.com")).toMatchObject({ passwordHash: "hashed-value" });
  });

  it("findCredential returns null for an unknown identifier", async () => {
    const store = createLocalCredentialStore(fakeKv());
    expect(await store.findCredential("missing@example.com")).toBeNull();
  });
});
