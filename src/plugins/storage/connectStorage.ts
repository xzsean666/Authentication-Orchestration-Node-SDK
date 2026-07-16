import { connectMongo } from "./mongoConnection.js";
import { connectPostgres } from "./postgresConnection.js";
import { connectSqlite } from "./sqliteConnection.js";
import type { StorageConnection } from "./StorageConnection.js";

export type StorageConfig =
  | { type: "sqlite"; url: string }
  | { type: "postgresql"; url: string }
  | { type: "mongodb"; url: string };

export function connectStorage(config: StorageConfig): Promise<StorageConnection> {
  switch (config.type) {
    case "sqlite":
      return connectSqlite(config.url);
    case "postgresql":
      return connectPostgres(config.url);
    case "mongodb":
      return connectMongo(config.url);
    default:
      throw new Error(`Unknown storage type: "${(config as { type: string }).type}"`);
  }
}
