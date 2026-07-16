import type { Context } from "../core/Context.js";
import { AuthError } from "../core/Errors.js";
import type { ProviderManager } from "../core/ProviderManager.js";
import type { AuthProvider } from "../providers/base/AuthProvider.js";
import type { AuthUser } from "../core/Types.js";

export async function invokeProvider(
  ctx: Context,
  providers: ProviderManager,
  providerName: string,
  action: (provider: AuthProvider) => Promise<AuthUser>,
  actionName: string,
): Promise<AuthUser> {
  const provider = providers.get(providerName);
  try {
    return await action(provider);
  } catch (error) {
    if (error instanceof AuthError) {
      throw error;
    }
    // 只记录安全的摘要字段，不把原始 error（可能内嵌第三方响应体/凭证相关 cause）整体打进日志。
    ctx.logger.error(`${actionName} failed for provider "${providerName}"`, {
      errorName: error instanceof Error ? error.name : typeof error,
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    throw new AuthError("PROVIDER_ERROR", `Provider "${providerName}" ${actionName} failed`, {
      provider: providerName,
      cause: error,
    });
  }
}
