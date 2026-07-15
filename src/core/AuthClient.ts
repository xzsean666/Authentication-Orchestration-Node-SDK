import { login } from "../auth/login.js";
import { register } from "../auth/register.js";
import { verify } from "../auth/verify.js";
import { validateConfig } from "./Config.js";
import { createContext, type Context } from "./Context.js";
import { ProviderManager } from "./ProviderManager.js";
import type { AuthClientConfig, AuthUser } from "./Types.js";

export class AuthClient {
  private readonly ctx: Context;
  private readonly providers: ProviderManager;

  constructor(config: AuthClientConfig) {
    validateConfig(config);
    this.ctx = createContext(config);
    this.providers = new ProviderManager(config.providers);
  }

  login(providerName: string, input: unknown): Promise<AuthUser> {
    return login(this.ctx, this.providers, providerName, input);
  }

  register(providerName: string, input: unknown): Promise<AuthUser> {
    return register(this.ctx, this.providers, providerName, input);
  }

  verify(providerName: string, input: unknown): Promise<AuthUser> {
    return verify(this.ctx, this.providers, providerName, input);
  }
}
