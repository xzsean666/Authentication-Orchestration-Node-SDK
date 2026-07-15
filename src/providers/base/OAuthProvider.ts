import type { AuthUser } from "../../core/Types.js";
import type { AuthProvider } from "./AuthProvider.js";

/**
 * 接口先行：v0.1 (Local + Supabase) 没有实现，供 v0.2 (GitHub/Google/Apple) 使用。
 */
export interface OAuthCallbackInput {
  code: string;
  state?: string;
}

export interface OAuthProvider extends AuthProvider {
  getAuthorizationUrl(state?: string): string;
  login(input: OAuthCallbackInput): Promise<AuthUser>;
}
