import { randomUUID } from "node:crypto";
import type { FindOrCreateInput, IdentityRecord, UserStore } from "../../core/UserStore.js";
import type { StorageConnection } from "../storage/StorageConnection.js";

const USERS_NAMESPACE = "auth_sdk_users";
const IDENTITIES_NAMESPACE = "auth_sdk_identities";

function identityKey(provider: string, providerUserId: string): string {
  return `${provider}:${providerUserId}`;
}

export function createUserStore(storage: StorageConnection): UserStore {
  const users = storage.namespace<IdentityRecord>(USERS_NAMESPACE);
  const identities = storage.namespace<string>(IDENTITIES_NAMESPACE);

  return {
    async findOrCreate(input: FindOrCreateInput): Promise<IdentityRecord> {
      const key = identityKey(input.provider, input.providerUserId);
      const existingId = await identities.get(key);

      if (existingId) {
        const existing = await users.get(existingId);
        if (existing) {
          // profile 字段用最新的刷新，metadata 只能通过 updateMetadata 显式修改
          const refreshed: IdentityRecord = {
            ...existing,
            email: input.email ?? existing.email,
            phone: input.phone ?? existing.phone,
            username: input.username ?? existing.username,
            avatar: input.avatar ?? existing.avatar,
          };
          await users.set(existingId, refreshed);
          return refreshed;
        }
      }

      const record: IdentityRecord = {
        id: randomUUID(),
        provider: input.provider,
        providerUserId: input.providerUserId,
        email: input.email,
        phone: input.phone,
        username: input.username,
        avatar: input.avatar,
        metadata: input.metadata ?? {},
      };
      await users.set(record.id, record);
      await identities.set(key, record.id);
      return record;
    },

    getById(id: string): Promise<IdentityRecord | null> {
      return users.get(id);
    },

    async updateMetadata(
      id: string,
      patch: Record<string, unknown>,
    ): Promise<IdentityRecord | null> {
      const existing = await users.get(id);
      if (!existing) return null;

      const updated: IdentityRecord = { ...existing, metadata: { ...existing.metadata, ...patch } };
      await users.set(id, updated);
      return updated;
    },
  };
}
