import { describe, expect, it } from "vitest";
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
});
