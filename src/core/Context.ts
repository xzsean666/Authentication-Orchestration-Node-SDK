import { createConsoleLogger, type LoggerAdapter } from "../adapters/logger/index.js";
import type { AuthClientConfig } from "./Types.js";

export interface Context {
  config: AuthClientConfig;
  logger: LoggerAdapter;
}

export function createContext(config: AuthClientConfig): Context {
  return {
    config,
    logger: createConsoleLogger(),
  };
}
