import { createBcryptAdapter } from "../../adapters/bcrypt/index.js";
import { PROVIDER_NAMES } from "../../core/Constants.js";
import { AuthError } from "../../core/Errors.js";
import type { AuthUser } from "../../core/Types.js";
import type { PasswordCredential, PasswordProvider } from "../base/PasswordProvider.js";

export interface StoredCredential {
  passwordHash: string;
  user: AuthUser;
}

/**
 * LocalProvider 不直接连数据库（Provider 无状态原则）：
 * 具体存储由业务层通过这两个回调注入，LocalProvider 只做哈希与校验。
 */
export interface LocalProviderConfig {
  findCredential(identifier: string): Promise<StoredCredential | null>;
  createCredential(identifier: string, passwordHash: string): Promise<AuthUser>;
  saltRounds?: number;
}

export class LocalProvider implements PasswordProvider {
  readonly name = PROVIDER_NAMES.LOCAL;

  private readonly config: LocalProviderConfig;
  private readonly bcrypt: ReturnType<typeof createBcryptAdapter>;

  constructor(config: LocalProviderConfig) {
    this.config = config;
    this.bcrypt = createBcryptAdapter(config.saltRounds);
  }

  async register(input: PasswordCredential): Promise<AuthUser> {
    const passwordHash = await this.bcrypt.hash(input.password);
    return this.config.createCredential(input.identifier, passwordHash);
  }

  async login(input: PasswordCredential): Promise<AuthUser> {
    const stored = await this.config.findCredential(input.identifier);
    if (!stored) {
      throw new AuthError("USER_NOT_FOUND", `No local user found for "${input.identifier}"`, {
        provider: this.name,
      });
    }

    const passwordMatches = await this.bcrypt.compare(input.password, stored.passwordHash);
    if (!passwordMatches) {
      throw new AuthError("INVALID_PASSWORD", "Password does not match", {
        provider: this.name,
      });
    }

    return stored.user;
  }

  verify(input: PasswordCredential): Promise<AuthUser> {
    return this.login(input);
  }
}
