import { login } from "../auth/login.js";
import { register } from "../auth/register.js";
import { verify } from "../auth/verify.js";
import { validateConfig } from "./Config.js";
import { createContext, type Context } from "./Context.js";
import { AuthError } from "./Errors.js";
import { ProviderManager } from "./ProviderManager.js";
import type { AuthClientConfig, AuthUser } from "./Types.js";
import type { IdentityRecord, UserStore } from "./UserStore.js";

export interface AuthResult {
  user: IdentityRecord;
  session: string;
}

const DEFAULT_SESSION_EXPIRES_IN = "7d";

export class AuthClient {
  private readonly ctx: Context;
  private readonly providers: ProviderManager;
  private readonly userStore: UserStore;
  private readonly sessionExpiresIn: string;

  constructor(config: AuthClientConfig) {
    validateConfig(config);
    this.ctx = createContext(config);
    this.providers = new ProviderManager(config.providers);
    this.userStore = config.userStore;
    this.sessionExpiresIn = config.session?.expiresIn ?? DEFAULT_SESSION_EXPIRES_IN;
  }

  async login(providerName: string, input: unknown): Promise<AuthResult> {
    if (this.ctx.rateLimiter) {
      const allowed = await this.consumeRateLimit(providerName, input);
      if (!allowed) {
        throw new AuthError("RATE_LIMITED", "Too many login attempts, please try again later", {
          provider: providerName,
        });
      }
    }
    return this.authenticate(() => login(this.ctx, this.providers, providerName, input));
  }

  /**
   * 调用注入的 RateLimiter，失败时 fail-closed（当作限流拒绝而不是放行）——
   * 限流器本身出故障（比如 Redis 连不上）往往正是攻击/异常流量最需要被拦截的时候，
   * 放行反而违背了配置限流器的初衷。同时把原始异常转换成 AuthError，
   * 保持"第三方/业务注入的异常不能原样冒泡"这条 SDK 统一规则。
   */
  private async consumeRateLimit(providerName: string, input: unknown): Promise<boolean> {
    try {
      return await this.ctx.rateLimiter!.consume(providerName, input);
    } catch (error) {
      this.ctx.logger.error(`rateLimiter.consume threw for provider "${providerName}"`, {
        errorName: error instanceof Error ? error.name : typeof error,
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      throw new AuthError("RATE_LIMITED", "Rate limiter failed; failing closed", {
        provider: providerName,
        cause: error,
      });
    }
  }

  register(providerName: string, input: unknown): Promise<AuthResult> {
    return this.authenticate(() => register(this.ctx, this.providers, providerName, input));
  }

  verify(providerName: string, input: unknown): Promise<AuthResult> {
    return this.authenticate(() => verify(this.ctx, this.providers, providerName, input));
  }

  async verifySession(token: string): Promise<IdentityRecord> {
    const payload = await this.ctx.jwt.verify(token);
    const id = payload.sub;
    if (typeof id !== "string") {
      throw new AuthError("TOKEN_INVALID", "Session token is missing a subject claim");
    }

    const identity = await this.userStore.getById(id);
    if (!identity) {
      throw new AuthError("USER_NOT_FOUND", `No user found for session subject "${id}"`);
    }

    const tokenVersion = typeof payload.ver === "number" ? payload.ver : 0;
    // identity.tokenVersion 兜底 ?? 0：UserStore 是公开接口，第三方实现可能持有
    // 这次改动之前写入、没有这个字段的历史记录。
    if (tokenVersion !== (identity.tokenVersion ?? 0)) {
      throw new AuthError("SESSION_REVOKED", "This session has been revoked");
    }

    return identity;
  }

  getUser(id: string): Promise<IdentityRecord | null> {
    return this.userStore.getById(id);
  }

  async updateMetadata(id: string, patch: Record<string, unknown>): Promise<IdentityRecord> {
    const updated = await this.userStore.updateMetadata(id, patch);
    if (!updated) {
      throw new AuthError("USER_NOT_FOUND", `No user found with id "${id}"`);
    }
    return updated;
  }

  /** 使这个 id 之前签发的所有 session 立即失效（例如改密码、强制下线）。 */
  async revokeSessions(id: string): Promise<IdentityRecord> {
    const updated = await this.userStore.revokeSessions(id);
    if (!updated) {
      throw new AuthError("USER_NOT_FOUND", `No user found with id "${id}"`);
    }
    return updated;
  }

  private async authenticate(run: () => Promise<AuthUser>): Promise<AuthResult> {
    const authUser = await run();
    const user = await this.userStore.findOrCreate({
      provider: authUser.provider,
      providerUserId: authUser.providerUserId,
      email: authUser.email,
      phone: authUser.phone,
      username: authUser.username,
      avatar: authUser.avatar,
      metadata: authUser.metadata,
    });
    const session = await this.ctx.jwt.sign({ sub: user.id, ver: user.tokenVersion }, this.sessionExpiresIn);
    return { user, session };
  }
}
