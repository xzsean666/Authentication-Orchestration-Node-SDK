import type { AuthUser } from "../../core/Types.js";

export interface AuthProvider {
  readonly name: string;
  login(input: unknown): Promise<AuthUser>;
  register(input: unknown): Promise<AuthUser>;
  verify(input: unknown): Promise<AuthUser>;
}
