import { describe, expect, it } from "vitest";
import { connectSqlite } from "./sqliteConnection.js";

describe("sqliteConnection", () => {
  it("round-trips values through a real in-memory database", async () => {
    const storage = await connectSqlite(":memory:");
    const kv = storage.namespace<{ n: number }>("things");

    expect(await kv.get("a")).toBeNull();

    await kv.set("a", { n: 1 });
    expect(await kv.get("a")).toEqual({ n: 1 });

    await kv.set("a", { n: 2 });
    expect(await kv.get("a")).toEqual({ n: 2 });

    await storage.close();
  });

  it("keeps separate namespaces from colliding", async () => {
    const storage = await connectSqlite(":memory:");
    const users = storage.namespace<string>("users");
    const sessions = storage.namespace<string>("sessions");

    await users.set("k", "user-value");
    await sessions.set("k", "session-value");

    expect(await users.get("k")).toBe("user-value");
    expect(await sessions.get("k")).toBe("session-value");

    await storage.close();
  });

  it("rejects a namespace name with invalid characters", async () => {
    const storage = await connectSqlite(":memory:");

    expect(() => storage.namespace("bad name; DROP TABLE users")).toThrow(/Invalid storage namespace/);

    await storage.close();
  });

  it("setIfNotExists inserts a new key and returns true", async () => {
    const storage = await connectSqlite(":memory:");
    const kv = storage.namespace<{ n: number }>("things");

    expect(await kv.setIfNotExists("a", { n: 1 })).toBe(true);
    expect(await kv.get("a")).toEqual({ n: 1 });

    await storage.close();
  });

  it("setIfNotExists returns false and does not overwrite an existing key", async () => {
    const storage = await connectSqlite(":memory:");
    const kv = storage.namespace<{ n: number }>("things");

    await kv.set("a", { n: 1 });
    expect(await kv.setIfNotExists("a", { n: 2 })).toBe(false);
    expect(await kv.get("a")).toEqual({ n: 1 });

    await storage.close();
  });
});
