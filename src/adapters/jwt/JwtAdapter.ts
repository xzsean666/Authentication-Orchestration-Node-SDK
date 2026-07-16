import { errors, jwtVerify, SignJWT } from "jose";
import { AuthError } from "../../core/Errors.js";

export interface JwtAdapter {
  sign(payload: Record<string, unknown>, expiresIn: string): Promise<string>;
  verify(token: string): Promise<Record<string, unknown>>;
}

export function createJwtAdapter(secret: string): JwtAdapter {
  const key = new TextEncoder().encode(secret);

  return {
    async sign(payload, expiresIn) {
      return new SignJWT(payload)
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime(expiresIn)
        .sign(key);
    },

    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, key);
        return payload;
      } catch (error) {
        if (error instanceof errors.JWTExpired) {
          throw new AuthError("TOKEN_EXPIRED", "Session token has expired", { cause: error });
        }
        throw new AuthError("TOKEN_INVALID", "Session token is invalid", { cause: error });
      }
    },
  };
}
