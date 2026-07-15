import { describe, expect, it } from "vitest";
import { createBcryptAdapter } from "./BcryptAdapter.js";

describe("BcryptAdapter", () => {
  it("hashes and compares a matching password", async () => {
    const bcrypt = createBcryptAdapter();
    const hash = await bcrypt.hash("correct horse battery staple");

    expect(hash).not.toBe("correct horse battery staple");
    await expect(bcrypt.compare("correct horse battery staple", hash)).resolves.toBe(true);
  });

  it("rejects a non-matching password", async () => {
    const bcrypt = createBcryptAdapter();
    const hash = await bcrypt.hash("correct horse battery staple");

    await expect(bcrypt.compare("wrong password", hash)).resolves.toBe(false);
  });
});
