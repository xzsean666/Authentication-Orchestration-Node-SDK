export interface FindOrCreateInput {
  provider: string;
  providerUserId: string;
  email?: string;
  phone?: string;
  username?: string;
  avatar?: string;
  metadata?: Record<string, unknown>;
}

export interface IdentityRecord {
  id: string;
  provider: string;
  providerUserId: string;
  email?: string;
  phone?: string;
  username?: string;
  avatar?: string;
  metadata: Record<string, unknown>;
}

/**
 * Core 只定义这个接口，不实现它——具体实现由 Plugin 层提供
 * (见 src/plugins/identity/createUserStore.ts)，与 providers/base 定义
 * 接口、providers/local 提供实现是同一个模式。
 */
export interface UserStore {
  findOrCreate(input: FindOrCreateInput): Promise<IdentityRecord>;
  getById(id: string): Promise<IdentityRecord | null>;
  updateMetadata(id: string, patch: Record<string, unknown>): Promise<IdentityRecord | null>;
}
