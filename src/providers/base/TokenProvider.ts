import type { AuthUser } from "../../core/Types.js";
import type { AuthProvider } from "./AuthProvider.js";

export interface TokenCredential {
  token: string;
}

export interface TokenProvider extends AuthProvider {
  verify(input: TokenCredential): Promise<AuthUser>;
}
