import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { AuthError } from "../../core/Errors.js";
import { createJwtAdapter } from "./JwtAdapter.js";

describe("JwtAdapter", () => {
  it("signs and verifies a round trip, preserving the payload", async () => {
    const jwt = createJwtAdapter("test-secret");

    const token = await jwt.sign({ sub: "user-1" }, "1h");
    const payload = await jwt.verify(token);

    expect(payload.sub).toBe("user-1");
  });

  it("rejects an expired token with AuthError(TOKEN_EXPIRED)", async () => {
    const jwt = createJwtAdapter("test-secret");
    const key = new TextEncoder().encode("test-secret");

    const expiredToken = await new SignJWT({ sub: "user-1" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt(Math.floor(Date.now() / 1000) - 100)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 10)
      .sign(key);

    await expect(jwt.verify(expiredToken)).rejects.toMatchObject({ code: "TOKEN_EXPIRED" });
  });

  it("rejects a token signed with a different secret with AuthError(TOKEN_INVALID)", async () => {
    const signer = createJwtAdapter("secret-a");
    const verifier = createJwtAdapter("secret-b");

    const token = await signer.sign({ sub: "user-1" }, "1h");

    await expect(verifier.verify(token)).rejects.toMatchObject({ code: "TOKEN_INVALID" });
  });

  it("rejects garbage input with AuthError(TOKEN_INVALID)", async () => {
    const jwt = createJwtAdapter("test-secret");

    await expect(jwt.verify("not-a-jwt")).rejects.toBeInstanceOf(AuthError);
  });
});
