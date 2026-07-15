# 跨会话上下文交接

> 每次会话结束前更新本文件，让下一次会话（可能是另一个 AI 实例）无需翻聊天记录也能接着做。

---

## 当前进度（2026-07-15）

**Step 4（v0.1 MVP 实现）已完成**：Core、LocalProvider、SupabaseProvider、对应单元测试全部写完并通过验证。

已完成：

- 文档体系（`AGENTS.md`、`docs/ARCHITECTURE.md`、`docs/SPEC.md`、`docs/BUILD.md`、`docs/INTEGRATIONS.md`、`README.md`）。
- 根配置：`package.json`（`exports` subpath map、`prepare` 自动构建脚本）、`tsconfig.json`、`tsup.config.ts`、`vitest.config.ts`、`.gitignore`。
- `src/core/*`：`Types`、`Errors`、`Constants`、`Config`、`Context`、`ProviderManager`、`AuthClient`。
- `src/providers/base/*`：`AuthProvider`、`PasswordProvider`、`OAuthProvider`（接口先行，v0.2 才用）、`TokenProvider`。
- `src/providers/local/LocalProvider.ts`：存储通过注入回调（`findCredential`/`createCredential`），不直连数据库。
- `src/providers/supabase/SupabaseProvider.ts`：依赖官方 `@supabase/supabase-js`（optional peerDependency）。
- `src/auth/{login,register,verify}.ts` + 共享的 `invokeProvider.ts` 编排逻辑。
- `src/adapters/bcrypt`、`src/adapters/logger`（v0.1 实际只用到这两个 Adapter，见 ARCHITECTURE.md 第 4/19 节的调整说明）。
- 6 个测试文件、19 个用例，`pnpm typecheck` / `pnpm test` / `pnpm build` 全部通过。

## 实现过程中对文档做的修正（已同步回文档，不是代码与文档不一致）

- `AuthClient.login/register/verify` 的真实签名是 `(providerName, input)`，不是 ARCHITECTURE.md 初稿里的无参数示意——已更新 ARCHITECTURE.md 第 6 节、README.md、BUILD.md 的示例代码。
- v0.1 实际只落地 `adapters/bcrypt` 和 `adapters/logger`；`jwt`/`crypto`/`fetch` 推迟到 v0.2 有 Provider 真正需要时再加——已更新 ARCHITECTURE.md 第 4/19 节。
- `src/auth/refresh.ts`、`src/auth/logout.ts` 本轮未实现（`AuthProvider` 接口没有对应方法，SDK 又是 Stateless，语义不明确）——已在 ARCHITECTURE.md 第 4/6 节说明原因，留到有实际需求时再设计。
- `package.json` 的 `exports` map 用的是 `.js`（ESM）/`.cjs`（CJS）扩展名，不是初稿里的 `.mjs`——因为 `"type": "module"` 下 tsup 的默认输出扩展名是这样；`import`/`require` 各自的 `.d.ts`/`.d.cts` 也分别在 exports 的对应分支里，不是共用一份顶层 `types`——已更新 ARCHITECTURE.md 第 16 节。
- `typescript` 依赖从最初计划的最新版（7.x）降级固定到 `^5.7.3`：`rollup-plugin-dts`（tsup 内部用来生成 `.d.ts` 的库）与 TypeScript 7 不兼容，会在 `pnpm install` 的 `prepare` 构建阶段直接崩溃（`Cannot read properties of undefined (reading 'useCaseSensitiveFileNames')`）。这直接关系到"GitHub 直装 + 安装期自动构建"这个分发方式能不能用，所以选了兼容性更成熟的 5.x。
- Local/Supabase 的 `login`/`register`/`verify` 都用 `PasswordCredential`/`TokenCredential` 而不是 `AuthProvider` 基础接口的 `unknown` 参数——这是靠 TypeScript 方法参数的双变（bivariant）检查过的，`implements` 时能编译通过，SPEC.md 里各 Provider 分类接口本来就是这样设计的。

## 待办任务（下一步，Roadmap 顺序）

1. **v0.2**：GitHub / Google / Apple OAuth Provider。这时候才需要真正实现 `adapters/fetch`（OAuth Provider 走 REST API）和 `adapters/crypto`（生成 `state` 参数）。
2. **发布验证**：按 [BUILD.md](./BUILD.md) 第 3.2 节打 `v0.1.0` tag，在一个独立的空项目里真实执行一次 `pnpm add github:xzsean666/Authentication-Orchestration-Node-SDK#v0.1.0`，确认 `prepare` 脚本在全新环境（没有本仓库开发时缓存的 node_modules）下能正确构建。当前只在本仓库内验证过 `pnpm install`/`build`/`test`，还没有验证过"外部项目安装"这条链路本身。
3. **CI**：目前没有配置 GitHub Actions，`pnpm typecheck`/`pnpm test`/`pnpm build` 都还只能手动跑，考虑加一个 CI workflow 在 push/PR 时跑这三个命令。
4. **README 徽章**：README.md 里目前没放 CI/版本徽章（故意留空，避免编造不存在的徽章数据），CI 跑起来后可以补上。

## 风险 / 未知项

- `secret`（`AuthClientConfig.secret`）目前只做"非空校验"，还没有任何地方真正使用它（v0.1 没有 Provider 需要签发/校验 JWT）。等 v0.2/v0.3 需要 JWT 时要回头确认这个字段的实际用途，可能需要重新设计。
- `AuthError` 目前没有 HTTP status 映射，业务层如果想直接把 `AuthError` 转成 HTTP 响应码，需要自己维护一份 `code → status` 的映射表。是否要在 SDK 里提供这份映射尚未决定。
- `LocalProvider` 的 `findCredential`/`createCredential` 回调约定尚未写进正式的"消费者集成示例"（比如配合 Prisma 怎么写），目前只在单元测试里用了一个内存 Map 示范，真实项目接入时可能需要一份更完整的示例代码。
- `prepare` 脚本安装期构建这条链路本身还没有做过"外部项目真实安装"的端到端验证，见上面待办第 2 项。

## 下一步动作

等待用户决定：是继续做 v0.2（GitHub/Google/Apple OAuth）的架构设计与实现，还是先做发布验证（打 tag + 外部项目试装）。
