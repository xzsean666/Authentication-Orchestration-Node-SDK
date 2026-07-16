import { describe, expect, it, vi } from "vitest";

vi.mock("better-sqlite3", () => {
  throw new Error("Cannot find module 'better-sqlite3'");
});

const { connectStorage } = await import("./connectStorage.js");

describe("connectStorage", () => {
  it("dispatches to the sqlite backend for type 'sqlite'", async () => {
    // better-sqlite3 is mocked to fail import above, so this exercises the
    // "driver package missing" error path and confirms dispatch reached sqlite.
    await expect(connectStorage({ type: "sqlite", url: ":memory:" })).rejects.toThrow(
      /pnpm add better-sqlite3/,
    );
  });

  it("throws a clear error for an unknown storage type", () => {
    expect(() =>
      connectStorage({ type: "unknown" } as never),
    ).toThrow(/Unknown storage type/);
  });
});
