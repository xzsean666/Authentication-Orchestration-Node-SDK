import { describe, expect, it } from "vitest";
import { ProviderManager } from "./ProviderManager.js";
import { AuthError } from "./Errors.js";
import type { AuthProvider } from "../providers/base/AuthProvider.js";

function fakeProvider(name: string): AuthProvider {
  return {
    name,
    login: async () => ({ provider: name, providerUserId: "1" }),
    register: async () => ({ provider: name, providerUserId: "1" }),
    verify: async () => ({ provider: name, providerUserId: "1" }),
  };
}

describe("ProviderManager", () => {
  it("registers providers by name and finds them", () => {
    const local = fakeProvider("local");
    const manager = new ProviderManager([local]);

    expect(manager.has("local")).toBe(true);
    expect(manager.get("local")).toBe(local);
  });

  it("throws PROVIDER_NOT_FOUND for an unregistered name", () => {
    const manager = new ProviderManager([]);

    expect(manager.has("github")).toBe(false);
    try {
      manager.get("github");
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(AuthError);
      expect((error as AuthError).code).toBe("PROVIDER_NOT_FOUND");
    }
  });
});
