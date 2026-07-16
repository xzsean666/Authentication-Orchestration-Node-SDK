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

  login(providerName: string, input: unknown): Promise<AuthResult> {
    return this.authenticate(() => login(this.ctx, this.providers, providerName, input));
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
    const session = await this.ctx.jwt.sign({ sub: user.id }, this.sessionExpiresIn);
    return { user, session };
  }
}
