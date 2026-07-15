import type { AuthProvider } from "../providers/base/AuthProvider.js";

export interface AuthUser {
  provider: string;
  providerUserId: string;
  email?: string;
  phone?: string;
  username?: string;
  avatar?: string;
  metadata?: Record<string, unknown>;
}

export interface AuthClientConfig {
  secret: string;
  providers: AuthProvider[];
}
