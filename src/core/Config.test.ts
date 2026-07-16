import { describe, expect, it } from "vitest";
import { validateConfig } from "./Config.js";
import type { AuthProvider } from "../providers/base/AuthProvider.js";
import type { UserStore } from "./UserStore.js";

const VALID_SECRET = "x".repeat(32);

function fakeProvider(name: string): AuthProvider {
  return {
    name,
    login: async () => ({ provider: name, providerUserId: "1" }),
    register: async () => ({ provider: name, providerUserId: "1" }),
    verify: async () => ({ provider: name, providerUserId: "1" }),
  };
}

function fakeUserStore(): UserStore {
  return {
    findOrCreate: async (input) => ({ id: "1", metadata: {}, tokenVersion: 0, ...input }),
    getById: async () => null,
    updateMetadata: async () => null,
    revokeSessions: async () => null,
  };
}

describe("validateConfig", () => {
  it("throws when secret is missing", () => {
    expect(() =>
      validateConfig({ secret: "", providers: [fakeProvider("local")], userStore: fakeUserStore() }),
    ).toThrow(/secret/);
  });

  it("throws when secret is shorter than the minimum length", () => {
    expect(() =>
      validateConfig({
        secret: "too-short",
        providers: [fakeProvider("local")],
        userStore: fakeUserStore(),
      }),
    ).toThrow(/at least 32 characters/);
  });

  it("throws when providers is empty", () => {
    expect(() =>
      validateConfig({ secret: VALID_SECRET, providers: [], userStore: fakeUserStore() }),
    ).toThrow(/providers/);
  });

  it("throws when userStore is missing", () => {
    expect(() =>
      validateConfig({
        secret: VALID_SECRET,
        providers: [fakeProvider("local")],
        userStore: undefined as never,
      }),
    ).toThrow(/userStore/);
  });

  it("throws on duplicate provider names", () => {
    expect(() =>
      validateConfig({
        secret: VALID_SECRET,
        providers: [fakeProvider("local"), fakeProvider("local")],
        userStore: fakeUserStore(),
      }),
    ).toThrow(/Duplicate provider name/);
  });

  it("returns the config unchanged when valid", () => {
    const config = { secret: VALID_SECRET, providers: [fakeProvider("local")], userStore: fakeUserStore() };
    expect(validateConfig(config)).toBe(config);
  });
});
