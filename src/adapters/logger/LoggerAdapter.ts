export interface LoggerAdapter {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export function createConsoleLogger(): LoggerAdapter {
  return {
    info(message, meta) {
      console.info(`[auth-sdk] ${message}`, meta ?? "");
    },
    warn(message, meta) {
      console.warn(`[auth-sdk] ${message}`, meta ?? "");
    },
    error(message, meta) {
      console.error(`[auth-sdk] ${message}`, meta ?? "");
    },
  };
}
