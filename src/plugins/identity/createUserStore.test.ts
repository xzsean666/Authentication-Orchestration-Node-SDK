import { describe, expect, it } from "vitest";
import type { IdentityRecord } from "../../core/UserStore.js";
import type { KeyValueStore } from "../storage/KeyValueStore.js";
import type { StorageConnection } from "../storage/StorageConnection.js";
import { createUserStore } from "./createUserStore.js";

function fakeStorage(): StorageConnection {
  const tables = new Map<string, Map<string, unknown>>();

  return {
    namespace<T>(name: string): KeyValueStore<T> {
      if (!tables.has(name)) tables.set(name, new Map());
      const table = tables.get(name)!;
      return {
        async get(key) {
          return (table.get(key) as T) ?? null;
        },
        async set(key, value) {
          table.set(key, value);
        },
        async setIfNotExists(key, value) {
          if (table.has(key)) return false;
          table.set(key, value);
          return true;
        },
      };
    },
    async close() {},
  };
}

describe("createUserStore", () => {
  it("creates a new identity on first findOrCreate", async () => {
    const store = createUserStore(fakeStorage());

    const record = await store.findOrCreate({
      provider: "local",
      providerUserId: "a@example.com",
      email: "a@example.com",
    });

    expect(record.id).toBeTruthy();
    expect(record.provider).toBe("local");
    expect(record.metadata).toEqual({});
  });

  it("returns the same id on a repeat login with the same provider identity", async () => {
    const store = createUserStore(fakeStorage());

    const first = await store.findOrCreate({ provider: "local", providerUserId: "a@example.com" });
    const second = await store.findOrCreate({ provider: "local", providerUserId: "a@example.com" });

    expect(second.id).toBe(first.id);
  });

  it("refreshes profile fields but never touches metadata on repeat login", async () => {
    const store = createUserStore(fakeStorage());

    const first = await store.findOrCreate({
      provider: "local",
      providerUserId: "a@example.com",
      email: "old@example.com",
    });
    await store.updateMetadata(first.id, { plan: "pro" });

    const second = await store.findOrCreate({
      provider: "local",
      providerUserId: "a@example.com",
      email: "new@example.com",
    });

    expect(second.email).toBe("new@example.com");
    expect(second.metadata).toEqual({ plan: "pro" });
  });

  it("different providers with the same providerUserId are different identities", async () => {
    const store = createUserStore(fakeStorage());

    const local = await store.findOrCreate({ provider: "local", providerUserId: "x" });
    const supabase = await store.findOrCreate({ provider: "supabase", providerUserId: "x" });

    expect(local.id).not.toBe(supabase.id);
  });

  it("getById returns null for an unknown id", async () => {
    const store = createUserStore(fakeStorage());
    expect(await store.getById("missing")).toBeNull();
  });

  it("updateMetadata shallow-merges into existing metadata", async () => {
    const store = createUserStore(fakeStorage());
    const record = await store.findOrCreate({
      provider: "local",
      providerUserId: "a",
      metadata: { plan: "free", region: "us" },
    });

    const updated = await store.updateMetadata(record.id, { plan: "pro" });

    expect(updated?.metadata).toEqual({ plan: "pro", region: "us" });
  });

  it("updateMetadata returns null for an unknown id", async () => {
    const store = createUserStore(fakeStorage());
    expect(await store.updateMetadata("missing", { plan: "pro" })).toBeNull();
  });

  it("assigns tokenVersion 0 to a newly created identity", async () => {
    const store = createUserStore(fakeStorage());
    const record = await store.findOrCreate({ provider: "local", providerUserId: "a" });
    expect(record.tokenVersion).toBe(0);
  });

  it("revokeSessions increments tokenVersion", async () => {
    const store = createUserStore(fakeStorage());
    const record = await store.findOrCreate({ provider: "local", providerUserId: "a" });

    const revoked = await store.revokeSessions(record.id);
    expect(revoked?.tokenVersion).toBe(1);

    const revokedAgain = await store.revokeSessions(record.id);
    expect(revokedAgain?.tokenVersion).toBe(2);
  });

  it("revokeSessions returns null for an unknown id", async () => {
    const store = createUserStore(fakeStorage());
    expect(await store.revokeSessions("missing")).toBeNull();
  });

  it("concurrent first-time findOrCreate for the same identity does not create orphan records", async () => {
    const store = createUserStore(fakeStorage());

    const [first, second] = await Promise.all([
      store.findOrCreate({ provider: "local", providerUserId: "race@example.com" }),
      store.findOrCreate({ provider: "local", providerUserId: "race@example.com" }),
    ]);

    expect(second.id).toBe(first.id);

    // A third, sequential call must resolve to the same identity too (no dangling pointer).
    const third = await store.findOrCreate({ provider: "local", providerUserId: "race@example.com" });
    expect(third.id).toBe(first.id);
  });

  it("findOrCreate waits for the winner's record to land instead of racing ahead of it", async () => {
    const storage = fakeStorage();
    const store = createUserStore(storage);
    const identities = storage.namespace<string>("auth_sdk_identities");
    const users = storage.namespace<IdentityRecord>("auth_sdk_users");
    const key = "local:slow-winner@example.com";

    // Simulate another process having already claimed the identity pointer
    // but not yet finished writing the corresponding users record.
    await identities.set(key, "winner-id");

    const findOrCreatePromise = store.findOrCreate({
      provider: "local",
      providerUserId: "slow-winner@example.com",
    });

    // Land the winner's record shortly after, well within the retry window.
    setTimeout(() => {
      void users.set("winner-id", {
        id: "winner-id",
        provider: "local",
        providerUserId: "slow-winner@example.com",
        metadata: {},
        tokenVersion: 0,
      });
    }, 5);

    const result = await findOrCreatePromise;
    expect(result.id).toBe("winner-id");

    // The pointer must not have been stolen/overwritten while waiting.
    expect(await identities.get(key)).toBe("winner-id");
  });

  it("findOrCreate self-heals a permanently dangling identities pointer after exhausting retries", async () => {
    const storage = fakeStorage();
    const store = createUserStore(storage);
    const identities = storage.namespace<string>("auth_sdk_identities");
    const key = "local:dangling@example.com";

    // A pointer with no backing users record (e.g. left over from a deleted record).
    await identities.set(key, "ghost-id");

    const record = await store.findOrCreate({ provider: "local", providerUserId: "dangling@example.com" });

    expect(record.id).not.toBe("ghost-id");
    expect(await identities.get(key)).toBe(record.id);
  });

  it("getById defaults tokenVersion to 0 for a legacy record missing the field", async () => {
    const storage = fakeStorage();
    const store = createUserStore(storage);
    const users = storage.namespace<IdentityRecord>("auth_sdk_users");

    await users.set("legacy-id", {
      id: "legacy-id",
      provider: "local",
      providerUserId: "legacy@example.com",
      metadata: {},
    } as IdentityRecord);

    const record = await store.getById("legacy-id");
    expect(record?.tokenVersion).toBe(0);
  });

  it("revokeSessions treats a legacy record's missing tokenVersion as 0", async () => {
    const storage = fakeStorage();
    const store = createUserStore(storage);
    const users = storage.namespace<IdentityRecord>("auth_sdk_users");

    await users.set("legacy-id", {
      id: "legacy-id",
      provider: "local",
      providerUserId: "legacy@example.com",
      metadata: {},
    } as IdentityRecord);

    const revoked = await store.revokeSessions("legacy-id");
    expect(revoked?.tokenVersion).toBe(1);
  });
});
