# 跨会话上下文交接

> 每次会话结束前更新本文件，让下一次会话（可能是另一个 AI 实例）无需翻聊天记录也能接着做。

---

## 当前进度（2026-07-16）

**这一轮是一次安全审计 + 修复**，不是新功能开发。审计结果见 [docs/BUSINESS_FLOW.md](./BUSINESS_FLOW.md) 第 6 节，全部问题已修复并同步了文档/测试。

### 发现了什么，为什么严重

审计发现一个 **Critical 账户接管漏洞**：`LocalProvider.register` 和参考实现 `createLocalCredentialStore.createCredential` 都没有检查 identifier 是否已存在，三个存储后端的 `set()` 又都是 upsert 语义——任何人知道受害者邮箱就能重新 `register` 一次，静默覆盖密码哈希、接管账号，且不留痕迹（`IdentityRecord.id` 不变）。此外还有一个 High 级用户枚举问题（`USER_NOT_FOUND` vs `INVALID_PASSWORD` 两种错误码 + 一个跳过 `bcrypt.compare` 一个不跳过，响应内容和耗时都能让攻击者判断账号是否存在）。用户确认修复方案后，顺带把两项文档里"待设计"的风险也一起做了：session 撤销（`tokenVersion` 版本号）、登录频率限制的可插拔接口。

### 本轮修复了什么

- **账户接管**：`KeyValueStore` 新增 `setIfNotExists(key, value): Promise<boolean>`（sqlite/postgres 用 `ON CONFLICT DO NOTHING`、mongo 用 `insertOne` 撞唯一键），`createLocalCredentialStore.createCredential` 改用它、已存在时返回 `null`；`LocalProvider.register` 收到 `null` 抛新错误码 `IDENTIFIER_TAKEN`，不再无条件覆盖。
- **用户枚举**：`LocalProvider.login` 不管账号是否存在都会做一次 `bcrypt.compare`（不存在时对一个构造期预生成的常量哈希做比较），统一抛 `INVALID_CREDENTIALS`（替代原来的 `USER_NOT_FOUND`/`INVALID_PASSWORD` 两个码）。`USER_NOT_FOUND` 保留，但语义收窄为"`AuthClient` 层按 id 找不到 `IdentityRecord`"（`verifySession`/`getUser`/`updateMetadata`/`revokeSessions` 专用）。
- **session 撤销**：`IdentityRecord` 新增 `tokenVersion: number`（新建为 `0`），`UserStore` 新增 `revokeSessions(id)`（`tokenVersion + 1`）。`AuthClient` 签发 JWT 时把 `{ sub, ver: tokenVersion }` 一起签进去，`verifySession` 额外比对 `ver`，不一致抛新错误码 `SESSION_REVOKED`。新增 `AuthClient.revokeSessions(id)` 公开方法。
- **登录频率限制钩子**：新增 `src/core/RateLimiter.ts`（`consume(providerName, input): Promise<boolean>`），`AuthClientConfig.rateLimiter` 可选注入，`AuthClient.login()` 调用前先 `consume`，拒绝时抛新错误码 `RATE_LIMITED`。SDK 不内置具体限流实现（内存/Redis 都是业务层的事），只挂在 `login()`，不挂 `register`/`verify`。
- **`createUserStore.findOrCreate` 并发竞态**：原来是"先 `identities.get` 判断、没有就创建再 `set` 指针"，并发首次登录同一个 `provider+providerUserId` 会产生孤儿记录。改成用 `identities.setIfNotExists` 原子抢占身份指针，抢占失败就跟着赢家的记录走。
- **secret 强度**：`Config.validateConfig` 新增最小长度校验（32 字符，对应 HS256 建议的 256 bit）。
- **日志脱敏**：`invokeProvider.ts` 不再把原始 `error` 对象整体传给 logger，只传 `errorName`/`errorMessage` 两个安全字段。

### 已完成

- 代码：`src/core/{Errors,UserStore,Types,Context,AuthClient,Config,RateLimiter(新增)}.ts`、`src/auth/invokeProvider.ts`、`src/providers/local/LocalProvider.ts`、`src/plugins/storage/{KeyValueStore,createLocalCredentialStore,sqliteConnection,postgresConnection,mongoConnection}.ts`、`src/plugins/identity/createUserStore.ts`、`src/index.ts`（导出 `RateLimiter` 类型）。
- 测试：新增/修改覆盖了每一个修复点（重复注册返回 `IDENTIFIER_TAKEN` 且不覆盖旧密码、登录未知账号与错误密码返回同一个 `INVALID_CREDENTIALS`、`setIfNotExists` 在三个存储后端的行为、并发 `findOrCreate` 不产生孤儿记录、`revokeSessions` 后旧 session 失效、`RateLimiter` 拒绝时不调用 Provider）。`pnpm typecheck`/`pnpm test`（72 个用例）/`pnpm build` 全绿。
- 文档：`docs/{SPEC,ARCHITECTURE,BUSINESS_FLOW,nextsession}.md` 同步更新（错误码表、接口签名、时序图、风险清单）。`examples/basic-local-auth/index.mjs` 同步了新的 secret 长度要求和错误码，并新增了 `IDENTIFIER_TAKEN`/`revokeSessions` 的断言。

### 复审（同一天，紧接着上面这轮修复之后）又发现并修了 4 个问题

修完账户接管/用户枚举/session 撤销/限流钩子之后，用户要求"再全面审计一次"。这次复审专门盯着**这一轮新写的代码**（而不是重新过一遍老代码），发现 4 个问题，都已修复：

1. **`createUserStore.findOrCreate` 仍有一个更窄的残留竞态**：抢占 `identities` 指针和写 `users` 记录是两次独立的存储调用，不在一个事务里。输了抢占的一方如果在赢家还没写完 `users` 记录时就去查，会把"还没写完"误判成"悬空指针"，进而自行抢占覆盖，产生孤儿记录（比原来的账户接管 bug 窄得多，需要 postgres/mongo 这种有真实网络延迟的后端 + 毫秒级并发窗口）。**修复**：`findWinner` helper，查不到时最多重试 3 次、每次间隔 15ms，仍查不到才判定为真正悬空并自行纠正指针。
2. **`tokenVersion` 没有对字段缺失做防御性兜底**：如果哪天存在这次改动之前写入、没有 `tokenVersion` 字段的历史 `IdentityRecord`，`verifySession`/`revokeSessions` 会分别误判成"已撤销"和算出 `NaN`。**修复**：`createUserStore.ts` 的 `getById`/`updateMetadata`/`revokeSessions`/`refreshExisting` 全部读取时 `?? 0` 兜底；`AuthClient.verifySession` 也加了同样的兜底（防御第三方 `UserStore` 实现不做这个归一化）。
3. **`RateLimiter.consume()` 抛异常时不会被转换成 `AuthError`**：如果限流器本身出故障（比如 Redis 连不上），原始异常会直接冒泡，跟"第三方异常必须转换成 AuthError"这条 SDK 统一规则不一致。**修复**：`AuthClient.login()` 里包了一层 try/catch，转换成 `AuthError("RATE_LIMITED")`，**fail-closed**（限流器故障时拒绝登录，而不是放行——故障时往往正是最需要拦截异常流量的时候）。
4. **`RateLimiter` 接口文档没提醒"不要打日志"**：`consume(providerName, input)` 的 `input` 对 Local Provider 来说包含明文密码。**修复**：在 `RateLimiter.ts` 和 `SPEC.md` 1.6 节都加了这条警告。

新增测试覆盖了这 4 点（`createUserStore.test.ts` 新增 4 个用例，`AuthClient.test.ts` 新增 2 个用例），`pnpm typecheck`/`pnpm test`（78 用例）/`pnpm build` 全绿。

### 尚未做的验证（下一次会话需要注意）

- **`examples/basic-local-auth` 还没有针对本轮改动重新跑过端到端安装验证**：这个 example 项目的 `package.json` 依赖的是 `github:...#v0.1.0` 这个已发布的 tag，指向的是**修复之前**的旧代码。已经把 `index.mjs` 的源码同步改成了新契约（新 secret 长度、新错误码、`IDENTIFIER_TAKEN`/`revokeSessions` 断言），但这些改动只有在**打一个新 tag 并让这个 example 重新 `pnpm install` 指向新 tag**之后才能真正跑通验证（打 tag/发布是有对外影响的操作，本轮没有做，需要用户确认后再执行）。
- 本轮修复涉及破坏性契约调整（`AuthErrorCode`、`LocalProviderConfig.createCredential`、`KeyValueStore`、`UserStore`、`IdentityRecord`），但项目还没有除 `v0.1.0` 之外的下游消费方，所以直接改了没做兼容层——如果后续要发新版本，这些都是 breaking change，版本号需要按 [ARCHITECTURE.md 第 17 节](./ARCHITECTURE.md#17-兼容性与升级策略)升到会触发 major 的那一档（目前还是 `0.x`，语义上从宽）。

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

- ~~**JWT session 没有撤销/黑名单机制**~~：**已在 2026-07-16 的审计修复轮次解决**，见上面"当前进度（2026-07-16）"——`IdentityRecord.tokenVersion` + `AuthClient.revokeSessions(id)`。
- ~~**没有登录频率限制**~~：**已在 2026-07-16 加了可插拔的 `RateLimiter` 钩子**（不含具体存储实现，见上面"当前进度（2026-07-16）"）。
- **Storage 层是最小可用实现，没有生产级配置**：`pg.Pool`、`MongoClient` 都用默认连接池参数，没有暴露超时/池大小/重试策略的配置项。
- **`updateMetadata` 是浅合并，不支持删除某个 key**（只能覆盖成 `undefined`，不能真正从对象里删掉）——如果业务需要"彻底删除某个 metadata 字段"，目前的 API 不支持，需要单独设计。
- **`namespace` 名的白名单校验**（`/^[a-zA-Z0-9_]+$/`）目前只在三个 Storage 后端里各自实现了一遍，没有抽出共享工具之外的进一步复用检查——如果以后新增第四种数据库后端，容易漏掉这个校验，需要留意。
- **`AuthClientConfig.userStore` 必填**：这是本轮刻意做的破坏性设计决定（不保留"无身份层"的旧模式），如果以后确实有人只想要"纯 Provider 调度，不要身份/Session"，需要重新讨论是否值得为此增加可选路径。

## 下一步动作

发布验证已经做完，等用户决定：先做 v0.2（OAuth Provider），还是先补 CI/lint/PostgreSQL-MongoDB 的 examples。
