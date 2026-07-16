# 跨会话上下文交接

> 每次会话结束前更新本文件，让下一次会话（可能是另一个 AI 实例）无需翻聊天记录也能接着做。

---

## 当前进度（2026-07-15）

**v0.1 MVP 已完整实现并跑通端到端验证**，包括这一轮新增的"统一身份 + Session"层。

### 这一轮（统一身份 + Session）做了什么，为什么做

用户打断了原本"给 Local 密码接个数据库"的小计划，澄清真实目标：**不管用户从哪个 Provider 登录，都要拿到一个统一的内部 `id` 和一个 SDK 自己能校验的 session/JWT；用户自定义属性存在 `metadata`（jsonb 式）里，能按 id 读/改；存储用 KV 形式，可以多张表。** 目标是"装了这个 SDK，用户授权这一块就管完了"。

这导致了一次**方向性调整**：`docs/ARCHITECTURE.md` 第 2.3 节最初的"Stateless = SDK 完全不碰 Session"被修正为"SDK 不管 Session 的复杂语义（多设备下线、黑名单），但内置 JWT 签发/校验 + 统一用户身份记录"。`AuthClient.login/register/verify` 的返回值也从裸 `AuthUser` 变成 `{ user: IdentityRecord; session: string }`——因为项目还没发布任何 tag，这是零成本的破坏性调整，不存在旧版本兼容问题。

### 已完成

文档：`AGENTS.md`、`docs/{ARCHITECTURE,SPEC,BUILD,INTEGRATIONS,nextsession}.md`、`README.md`（本轮全部同步更新，不是只改代码）。

代码（`src/`）：

- **Core**：`AuthClient`（新增 `verifySession`/`getUser`/`updateMetadata`，`login/register/verify` 返回 `{ user, session }`）、`ProviderManager`、`Config`（`userStore` 必填校验）、`Context`（新增 `jwt` adapter）、`Errors`、`Types`、`Constants`、`UserStore.ts`（`UserStore`/`IdentityRecord`/`FindOrCreateInput` 接口，Core 只定义不实现）。
- **Adapter**：`bcrypt`（`bcryptjs`）、`logger`、**`jwt`（新增，`jose`，签发/校验 session token）**。
- **Provider**：`LocalProvider`（存储通过注入的 `findCredential`/`createCredential` 回调）、`SupabaseProvider`（依赖官方 `@supabase/supabase-js`）。
- **Plugin（新增）**：
  - `plugins/storage`：`connectStorage({ type: "sqlite"|"postgresql"|"mongodb", url })` → `StorageConnection`，同一连接下用 `namespace(name)` 开多张 KV "表"。三个后端：`better-sqlite3`/`pg`/`mongodb`，都是 optional peerDependency。`createLocalCredentialStore(kv)` 把 KV 包装成 `LocalProvider` 需要的存储回调。
  - `plugins/identity`：`createUserStore(storage)`，用两个 namespace（`auth_sdk_users`、`auth_sdk_identities`）实现 `UserStore`，`crypto.randomUUID()` 生成内部 id。
- **`src/auth`**：`login`/`register`/`verify` 编排函数不变（仍只做 Provider 调度 + 错误包装，不知道 identity/session 的存在——这层是 `AuthClient` 自己叠加的）。

测试：59 个用例全部通过（`pnpm test`），包括 `sqliteConnection` 用真实内存数据库（不 mock）、`postgresConnection`/`mongoConnection` mock 对应驱动、`createUserStore`/`AuthClient` 覆盖"同一 Provider 身份复用同一个 id"、"metadata 浅合并不被覆盖"、"session 校验/篡改拒绝"等场景。

`pnpm typecheck`/`pnpm test`/`pnpm build` 全绿，并针对**编译后的 `dist/` 产物**（不只是源码/单测）跑过一次端到端 smoke test：sqlite `:memory:` + LocalProvider + AuthClient，走 register → login（拿到 session）→ verifySession → updateMetadata → getUser → 重复登录验证 id 不变、metadata 不丢，全部符合预期。

### 发布验证（本轮新增，"待办"里的第 2 项已经做完）

- 代码已 push 到 `origin/main`，并打了 `v0.1.0` tag（`git tag v0.1.0` + `git push origin v0.1.0`）。
- 新增 `examples/basic-local-auth/`：一个**完全独立**的消费方项目（自己的 `package.json`/`node_modules`/`pnpm-lock.yaml`），`pnpm add`（其实是 `dependencies` 里直接写 `"auth-sdk": "github:xzsean666/Authentication-Orchestration-Node-SDK#v0.1.0"`）+ `pnpm install` 真实验证了一遍完整链路：
  1. pnpm 从 GitHub 拉取 `v0.1.0` tag 对应源码。
  2. `prepare` 脚本在安装期自动跑 `tsup` 构建，产出 `dist/`。
  3. `auth-sdk`、`auth-sdk/providers/local`、`auth-sdk/plugins/storage`、`auth-sdk/plugins/identity` 四个子路径全部能正常 import。
  4. 用 SQLite（`:memory:`）走了一遍 register → login → verifySession → updateMetadata → getUser → 重复登录 → 错误密码 → 篡改 session，8 个断言全部通过。
- 结论：**GitHub 直装 + 安装期自动构建这条分发链路，在真实隔离环境下确认可用**，不再是"只在本仓库里验证过"的状态。运行方式见 `examples/basic-local-auth/README.md`。

### 实现过程中的技术决策/踩坑（后续会话应该知道的）

- **`better-sqlite3` 需要 pnpm 显式允许构建脚本**：pnpm 默认阻止依赖的 postinstall/build 脚本，`better-sqlite3` 的原生绑定编译会被静默跳过，运行时报 `Could not locate the bindings file`。解法是在 `package.json` 加 `"pnpm": { "onlyBuiltDependencies": ["better-sqlite3"] }`（本仓库已加）。**消费方项目如果用 `type: "sqlite"`，也需要在自己的 `package.json` 里加同样的配置**，这一点写进了 [BUILD.md 第 2.4 节](./BUILD.md)。
- **`vi.mock` 里用箭头函数模拟需要 `new` 的构造函数会报 "is not a constructor"**——`pg.Pool`/`mongodb.MongoClient` 的 mock 必须用具名 `function` 而不是箭头函数。
- **`UserStore.updateMetadata`/`getById` 返回 `null` 而不是抛错**，找不到记录时是否报错由 `AuthClient` 决定（转换成 `AuthError("USER_NOT_FOUND")`）——这样 Plugin 实现本身不依赖 `AuthError`，职责分层更干净。

### 待办（下一步，按优先级）

1. **v0.2：GitHub/Google/Apple OAuth Provider**。这时候 `adapters/fetch`（OAuth Provider 走 REST API）和 `adapters/crypto`（生成 `state` 参数）才有真实用途，之前一直推迟着没做。
2. **CI**：目前没有 GitHub Actions，`pnpm typecheck`/`pnpm test`/`pnpm build` 都还只能手动跑；`examples/basic-local-auth` 也还没接进 CI，理想情况下每次改动都应该重新跑一遍这个安装验证。
3. **ESLint/格式化**：`pnpm lint` 脚本目前不存在。
4. **PostgreSQL/MongoDB 的 examples**：目前只验证了 SQLite 这条路径（不需要额外起服务，最简单）。PostgreSQL/MongoDB 的存储后端仍然只在 mock 测试里验证过，没有对着真实数据库实例跑过。

### 风险 / 未知项

- **JWT session 没有撤销/黑名单机制**：`verifySession` 只依赖 JWT 的 `exp` 过期和 `UserStore` 里这条 `IdentityRecord` 是否还存在。如果业务需要"立即使某个 session 失效"（比如用户改密码后踢掉所有旧登录），目前做不到，需要额外设计（比如给 JWT 加一个版本号字段，`UserStore` 存当前版本号，`verifySession` 比对）。
- **Storage 层是最小可用实现，没有生产级配置**：`pg.Pool`、`MongoClient` 都用默认连接池参数，没有暴露超时/池大小/重试策略的配置项。
- **`updateMetadata` 是浅合并，不支持删除某个 key**（只能覆盖成 `undefined`，不能真正从对象里删掉）——如果业务需要"彻底删除某个 metadata 字段"，目前的 API 不支持，需要单独设计。
- **`namespace` 名的白名单校验**（`/^[a-zA-Z0-9_]+$/`）目前只在三个 Storage 后端里各自实现了一遍，没有抽出共享工具之外的进一步复用检查——如果以后新增第四种数据库后端，容易漏掉这个校验，需要留意。
- **`AuthClientConfig.userStore` 必填**：这是本轮刻意做的破坏性设计决定（不保留"无身份层"的旧模式），如果以后确实有人只想要"纯 Provider 调度，不要身份/Session"，需要重新讨论是否值得为此增加可选路径。

## 下一步动作

发布验证已经做完，等用户决定：先做 v0.2（OAuth Provider），还是先补 CI/lint/PostgreSQL-MongoDB 的 examples。
