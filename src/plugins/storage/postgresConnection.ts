import { assertValidNamespace, type StorageConnection } from "./StorageConnection.js";
import type { KeyValueStore } from "./KeyValueStore.js";

export async function connectPostgres(url: string): Promise<StorageConnection> {
  let Pool: typeof import("pg").Pool;
  try {
    ({ Pool } = await import("pg"));
  } catch (error) {
    throw new Error('PostgreSQL storage requires "pg". Run `pnpm add pg` in your project.', {
      cause: error,
    });
  }

  const pool = new Pool({ connectionString: url });
  const ensuredTables = new Set<string>();

  async function ensureTable(name: string): Promise<void> {
    if (ensuredTables.has(name)) return;
    await pool.query(
      `CREATE TABLE IF NOT EXISTS "${name}" (key TEXT PRIMARY KEY, value JSONB NOT NULL)`,
    );
    ensuredTables.add(name);
  }

  return {
    namespace<T>(name: string): KeyValueStore<T> {
      assertValidNamespace(name);

      return {
        async get(key) {
          await ensureTable(name);
          const result = await pool.query<{ value: T }>(
            `SELECT value FROM "${name}" WHERE key = $1`,
            [key],
          );
          return result.rows[0]?.value ?? null;
        },
        async set(key, value) {
          await ensureTable(name);
          await pool.query(
            `INSERT INTO "${name}" (key, value) VALUES ($1, $2::jsonb)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
            [key, JSON.stringify(value)],
          );
        },
        async setIfNotExists(key, value) {
          await ensureTable(name);
          const result = await pool.query(
            `INSERT INTO "${name}" (key, value) VALUES ($1, $2::jsonb)
             ON CONFLICT (key) DO NOTHING
             RETURNING key`,
            [key, JSON.stringify(value)],
          );
          return (result.rowCount ?? 0) > 0;
        },
      };
    },

    async close() {
      await pool.end();
    },
  };
}
