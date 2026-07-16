// 这个脚本只依赖 pnpm install 之后 node_modules/auth-sdk 里的东西，
// 完全不 import 仓库自身源码 —— 用来验证"外部项目 pnpm add github:... 之后能不能正常用"。

import { AuthClient } from "auth-sdk";
import { LocalProvider } from "auth-sdk/providers/local";
import { connectStorage, createLocalCredentialStore } from "auth-sdk/plugins/storage";
import { createUserStore } from "auth-sdk/plugins/identity";

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  } else {
    console.log(`OK: ${message}`);
  }
}

const storage = await connectStorage({ type: "sqlite", url: ":memory:" });
const userStore = createUserStore(storage);

const local = new LocalProvider(createLocalCredentialStore(storage.namespace("local_credentials")));

const auth = new AuthClient({
  secret: "example-secret-that-is-at-least-32-characters-long",
  userStore,
  providers: [local],
});

await auth.register("local", { identifier: "a@example.com", password: "hunter2" });

try {
  await auth.register("local", { identifier: "a@example.com", password: "attacker-password" });
  assert(false, "重复注册同一个 identifier 应该被拒绝");
} catch (error) {
  assert(error.code === "IDENTIFIER_TAKEN", "重复注册抛出 AuthError(IDENTIFIER_TAKEN)，不覆盖原密码");
}

const { user, session } = await auth.login("local", {
  identifier: "a@example.com",
  password: "hunter2",
});
assert(typeof user.id === "string" && user.id.length > 0, "login() 返回统一 id");
assert(session.split(".").length === 3, "login() 返回 JWT 形态的 session");

const current = await auth.verifySession(session);
assert(current.id === user.id, "verifySession() 校验回同一个 id");

await auth.updateMetadata(current.id, { plan: "pro" });
const fresh = await auth.getUser(current.id);
assert(fresh?.metadata?.plan === "pro", "updateMetadata()/getUser() 按 id 改查 metadata");

const second = await auth.login("local", { identifier: "a@example.com", password: "hunter2" });
assert(second.user.id === user.id, "重复登录返回同一个 id");
assert(second.user.metadata?.plan === "pro", "重复登录不覆盖已有 metadata");

try {
  await auth.login("local", { identifier: "a@example.com", password: "wrong" });
  assert(false, "错误密码应该被拒绝");
} catch (error) {
  assert(error.code === "INVALID_CREDENTIALS", "错误密码抛出 AuthError(INVALID_CREDENTIALS)");
}

try {
  await auth.login("local", { identifier: "no-such-user@example.com", password: "hunter2" });
  assert(false, "不存在的账号应该被拒绝");
} catch (error) {
  assert(
    error.code === "INVALID_CREDENTIALS",
    "不存在的账号与错误密码返回同一个错误码（不泄露账号是否存在）",
  );
}

try {
  await auth.verifySession("garbage.token.here");
  assert(false, "篡改的 session 应该被拒绝");
} catch (error) {
  assert(error.code === "TOKEN_INVALID", "篡改的 session 抛出 AuthError(TOKEN_INVALID)");
}

await auth.revokeSessions(current.id);
try {
  await auth.verifySession(session);
  assert(false, "撤销后的旧 session 应该被拒绝");
} catch (error) {
  assert(error.code === "SESSION_REVOKED", "revokeSessions() 之后旧 session 抛出 AuthError(SESSION_REVOKED)");
}
const relogin = await auth.login("local", { identifier: "a@example.com", password: "hunter2" });
assert(relogin.user.id === user.id, "撤销后重新登录仍拿到同一个 id");
await auth.verifySession(relogin.session);

await storage.close();

if (process.exitCode === 1) {
  console.error("\n有断言失败");
} else {
  console.log("\n全部通过：github:...#v0.1.0 这条安装链路可用。");
}
