export { AuthClient } from "./core/AuthClient.js";
export type { AuthResult } from "./core/AuthClient.js";
export { AuthError } from "./core/Errors.js";
export type { AuthErrorCode } from "./core/Errors.js";
export type { AuthUser, AuthClientConfig, SessionConfig } from "./core/Types.js";
export type { UserStore, IdentityRecord, FindOrCreateInput } from "./core/UserStore.js";
export type { RateLimiter } from "./core/RateLimiter.js";
export { ProviderManager } from "./core/ProviderManager.js";

export type {
  AuthProvider,
  PasswordProvider,
  PasswordCredential,
  OAuthProvider,
  OAuthCallbackInput,
  TokenProvider,
  TokenCredential,
} from "./providers/base/index.js";
