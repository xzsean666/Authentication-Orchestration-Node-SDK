export type AuthErrorCode =
  | "INVALID_CREDENTIALS"
  | "IDENTIFIER_TAKEN"
  | "SESSION_REVOKED"
  | "RATE_LIMITED"
  | "PROVIDER_NOT_FOUND"
  | "TOKEN_EXPIRED"
  | "TOKEN_INVALID"
  | "PROVIDER_ERROR"
  | "NETWORK_ERROR"
  | "USER_NOT_FOUND";

export interface AuthErrorOptions {
  provider?: string;
  cause?: unknown;
}

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  readonly provider?: string;

  constructor(code: AuthErrorCode, message: string, options: AuthErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = "AuthError";
    this.code = code;
    this.provider = options.provider;
  }
}
