import { randomUUID } from "node:crypto";
import type { FindOrCreateInput, IdentityRecord, UserStore } from "../../core/UserStore.js";
import type { StorageConnection } from "../storage/StorageConnection.js";

const USERS_NAMESPACE = "auth_sdk_users";
const IDENTITIES_NAMESPACE = "auth_sdk_identities";

// 抢占 identities 指针和写入 users 记录是两次独立的存储调用，不在一个事务里。
// 输了抢占的一方查 users 记录时，赢家可能还没写完（尤其是 postgres/mongo 这种有
// 真实网络往返延迟的后端）。带几次短暂退避重试，避免把"还没写完"误判成"悬空指针"。
const WINNER_LOOKUP_RETRIES = 3;
const WINNER_LOOKUP_DELAY_MS = 15;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function identityKey(provider: string, providerUserId: string): string {
  return `${provider}:${providerUserId}`;
}

export function createUserStore(storage: StorageConnection): UserStore {
  const users = storage.namespace<IdentityRecord>(USERS_NAMESPACE);
  const identities = storage.namespace<string>(IDENTITIES_NAMESPACE);

  async function refreshExisting(
    existingId: string,
    input: FindOrCreateInput,
  ): Promise<IdentityRecord | null> {
    const existing = await users.get(existingId);
    if (!existing) return null;

    // profile 字段用最新的刷新，metadata/tokenVersion 只能分别通过 updateMetadata/revokeSessions 显式修改。
    // tokenVersion 用 ?? 0 兜底：防止读到这次改动之前写入、还没有这个字段的历史记录时算出 NaN/undefined。
    const refreshed: IdentityRecord = {
      ...existing,
      email: input.email ?? existing.email,
      phone: input.phone ?? existing.phone,
      username: input.username ?? existing.username,
      avatar: input.avatar ?? existing.avatar,
      tokenVersion: existing.tokenVersion ?? 0,
    };
    await users.set(existingId, refreshed);
    return refreshed;
  }

  async function findWinner(key: string, input: FindOrCreateInput): Promise<IdentityRecord | null> {
    for (let attempt = 0; attempt < WINNER_LOOKUP_RETRIES; attempt++) {
      const winnerId = await identities.get(key);
      const winner = winnerId ? await refreshExisting(winnerId, input) : null;
      if (winner) return winner;
      if (attempt < WINNER_LOOKUP_RETRIES - 1) await sleep(WINNER_LOOKUP_DELAY_MS);
    }
    return null;
  }

  return {
    async findOrCreate(input: FindOrCreateInput): Promise<IdentityRecord> {
      const key = identityKey(input.provider, input.providerUserId);
      const existingId = await identities.get(key);

      if (existingId) {
        const refreshed = await refreshExisting(existingId, input);
        if (refreshed) return refreshed;
      }

      // 走到这里说明这个身份还没有一条有效记录。先原子抢占 identities 指针
      // （setIfNotExists），而不是"先查后写"——避免并发首次登录同一个
      // provider+providerUserId 时产生两条互相不知道对方存在的孤儿 IdentityRecord。
      const candidateId = randomUUID();
      const claimed = await identities.setIfNotExists(key, candidateId);

      if (!claimed) {
        // 抢占失败：并发的另一次调用已经赢得了创建，跟着它的记录走。
        // 带重试是因为赢家可能刚抢占完指针、还没写完 users 记录（见上面 findWinner 的注释）。
        const winner = await findWinner(key, input);
        if (winner) return winner;
        // 重试耗尽仍查不到 winner 记录（指针悬空，比如记录被并发删除）：
        // 用我们自己创建的记录纠正指针，避免永久卡在一个坏指针上。
      }

      const record: IdentityRecord = {
        id: candidateId,
        provider: input.provider,
        providerUserId: input.providerUserId,
        email: input.email,
        phone: input.phone,
        username: input.username,
        avatar: input.avatar,
        metadata: input.metadata ?? {},
        tokenVersion: 0,
      };
      await users.set(candidateId, record);
      if (!claimed) {
        await identities.set(key, candidateId);
      }
      return record;
    },

    async getById(id: string): Promise<IdentityRecord | null> {
      const existing = await users.get(id);
      if (!existing) return null;
      // 兜底：这次改动之前写入、没有 tokenVersion 字段的历史记录按 0 处理。
      return existing.tokenVersion === undefined ? { ...existing, tokenVersion: 0 } : existing;
    },

    async updateMetadata(
      id: string,
      patch: Record<string, unknown>,
    ): Promise<IdentityRecord | null> {
      const existing = await users.get(id);
      if (!existing) return null;

      const updated: IdentityRecord = {
        ...existing,
        metadata: { ...existing.metadata, ...patch },
        tokenVersion: existing.tokenVersion ?? 0,
      };
      await users.set(id, updated);
      return updated;
    },

    async revokeSessions(id: string): Promise<IdentityRecord | null> {
      const existing = await users.get(id);
      if (!existing) return null;

      const updated: IdentityRecord = { ...existing, tokenVersion: (existing.tokenVersion ?? 0) + 1 };
      await users.set(id, updated);
      return updated;
    },
  };
}
