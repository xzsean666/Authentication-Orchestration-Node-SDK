import type { Context } from "../core/Context.js";
import type { ProviderManager } from "../core/ProviderManager.js";
import type { AuthUser } from "../core/Types.js";
import { invokeProvider } from "./invokeProvider.js";

export function register(
  ctx: Context,
  providers: ProviderManager,
  providerName: string,
  input: unknown,
): Promise<AuthUser> {
  return invokeProvider(
    ctx,
    providers,
    providerName,
    (provider) => provider.register(input),
    "register",
  );
}
