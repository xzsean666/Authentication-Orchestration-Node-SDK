import { assertValidNamespace, type StorageConnection } from "./StorageConnection.js";
import type { KeyValueStore } from "./KeyValueStore.js";

interface KvDocument<T> {
  _id: string;
  value: T;
}

export async function connectMongo(url: string): Promise<StorageConnection> {
  let MongoClient: typeof import("mongodb").MongoClient;
  try {
    ({ MongoClient } = await import("mongodb"));
  } catch (error) {
    throw new Error('MongoDB storage requires "mongodb". Run `pnpm add mongodb` in your project.', {
      cause: error,
    });
  }

  const client = new MongoClient(url);
  await client.connect();
  const db = client.db();

  return {
    namespace<T>(name: string): KeyValueStore<T> {
      assertValidNamespace(name);
      const collection = db.collection<KvDocument<T>>(name);

      return {
        async get(key) {
          const doc = await collection.findOne({ _id: key });
          return doc ? doc.value : null;
        },
        async set(key, value) {
          await collection.updateOne({ _id: key }, { $set: { value } }, { upsert: true });
        },
        async setIfNotExists(key, value) {
          try {
            await collection.insertOne({ _id: key, value });
            return true;
          } catch (error) {
            const isDuplicateKeyError =
              typeof error === "object" && error !== null && "code" in error && error.code === 11000;
            if (isDuplicateKeyError) {
              return false;
            }
            throw error;
          }
        },
      };
    },

    async close() {
      await client.close();
    },
  };
}
