import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { PROVIDER_NAMES } from "../../core/Constants.js";
import { AuthError } from "../../core/Errors.js";
import type { AuthUser } from "../../core/Types.js";
import type { PasswordCredential } from "../base/PasswordProvider.js";
import type { TokenCredential, TokenProvider } from "../base/TokenProvider.js";

export interface SupabaseProviderConfig {
  url: string;
  anonKey: string;
}

function toAuthUser(user: User): AuthUser {
  return {
    provider: PROVIDER_NAMES.SUPABASE,
    providerUserId: user.id,
    email: user.email,
    phone: user.phone,
    metadata: user.user_metadata,
  };
}

export class SupabaseProvider implements TokenProvider {
  readonly name = PROVIDER_NAMES.SUPABASE;

  private readonly client: SupabaseClient;

  constructor(config: SupabaseProviderConfig) {
    this.client = createClient(config.url, config.anonKey);
  }

  async login(input: PasswordCredential): Promise<AuthUser> {
    const { data, error } = await this.client.auth.signInWithPassword({
      email: input.identifier,
      password: input.password,
    });

    if (error || !data.user) {
      throw new AuthError("PROVIDER_ERROR", "Supabase login failed", {
        provider: this.name,
        cause: error,
      });
    }

    return toAuthUser(data.user);
  }

  async register(input: PasswordCredential): Promise<AuthUser> {
    const { data, error } = await this.client.auth.signUp({
      email: input.identifier,
      password: input.password,
    });

    if (error || !data.user) {
      throw new AuthError("PROVIDER_ERROR", "Supabase register failed", {
        provider: this.name,
        cause: error,
      });
    }

    return toAuthUser(data.user);
  }

  async verify(input: TokenCredential): Promise<AuthUser> {
    const { data, error } = await this.client.auth.getUser(input.token);

    if (error || !data.user) {
      throw new AuthError("TOKEN_INVALID", "Supabase token verification failed", {
        provider: this.name,
        cause: error,
      });
    }

    return toAuthUser(data.user);
  }
}
