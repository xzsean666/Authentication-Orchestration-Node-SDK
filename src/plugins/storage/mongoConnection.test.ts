import { beforeEach, describe, expect, it, vi } from "vitest";

const findOne = vi.fn();
const updateOne = vi.fn();
const insertOne = vi.fn();
const close = vi.fn();
const connect = vi.fn();
const collection = vi.fn(() => ({ findOne, updateOne, insertOne }));
const db = vi.fn(() => ({ collection }));

vi.mock("mongodb", () => ({
  MongoClient: vi.fn().mockImplementation(function MongoClientMock() {
    return { connect, close, db };
  }),
}));

const { connectMongo } = await import("./mongoConnection.js");

describe("mongoConnection", () => {
  beforeEach(() => {
    findOne.mockReset();
    updateOne.mockReset();
    insertOne.mockReset();
    close.mockReset();
    connect.mockReset();
  });

  it("connects on creation and reads/writes through the collection", async () => {
    const storage = await connectMongo("mongodb://example");
    expect(connect).toHaveBeenCalled();

    const kv = storage.namespace<{ n: number }>("things");

    findOne.mockResolvedValue(null);
    expect(await kv.get("a")).toBeNull();
    expect(findOne).toHaveBeenCalledWith({ _id: "a" });

    await kv.set("a", { n: 1 });
    expect(updateOne).toHaveBeenCalledWith({ _id: "a" }, { $set: { value: { n: 1 } } }, { upsert: true });
  });

  it("returns the stored value when a document matches", async () => {
    const storage = await connectMongo("mongodb://example");
    const kv = storage.namespace<{ n: number }>("things");

    findOne.mockResolvedValue({ _id: "a", value: { n: 42 } });
    expect(await kv.get("a")).toEqual({ n: 42 });
  });

  it("rejects an invalid namespace name", async () => {
    const storage = await connectMongo("mongodb://example");
    expect(() => storage.namespace("bad;name")).toThrow(/Invalid storage namespace/);
  });

  it("close() closes the client", async () => {
    const storage = await connectMongo("mongodb://example");
    await storage.close();
    expect(close).toHaveBeenCalled();
  });

  it("setIfNotExists inserts and returns true for a new key", async () => {
    const storage = await connectMongo("mongodb://example");
    const kv = storage.namespace<{ n: number }>("things");

    insertOne.mockResolvedValue({ acknowledged: true });
    expect(await kv.setIfNotExists("a", { n: 1 })).toBe(true);
    expect(insertOne).toHaveBeenCalledWith({ _id: "a", value: { n: 1 } });
  });

  it("setIfNotExists returns false on a duplicate key error", async () => {
    const storage = await connectMongo("mongodb://example");
    const kv = storage.namespace<{ n: number }>("things");

    insertOne.mockRejectedValue(Object.assign(new Error("duplicate key"), { code: 11000 }));
    expect(await kv.setIfNotExists("a", { n: 1 })).toBe(false);
  });

  it("setIfNotExists rethrows non-duplicate-key errors", async () => {
    const storage = await connectMongo("mongodb://example");
    const kv = storage.namespace<{ n: number }>("things");

    insertOne.mockRejectedValue(new Error("connection lost"));
    await expect(kv.setIfNotExists("a", { n: 1 })).rejects.toThrow("connection lost");
  });
});
