export { AuthClient } from "./core/AuthClient.js";
export { AuthError } from "./core/Errors.js";
export type { AuthErrorCode } from "./core/Errors.js";
export type { AuthUser, AuthClientConfig } from "./core/Types.js";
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
