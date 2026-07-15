import type { AuthProvider } from "../providers/base/AuthProvider.js";
import { AuthError } from "./Errors.js";

export class ProviderManager {
  private readonly providers = new Map<string, AuthProvider>();

  constructor(providers: AuthProvider[]) {
    for (const provider of providers) {
      this.providers.set(provider.name, provider);
    }
  }

  has(name: string): boolean {
    return this.providers.has(name);
  }

  get(name: string): AuthProvider {
    const provider = this.providers.get(name);
    if (!provider) {
      throw new AuthError("PROVIDER_NOT_FOUND", `No provider registered under name "${name}"`);
    }
    return provider;
  }
}
