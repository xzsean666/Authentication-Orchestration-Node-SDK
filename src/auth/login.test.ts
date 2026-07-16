import { describe, expect, it } from "vitest";
import { createContext } from "../core/Context.js";
import { ProviderManager } from "../core/ProviderManager.js";
import type { UserStore } from "../core/UserStore.js";
import type { AuthProvider } from "../providers/base/AuthProvider.js";
import { login } from "./login.js";

function fakeProvider(name: string, behavior: Partial<AuthProvider> = {}): AuthProvider {
  return {
    name,
    login: async () => ({ provider: name, providerUserId: "1" }),
    register: async () => ({ provider: name, providerUserId: "1" }),
    verify: async () => ({ provider: name, providerUserId: "1" }),
    ...behavior,
  };
}

const fakeUserStore: UserStore = {
  findOrCreate: async (input) => ({ id: "1", metadata: {}, tokenVersion: 0, ...input }),
  getById: async () => null,
  updateMetadata: async () => null,
  revokeSessions: async () => null,
};

describe("auth/login", () => {
  it("throws PROVIDER_NOT_FOUND when the provider isn't registered", async () => {
    const ctx = createContext({ secret: "s", providers: [], userStore: fakeUserStore });
    const providers = new ProviderManager([]);

    await expect(login(ctx, providers, "github", {})).rejects.toMatchObject({
      code: "PROVIDER_NOT_FOUND",
    });
  });

  it("delegates to the matching provider's login()", async () => {
    const local = fakeProvider("local");
    const ctx = createContext({ secret: "s", providers: [local], userStore: fakeUserStore });
    const providers = new ProviderManager([local]);

    const user = await login(ctx, providers, "local", { identifier: "a", password: "b" });

    expect(user.provider).toBe("local");
  });

  it("wraps an unexpected provider throw into AuthError(PROVIDER_ERROR)", async () => {
    const flaky = fakeProvider("flaky", {
      login: async () => {
        throw new Error("boom");
      },
    });
    const ctx = createContext({ secret: "s", providers: [flaky], userStore: fakeUserStore });
    const providers = new ProviderManager([flaky]);

    await expect(login(ctx, providers, "flaky", {})).rejects.toMatchObject({
      code: "PROVIDER_ERROR",
    });
  });
});
