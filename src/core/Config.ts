import type { AuthClientConfig } from "./Types.js";

/**
 * 配置校验属于构造期的编程错误（不是运行时认证失败），
 * 因此抛普通 Error，不占用 AuthError 的错误码枚举。
 */
const MIN_SECRET_LENGTH = 32; // HS256 建议密钥 >= 256 bit

export function validateConfig(config: AuthClientConfig): AuthClientConfig {
  if (!config.secret) {
    throw new Error("AuthClientConfig.secret is required");
  }

  if (config.secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `AuthClientConfig.secret must be at least ${MIN_SECRET_LENGTH} characters (got ${config.secret.length})`,
    );
  }

  if (!config.providers || config.providers.length === 0) {
    throw new Error("AuthClientConfig.providers must not be empty");
  }

  if (!config.userStore) {
    throw new Error("AuthClientConfig.userStore is required");
  }

  const seenNames = new Set<string>();
  for (const provider of config.providers) {
    if (seenNames.has(provider.name)) {
      throw new Error(`Duplicate provider name: "${provider.name}"`);
    }
    seenNames.add(provider.name);
  }

  return config;
}
