import { describe, expect, it } from "vitest";
import { validateConfig } from "./Config.js";
import type { AuthProvider } from "../providers/base/AuthProvider.js";

function fakeProvider(name: string): AuthProvider {
  return {
    name,
    login: async () => ({ provider: name, providerUserId: "1" }),
    register: async () => ({ provider: name, providerUserId: "1" }),
    verify: async () => ({ provider: name, providerUserId: "1" }),
  };
}

describe("validateConfig", () => {
  it("throws when secret is missing", () => {
    expect(() =>
      validateConfig({ secret: "", providers: [fakeProvider("local")] }),
    ).toThrow(/secret/);
  });

  it("throws when providers is empty", () => {
    expect(() => validateConfig({ secret: "s", providers: [] })).toThrow(/providers/);
  });

  it("throws on duplicate provider names", () => {
    expect(() =>
      validateConfig({
        secret: "s",
        providers: [fakeProvider("local"), fakeProvider("local")],
      }),
    ).toThrow(/Duplicate provider name/);
  });

  it("returns the config unchanged when valid", () => {
    const config = { secret: "s", providers: [fakeProvider("local")] };
    expect(validateConfig(config)).toBe(config);
  });
});
