import { randomUUID } from "node:crypto";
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
  /** 返回 null 表示 identifier 已存在，未创建（调用方必须保证这一步是原子的，不能先查后写）。 */
  createCredential(identifier: string, passwordHash: string): Promise<AuthUser | null>;
  saltRounds?: number;
}

export class LocalProvider implements PasswordProvider {
  readonly name = PROVIDER_NAMES.LOCAL;

  private readonly config: LocalProviderConfig;
  private readonly bcrypt: ReturnType<typeof createBcryptAdapter>;
  /**
   * 账号不存在时仍然与这个常量哈希做一次 compare，让"账号不存在"和"密码错误"
   * 耗时基本一致，避免通过响应时间枚举已注册账号（CWE-208）。
   */
  private readonly dummyHash: Promise<string>;

  constructor(config: LocalProviderConfig) {
    this.config = config;
    this.bcrypt = createBcryptAdapter(config.saltRounds);
    this.dummyHash = this.bcrypt.hash(randomUUID());
  }

  async register(input: PasswordCredential): Promise<AuthUser> {
    const passwordHash = await this.bcrypt.hash(input.password);
    const user = await this.config.createCredential(input.identifier, passwordHash);
    if (!user) {
      throw new AuthError("IDENTIFIER_TAKEN", `An account already exists for "${input.identifier}"`, {
        provider: this.name,
      });
    }
    return user;
  }

  async login(input: PasswordCredential): Promise<AuthUser> {
    const stored = await this.config.findCredential(input.identifier);
    const hashToCompare = stored ? stored.passwordHash : await this.dummyHash;
    const passwordMatches = await this.bcrypt.compare(input.password, hashToCompare);

    if (!stored || !passwordMatches) {
      throw new AuthError("INVALID_CREDENTIALS", "Identifier or password is incorrect", {
        provider: this.name,
      });
    }

    return stored.user;
  }

  verify(input: PasswordCredential): Promise<AuthUser> {
    return this.login(input);
  }
}
