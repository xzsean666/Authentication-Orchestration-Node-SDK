import type { AuthProvider } from "../providers/base/AuthProvider.js";
import type { RateLimiter } from "./RateLimiter.js";
import type { UserStore } from "./UserStore.js";

export interface AuthUser {
  provider: string;
  providerUserId: string;
  email?: string;
  phone?: string;
  username?: string;
  avatar?: string;
  metadata?: Record<string, unknown>;
}

export interface SessionConfig {
  /** jose 的时间跨度字符串，例如 "7d"、"1h"。默认 "7d"。 */
  expiresIn?: string;
}

export interface AuthClientConfig {
  secret: string;
  providers: AuthProvider[];
  userStore: UserStore;
  session?: SessionConfig;
  /** 可选：login() 的频率限制钩子，不配置则不限流。 */
  rateLimiter?: RateLimiter;
}
