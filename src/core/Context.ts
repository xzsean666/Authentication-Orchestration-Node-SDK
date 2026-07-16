import { createConsoleLogger, type LoggerAdapter } from "../adapters/logger/index.js";
import { createJwtAdapter, type JwtAdapter } from "../adapters/jwt/index.js";
import type { AuthClientConfig } from "./Types.js";

export interface Context {
  config: AuthClientConfig;
  logger: LoggerAdapter;
  jwt: JwtAdapter;
}

export function createContext(config: AuthClientConfig): Context {
  return {
    config,
    logger: createConsoleLogger(),
    jwt: createJwtAdapter(config.secret),
  };
}
