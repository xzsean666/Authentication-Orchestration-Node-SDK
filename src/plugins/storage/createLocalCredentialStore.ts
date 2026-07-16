import { PROVIDER_NAMES } from "../../core/Constants.js";
import type { AuthUser } from "../../core/Types.js";
import type { LocalProviderConfig, StoredCredential } from "../../providers/local/LocalProvider.js";
import type { KeyValueStore } from "./KeyValueStore.js";

export function createLocalCredentialStore(
  kv: KeyValueStore<StoredCredential>,
): Pick<LocalProviderConfig, "findCredential" | "createCredential"> {
  return {
    findCredential(identifier) {
      return kv.get(identifier);
    },
    async createCredential(identifier, passwordHash) {
      const user: AuthUser = {
        provider: PROVIDER_NAMES.LOCAL,
        providerUserId: identifier,
        email: identifier,
      };
      const created = await kv.setIfNotExists(identifier, { passwordHash, user });
      return created ? user : null;
    },
  };
}
