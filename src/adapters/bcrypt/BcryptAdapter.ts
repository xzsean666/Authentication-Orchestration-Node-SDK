import bcrypt from "bcryptjs";

export interface BcryptAdapter {
  hash(password: string): Promise<string>;
  compare(password: string, passwordHash: string): Promise<boolean>;
}

export function createBcryptAdapter(saltRounds = 10): BcryptAdapter {
  return {
    hash(password) {
      return bcrypt.hash(password, saltRounds);
    },
    compare(password, passwordHash) {
      return bcrypt.compare(password, passwordHash);
    },
  };
}
