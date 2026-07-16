import { assertValidNamespace, type StorageConnection } from "./StorageConnection.js";
import type { KeyValueStore } from "./KeyValueStore.js";

type DatabaseConstructor = typeof import("better-sqlite3");

export async function connectSqlite(url: string): Promise<StorageConnection> {
  let DatabaseCtor: DatabaseConstructor;
  try {
    const imported = (await import("better-sqlite3")) as unknown as { default: DatabaseConstructor };
    DatabaseCtor = imported.default;
  } catch (error) {
    throw new Error(
      'SQLite storage requires "better-sqlite3". Run `pnpm add better-sqlite3` in your project.',
      { cause: error },
    );
  }

  const db = new DatabaseCtor(url);
  const ensuredTables = new Set<string>();

  function ensureTable(name: string): void {
    if (ensuredTables.has(name)) return;
    db.exec(`CREATE TABLE IF NOT EXISTS "${name}" (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    ensuredTables.add(name);
  }

  return {
    namespace<T>(name: string): KeyValueStore<T> {
      assertValidNamespace(name);
      ensureTable(name);
      const getStmt = db.prepare<[string], { value: string }>(
        `SELECT value FROM "${name}" WHERE key = ?`,
      );
      const setStmt = db.prepare<[string, string]>(
        `INSERT INTO "${name}" (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      );
      const setIfNotExistsStmt = db.prepare<[string, string]>(
        `INSERT INTO "${name}" (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING`,
      );

      return {
        async get(key) {
          const row = getStmt.get(key);
          return row ? (JSON.parse(row.value) as T) : null;
        },
        async set(key, value) {
          setStmt.run(key, JSON.stringify(value));
        },
        async setIfNotExists(key, value) {
          const result = setIfNotExistsStmt.run(key, JSON.stringify(value));
          return result.changes > 0;
        },
      };
    },

    async close() {
      db.close();
    },
  };
}
