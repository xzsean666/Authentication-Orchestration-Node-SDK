import { createConsoleLogger, type LoggerAdapter } from "../adapters/logger/index.js";
import { createJwtAdapter, type JwtAdapter } from "../adapters/jwt/index.js";
import type { RateLimiter } from "./RateLimiter.js";
import type { AuthClientConfig } from "./Types.js";

export interface Context {
  config: AuthClientConfig;
  logger: LoggerAdapter;
  jwt: JwtAdapter;
  rateLimiter?: RateLimiter;
}

export function createContext(config: AuthClientConfig): Context {
  return {
    config,
    logger: createConsoleLogger(),
    jwt: createJwtAdapter(config.secret),
    rateLimiter: config.rateLimiter,
  };
}
