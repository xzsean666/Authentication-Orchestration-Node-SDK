import type { AuthUser } from "../../core/Types.js";
import type { AuthProvider } from "./AuthProvider.js";

export interface PasswordCredential {
  identifier: string;
  password: string;
}

export interface PasswordProvider extends AuthProvider {
  login(input: PasswordCredential): Promise<AuthUser>;
  register(input: PasswordCredential): Promise<AuthUser>;
}
