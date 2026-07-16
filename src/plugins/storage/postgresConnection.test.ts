import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
const end = vi.fn();

vi.mock("pg", () => ({
  Pool: vi.fn().mockImplementation(function PoolMock() {
    return { query, end };
  }),
}));

const { connectPostgres } = await import("./postgresConnection.js");

describe("postgresConnection", () => {
  beforeEach(() => {
    query.mockReset();
    end.mockReset();
  });

  it("creates the table on first access and reads/writes through parameterized queries", async () => {
    query.mockResolvedValue({ rows: [] });
    const storage = await connectPostgres("postgres://example");
    const kv = storage.namespace<{ n: number }>("things");

    await kv.get("a");

    expect(query).toHaveBeenCalledWith(expect.stringContaining('CREATE TABLE IF NOT EXISTS "things"'));
    expect(query).toHaveBeenCalledWith(expect.stringContaining("SELECT value"), ["a"]);

    await kv.set("a", { n: 1 });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO"), [
      "a",
      JSON.stringify({ n: 1 }),
    ]);
  });

  it("returns null when no row matches", async () => {
    query.mockResolvedValue({ rows: [] });
    const storage = await connectPostgres("postgres://example");
    const kv = storage.namespace("things");

    expect(await kv.get("missing")).toBeNull();
  });

  it("returns the stored value when a row matches", async () => {
    query.mockImplementation((sql: string) =>
      sql.startsWith("SELECT")
        ? Promise.resolve({ rows: [{ value: { n: 42 } }] })
        : Promise.resolve({ rows: [] }),
    );
    const storage = await connectPostgres("postgres://example");
    const kv = storage.namespace<{ n: number }>("things");

    expect(await kv.get("a")).toEqual({ n: 42 });
  });

  it("rejects an invalid namespace name", async () => {
    query.mockResolvedValue({ rows: [] });
    const storage = await connectPostgres("postgres://example");

    expect(() => storage.namespace("bad;name")).toThrow(/Invalid storage namespace/);
  });

  it("close() ends the pool", async () => {
    query.mockResolvedValue({ rows: [] });
    const storage = await connectPostgres("postgres://example");

    await storage.close();
    expect(end).toHaveBeenCalled();
  });

  it("setIfNotExists returns true when the insert affects a row", async () => {
    query.mockImplementation((sql: string) =>
      sql.includes("RETURNING key")
        ? Promise.resolve({ rows: [{ key: "a" }], rowCount: 1 })
        : Promise.resolve({ rows: [] }),
    );
    const storage = await connectPostgres("postgres://example");
    const kv = storage.namespace<{ n: number }>("things");

    expect(await kv.setIfNotExists("a", { n: 1 })).toBe(true);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("ON CONFLICT (key) DO NOTHING"), [
      "a",
      JSON.stringify({ n: 1 }),
    ]);
  });

  it("setIfNotExists returns false when the key already exists (no row affected)", async () => {
    query.mockImplementation((sql: string) =>
      sql.includes("RETURNING key")
        ? Promise.resolve({ rows: [], rowCount: 0 })
        : Promise.resolve({ rows: [] }),
    );
    const storage = await connectPostgres("postgres://example");
    const kv = storage.namespace<{ n: number }>("things");

    expect(await kv.setIfNotExists("a", { n: 1 })).toBe(false);
  });
});
