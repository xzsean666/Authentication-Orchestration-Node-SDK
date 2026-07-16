# Auth SDK 架构设计

> Version: MVP v0.1
>
> Status: Design
>
> Language: TypeScript / Node.js
>
> 包管理器：pnpm
>
> 分发方式：GitHub 直装（不发布 npm registry），见 [BUILD.md](./BUILD.md)

---

## 1. 定位

Auth SDK 是一个面向 Node.js 的**认证编排 SDK（Authentication Orchestration SDK）**。

它不是 Identity Service，也不是 IAM Server。它不管理用户表、不管理权限、不管理组织架构。

它只做一件事：

> **统一所有 Provider 的认证方式，输出统一的用户信息（`AuthUser`）。**

支持但不限于：

- Local Password
- Supabase / Firebase / Clerk / Auth0 / Better Auth
- GitHub / Google / Apple / Discord / WeChat OAuth
- 任意 OAuth2 Provider

---

## 2. 设计目标

### 2.1 Provider First

所有认证方式都是 Provider。SDK Core 永远不知道 GitHub、Google、Firebase、Supabase 具体是什么，它只知道 `Provider` 接口。新增 Provider 不需要修改 Core。

### 2.2 Plugin First

SDK 不绑定任何数据库。Prisma / Drizzle / Kysely / TypeORM / Mongoose / Redis 等能力全部作为 Plugin，Core 不依赖任何 ORM。

### 2.3 Stateless（v0.1 实现后调整过一次定位，见下方说明）

SDK 不负责 RBAC、Organization、Tenant、Permission 这些复杂的业务建模。这些交给业务系统。

> **这条原则在 v0.1 实现过程中做过一次方向调整**：最初的设计是"SDK 完全不碰 Session，只负责校验凭证 → 返回 `AuthUser`"。但用户明确的实际目标是"不管从哪个 Provider 登录，都要拿到一个统一的内部 `id` 和一个能被这个 SDK 自己校验的 session/JWT，用户的自定义属性存在一个 `metadata` 字段里,可以按 id 读/改"——如果 SDK 完全不管这一层，每接一个项目都要重新发明一遍"登录成功后怎么让状态在多个请求间生效"，这恰恰是大部分人认为"auth 应该被管好"的核心部分。
>
> 所以现在的立场是：SDK **不管**"Session 存储的复杂语义"（多设备下线、黑名单、单点强制登出），但**内置**一个轻量的、基于 JWT 的身份令牌签发/校验机制（`AuthClient.login/register/verify` 返回 `{ user, session }`，`AuthClient.verifySession(token)` 校验），并维护一份 Provider 无关的统一用户身份记录（`IdentityRecord`：`id` + `metadata`，见第 9 节）。这依然是无状态的——SDK 自己不维护"当前有哪些活跃 session"这类可变服务端存储列表，JWT 校验只依赖签名、过期时间和 `IdentityRecord.tokenVersion` 这一个整数（不是一份活跃 session 清单），`metadata` 的存储通过第 11 节的 Storage/Identity Plugin 实现。
>
> **后续再补充一次修正**：上面这段最初写的时候，"撤销"这件事完全没做，只留了"过期"和"删除记录"两种失效方式（见第 6 节历史说明）。审计发现"改密码/被盗后无法让旧 session 立即失效"是一个真实风险后，补上了一个`tokenVersion`版本号机制：`IdentityRecord` 新增 `tokenVersion` 字段，`AuthClient.login/register/verify` 签发 JWT 时把它一起签进去（`{ sub, ver }`），`verifySession` 校验时额外比对 `ver` 是否等于当前 `tokenVersion`，不一致就判定为已撤销。`AuthClient.revokeSessions(id)` 把 `tokenVersion` 加一，从而让这个 `id` 名下所有旧 session 一次性失效。这仍然是无状态的——SDK 不需要记住"哪些 token 曾经被签发过"，只需要一个单调递增的整数。

### 2.4 Modular

新增任何 Provider 的流程固定为：**新建 Provider → 在 ProviderManager 注册 → 完成**，不允许修改已有代码。

### 2.5 Easy Upgrade

MVP 保持最小可用集合；Passkey / MFA / Magic Link / SMS / Email OTP / WebAuthn 等能力必须作为独立模块增量接入，不得让 Core 膨胀。

### 2.6 Easy to Adopt（新增，对应本项目实际目标）

其他 Node.js 后端项目通过 `pnpm add github:xzsean666/Authentication-Orchestration-Node-SDK#<tag>` 直接安装，无需部署额外服务、无需数据库迁移，即可拥有一套开箱可用的多 Provider 登录能力。安装成本和心智负担必须保持在"加一个依赖"的量级，而不是"接入一个新系统"。

---

## 3. 总体架构

```
                    Application

                          │

                    AuthClient

                          │

                  ProviderManager

        ┌────────────┬─────────────┬────────────┐

        │            │             │

     Local      Supabase      Github OAuth

        │            │             │

        └────────────┴─────────────┘

                  AuthUser
```

整个 SDK 只有一个入口：`AuthClient`。

---

## 4. 目录结构

> 与用户初稿相比，这里做了一处修正：`core/`、`providers/`、`auth/`、`plugins/`、`adapters/`、`utils/` 统一收拢到 `src/` 之下，避免出现"`src/` 与 `core/` 同级"这种不一致的结构（初稿里两者是并列关系，会导致 TypeScript 的 `rootDir`/发布产物路径产生歧义）。

```
Authentication-Orchestration-Node-SDK/
├── src/
│   ├── core/
│   │   ├── AuthClient.ts
│   │   ├── ProviderManager.ts
│   │   ├── Context.ts
│   │   ├── Config.ts
│   │   ├── Errors.ts
│   │   ├── Types.ts
│   │   ├── Constants.ts
│   │   └── UserStore.ts            # UserStore/IdentityRecord 接口(Core 定义,不实现)
│   │
│   ├── providers/
│   │   ├── base/                  # 接口，v0.1 已定义（含 v0.2+ 才用到的 OAuthProvider）
│   │   │   ├── AuthProvider.ts
│   │   │   ├── OAuthProvider.ts
│   │   │   ├── PasswordProvider.ts
│   │   │   └── TokenProvider.ts
│   │   │
│   │   ├── local/                 # v0.1 已实现
│   │   ├── supabase/               # v0.1 已实现
│   │   ├── firebase/               # v0.3 待实现
│   │   ├── clerk/                  # v0.3 待实现
│   │   ├── auth0/                  # v0.3 待实现
│   │   ├── github/                 # v0.2 待实现
│   │   ├── google/                 # v0.2 待实现
│   │   ├── apple/                  # v0.2 待实现
│   │   ├── discord/                # Roadmap 待排期
│   │   └── wechat/                 # Roadmap 待排期
│   │
│   ├── auth/
│   │   ├── login.ts                # v0.1 已实现
│   │   ├── register.ts             # v0.1 已实现
│   │   └── verify.ts               # v0.1 已实现
│   │   # refresh/logout 暂不实现：AuthProvider 接口没有对应方法，
│   │   # SDK 又是 Stateless，语义待有真实需求（如 OAuth token 刷新）时再设计
│   │
│   ├── plugins/
│   │   ├── storage/                 # v0.1 已实现：KV 存储抽象(sqlite/postgresql/mongodb)
│   │   │   ├── KeyValueStore.ts
│   │   │   ├── StorageConnection.ts
│   │   │   ├── connectStorage.ts
│   │   │   ├── sqliteConnection.ts      # better-sqlite3
│   │   │   ├── postgresConnection.ts    # pg
│   │   │   ├── mongoConnection.ts       # mongodb
│   │   │   └── createLocalCredentialStore.ts
│   │   ├── identity/                # v0.1 已实现：统一用户身份 + metadata 的具体实现
│   │   │   └── createUserStore.ts
│   │   ├── prisma/                  # 未排期：如果有人想要关系型建模而不是 KV，可能的后续选项
│   │   ├── drizzle/                 # 同上
│   │   └── redis/                   # 同上
│   │
│   ├── adapters/
│   │   ├── bcrypt/                 # v0.1 已实现，LocalProvider 用
│   │   ├── logger/                 # v0.1 已实现，Context 用
│   │   ├── jwt/                    # v0.1 已实现，Context/AuthClient 用（session 签发/校验）
│   │   ├── crypto/                 # 推迟：v0.2 OAuth state 生成时再加
│   │   └── fetch/                  # 推迟：v0.2 基于 REST 的 OAuth Provider 再加
│   │
│   └── index.ts
│
├── docs/
├── AGENTS.md
├── README.md
└── package.json
```

> `plugins/prisma`、`plugins/drizzle`、`plugins/redis`、`adapters/crypto`、`adapters/fetch`、`utils/` 在 v0.1 代码里还不存在——按"不为假设中的未来需求写代码"的原则，只有真正有 Provider/Plugin 需要它们时才会创建，避免空目录和占位文件。当前实现进度以 [nextsession.md](./nextsession.md) 为准。

各目录职责：

| 目录 | 职责 |
|---|---|
| `src/core` | SDK 唯一稳定层：入口调度、Provider 生命周期、配置、错误、类型、`UserStore`/session 接口定义 |
| `src/providers` | 每个认证方式一个子目录，只依赖 `providers/base` 的接口和 `adapters` |
| `src/auth` | 面向业务动作的编排函数（login/register/verify），协调 Core 与 Provider |
| `src/plugins` | Core 定义接口的具体实现（存储、统一身份等），Core 不感知具体是哪个实现 |
| `src/adapters` | 封装第三方基础库（JWT、加密、HTTP 等），Provider/Core 不直接依赖第三方库 |
| `src/utils` | 与业务无关的纯函数工具（暂未创建，无真实内容前不建空目录） |

---

## 5. Core 模块

Core 是整个 SDK 最稳定的一层，任何 Provider 都不能直接依赖其它 Provider。依赖方向必须保持单向：

```
Application → Core → Provider Interface → Concrete Provider
```

永远不能反向依赖。Core 包括：`AuthClient`、`ProviderManager`、`Context`、`Config`、`Types`、`Errors`、`Constants`。

---

## 6. AuthClient

`AuthClient` 是整个 SDK 唯一入口：

```ts
const auth = new AuthClient({
  secret: process.env.AUTH_SECRET!, // 至少 32 字符，过短在构造期直接抛错
  userStore: createUserStore(storage), // 见第 11 节 Plugin 系统
  providers: [new LocalProvider(/* ... */), new SupabaseProvider(/* ... */)],
  rateLimiter: myRateLimiter, // 可选，见第 6.1 节
});

const { user, session } = await auth.login("local", { identifier: "a@example.com", password: "hunter2" });
// user: IdentityRecord { id, provider, providerUserId, email?, metadata, tokenVersion }
// session: 一个 JWT 字符串，发给前端存 cookie/header

const current = await auth.verifySession(session); // 校验 JWT + tokenVersion + 取回当前 metadata
await auth.updateMetadata(current.id, { plan: "pro" }); // 按 id 改 metadata（浅合并）
const fresh = await auth.getUser(current.id); // 按 id 查
await auth.revokeSessions(current.id); // 使这个 id 之前签发的所有 session 立即失效
```

`login`/`register`/`verify` 的第一个参数是 `ProviderManager` 里注册的 provider name，第二个参数是该 Provider 自己定义的凭证类型（见 [SPEC.md](./SPEC.md)）。三者返回值统一是 `{ user: IdentityRecord; session: string }`——**不管走的是哪个 Provider，业务层拿到的都是同一套 `id` + `session` 语义**，这是"统一管理 auth"这个目标在 API 层面的落地。

v0.1 没有实现 `logout`/`refresh`——`AuthProvider` 接口本身不包含这两个语义。但"改密码/被盗后让旧 session 立即失效"这个需求已经通过 `revokeSessions` + `tokenVersion` 版本号机制解决（不需要维护黑名单/活跃 session 列表，见第 2.3 节）：`session` 的失效方式现在是"过期"（JWT `exp`）、"这条 `IdentityRecord` 被删除"、"`tokenVersion` 被 `revokeSessions` 递增"三者之一。

### 6.1 登录频率限制（`RateLimiter`，可选）

`AuthClientConfig.rateLimiter` 是一个可选钩子（见 [SPEC.md 1.6 节](./SPEC.md)），只作用于 `login()`：

```ts
interface RateLimiter {
  consume(providerName: string, input: unknown): Promise<boolean>;
}
```

`consume` 返回 `false` 时，`login()` 直接抛 `AuthError("RATE_LIMITED")`，不会调用到具体 Provider。SDK 本身不内置任何存储实现（内存计数器/Redis/滑动窗口都是业务层的事），这和 `UserStore` 是同一个"Core 定义接口、业务层实现"的模式，避免 SDK 在暴力破解防护这件事上替调用方做选型。

`AuthClient` 自己不处理 Provider 的认证逻辑（调度给 Provider），也不实现 `UserStore`/JWT 签名算法本身（分别调度给 Plugin 层的 `UserStore` 实现和 Core 自己的 `JwtAdapter`）——它是"调度 + 组合"的角色，不是"全部自己实现"。

---

## 7. ProviderManager

负责 Provider 生命周期：注册、查找、发现、启用/禁用。内部实现是 `Map<string, AuthProvider>`（key 为 provider name，如 `local`、`github`、`supabase`）。`AuthClient` 永远通过 `ProviderManager` 获取 Provider，不直接持有 Provider 实例。

---

## 8. Provider 架构

所有认证方式都必须实现统一接口：

```ts
interface AuthProvider {
  name: string;
  login(): Promise<AuthUser>;
  register(): Promise<AuthUser>;
  verify(): Promise<AuthUser>;
}
```

Provider 只负责 `Credential → Verify → User` 这一条链路。Provider **不允许**：创建数据库、创建 Session、创建 JWT、写 Redis、写 ORM。Provider 永远是无状态的。详细的接口签名见 [SPEC.md](./SPEC.md)。

### 8.1 三类 Provider

- **Password Provider**（Local / Username-Password / Email-Password）→ 统一接口 `PasswordProvider`
- **OAuth Provider**（GitHub / Google / Apple / Discord / Slack）→ 统一接口 `OAuthProvider`
- **Token Provider**（Firebase / Supabase / Clerk / Better Auth / Auth0，流程为 `Token → Verify → User`）→ 统一接口 `TokenProvider`

---

## 9. 统一用户模型

所有 Provider 必须返回统一用户：

```ts
interface AuthUser {
  provider: string;
  providerUserId: string;
  email?: string;
  phone?: string;
  username?: string;
  avatar?: string;
  metadata?: Record<string, any>;
}
```

例如 GitHub User / Firebase User / Supabase User 都要在各自 Provider 内部转换为 `AuthUser`。SDK 内部（Core、`auth/*`）永远只认识 `AuthUser`，不认识任何 Provider 原生用户类型。

### 9.1 `AuthUser` 与 `IdentityRecord` 的关系

`AuthUser` 是 **Provider 层**的输出——"这次凭证校验，Provider 那边认为这是谁"，每次调用都是新算出来的，不带内部 `id`。

`IdentityRecord`（定义在 `src/core/UserStore.ts`）是 **`AuthClient` 层**的输出——`AuthClient` 拿到 `AuthUser` 后，通过 `UserStore.findOrCreate({ provider, providerUserId, ... })` 换算出一条**跨 Provider 稳定**的记录：

```ts
interface IdentityRecord {
  id: string;               // 内部生成，不管 Provider 是谁，同一个人始终是同一个 id
  provider: string;
  providerUserId: string;
  email?: string;
  phone?: string;
  username?: string;
  avatar?: string;
  metadata: Record<string, unknown>; // 业务自定义属性，只能通过 updateMetadata 修改
}
```

`login`/`register`/`verify` 返回的是 `IdentityRecord`（包在 `{ user, session }` 里），不是裸 `AuthUser`——业务层完全不需要关心 `AuthUser`，只需要认识 `IdentityRecord.id` 和 `metadata`。

---

## 10. 认证流程

```
Application → AuthClient → ProviderManager → Provider → AuthUser
                                                              │
                                                    UserStore.findOrCreate
                                                              │
                                                    IdentityRecord + JWT 签名
                                                              │
                                                              ▼
                                              { user: IdentityRecord, session } → Application
```

SDK 本身不保存"哪些 session 当前有效"这类可变服务端状态；`IdentityRecord` 的持久化职责在 `UserStore`（Plugin 层实现，见第 11 节），不在 Core。

---

## 11. Plugin 系统

SDK Core 不依赖任何具体数据库。Core 只定义接口（`UserStore`，见第 9.1 节），具体实现由 Plugin 层提供，业务在构造 `AuthClient` 时显式传入——这和 `providers/base` 定义接口、`providers/local` 提供实现是同一个模式。

v0.1 实现了两个 Plugin：

**`src/plugins/storage`**：一个通用的 Key-Value 连接抽象，`{ type: "sqlite"|"postgresql"|"mongodb", url }` → 一个 `StorageConnection`，同一个连接下可以开多个 namespace（"表"）：

```ts
const storage = await connectStorage({ type: "postgresql", url: process.env.DATABASE_URL! });
const kv = storage.namespace<MyValueType>("some_table");
```

三种数据库背后分别是 `better-sqlite3` / `pg` / `mongodb`，都是可选 peerDependency——用哪个数据库才需要装哪个驱动。换数据库只改 `type`/`url`，上层代码不用动。

**`src/plugins/identity`**：`createUserStore(storage)`，用 `storage` 的两个 namespace（`auth_sdk_users`、`auth_sdk_identities`）实现 Core 的 `UserStore` 接口——这是"不管从哪个 Provider 登录都能拿到同一个内部 `id`"这个能力的具体落地。

`plugins/prisma`、`plugins/drizzle`、`plugins/redis` 这类基于 ORM 的实现目前还没有——如果以后有人需要关系型建模而不是 KV，可以在这个位置补一个新的 `UserStore`/`findCredential` 实现，Core 不用改。

---

## 12. Adapter 层

Adapter 封装基础能力，Provider/Core 不直接依赖第三方库，而是通过 Adapter：

```
GithubProvider → HttpAdapter → GitHub API   ✅（v0.2 落地时遵循）
GithubProvider → fetch()                    ❌
```

v0.1 实现了两个：`bcrypt`（`LocalProvider` 用来做密码哈希）、`jwt`（`Context`/`AuthClient` 用来签发、校验 session token，见第 6 节）。`crypto`、`fetch` 目前没有真实调用点，推迟到 v0.2 基于 REST 的 OAuth Provider 落地时再加——这样做的意义：更换底层 HTTP 库、Mock 测试、统一超时/重试策略时只需改 Adapter，不用碰所有 Provider。

---

## 13. Context

所有模块共享 Context，避免大量重复 import：

```ts
ctx.config;
ctx.logger;
ctx.jwt; // v0.1 新增，AuthClient 签发/校验 session 用
```

Context 生命周期跟随 `AuthClient` 实例。`ctx.crypto`/`ctx.fetch` 目前不存在——同第 12 节，等真正有 Provider 需要时再加，不提前放进 Context。

---

## 14. Config

统一配置入口，所有 Provider 的配置在构造 `AuthClient` 时集中传入：

```ts
interface AuthClientConfig {
  secret: string;          // 必填，JwtAdapter 签名密钥
  providers: AuthProvider[];
  userStore: UserStore;    // 必填，见第 9.1/11 节
  session?: { expiresIn?: string }; // 可选，默认 "7d"
}
```

```ts
const auth = new AuthClient({
  secret: process.env.AUTH_SECRET!,
  userStore: createUserStore(storage),
  providers: [
    new LocalProvider(createLocalCredentialStore(storage.namespace("local_credentials"))),
    new SupabaseProvider({ url: "", anonKey: "" }),
  ],
});
```

`userStore` 是必填项，不是可选的兼容旧模式——这是有意的设计决定：既然目标就是"装了这个 SDK 就把统一身份管完"，维持一个"不带身份层的旧用法"只会让 API 表面更复杂，没有实际收益。

---

## 15. 错误处理

统一错误模型：

```ts
class AuthError {
  code: string;
  message: string;
  provider?: string;
}
```

统一错误码见 [SPEC.md](./SPEC.md#错误码)。所有 Provider 抛出的第三方原生错误，必须在 Provider 内部转换为 `AuthError`，禁止把第三方 SDK 的原生异常直接抛给业务层。

---

## 16. 包与导出策略

> 对应"其他 Node.js 项目 `pnpm add` 即用"的目标，这是新增的一节，用户初稿中没有。

本项目发布为**单一 npm 包**，不拆成 monorepo/多包，但通过 `package.json` 的 `exports` 字段做**subpath exports**，让消费方按需引入、避免打包进未使用的第三方 SDK：

```jsonc
{
  "name": "auth-sdk",
  "type": "module",
  "exports": {
    ".": {
      "import": { "types": "./dist/index.d.ts", "default": "./dist/index.js" },
      "require": { "types": "./dist/index.d.cts", "default": "./dist/index.cjs" }
    },
    "./providers/local": { "...": "同上结构，指向 dist/providers/local/index.*" },
    "./providers/supabase": { "...": "同上结构，指向 dist/providers/supabase/index.*" },
    "./providers/github": { "...": "v0.2 新增时补充" },
    "./plugins/prisma": { "...": "v0.4 新增时补充" }
  }
}
```

> 因为 `package.json` 声明了 `"type": "module"`，tsup 产出的 ESM 文件用 `.js` 扩展名、CJS 用 `.cjs`；两者各自的 `.d.ts`/`.d.cts` 通过 `exports` 里 `import`/`require` 各自的 `types` 字段分别指向，而不是共用一份顶层 `types`，这样 TypeScript 在 ESM 和 CJS 两种解析模式下都能拿到正确的类型声明。

消费方写法：

```ts
import { AuthClient } from "auth-sdk";
import { GithubProvider } from "auth-sdk/providers/github";
```

只 import 用到的 Provider 子路径，未使用的 Provider 代码及其第三方依赖（如 `firebase-admin`、`@octokit/*`）不会被打包进产物。这些第三方 SDK 在 `package.json` 中登记为 `peerDependencies`，并在 `peerDependenciesMeta` 中标记 `optional: true`，避免消费方被迫安装用不到的依赖。

**分发方式**是 GitHub 直装（`pnpm add github:xzsean666/Authentication-Orchestration-Node-SDK#<tag>`），不发布到 npm registry。因此没有 `npm publish` 产出的预构建包，构建产物由 `package.json` 的 `prepare` 生命周期脚本在安装期间自动生成。完整安装/发布流程见 [BUILD.md](./BUILD.md)。

---

## 17. 兼容性与升级策略

> 对应"易升级"目标，这是新增的一节。

- `AuthProvider` / `PasswordProvider` / `OAuthProvider` / `TokenProvider` / `AuthUser` / `AuthError` / `UserStore` / `IdentityRecord` 是 SDK 对外的**稳定契约**。这些接口的破坏性变更（删除字段、改变字段语义、改变方法签名）才允许触发 major 版本号提升，且必须在 release note 中显式说明迁移方式。
- 新增 Provider、新增 Plugin、新增 Adapter 视为向后兼容的能力扩展，对应 minor 版本号提升。
- 修复 Bug、内部实现调整（不影响上述接口）对应 patch 版本号提升。
- 版本号与 git tag 一一对应（`v0.1.0` → tag `v0.1.0`），消费方通过在安装地址里指定 tag 来锁定版本，见 [BUILD.md](./BUILD.md)。

---

## 18. 设计原则

- **单一职责**：一个模块只做一件事情。
- **开闭原则**：新增 Provider 不修改 Core。
- **Dependency Inversion**：Core 依赖 Interface，Provider 实现 Interface。
- **Stateless**：SDK 不保存状态。
- **Provider Isolation**：Provider 之间互相隔离，不能直接调用。
- **Plugin Architecture**：所有数据库能力必须插件化。
- **Interface First**：先定义 Interface，再实现。
- **Composition over Inheritance**：优先组合，而不是继承。

---

## 19. MVP Scope（v0.1，已实现）

- **Core**：AuthClient(含统一身份/session 编排、`tokenVersion` 撤销校验、可选 `RateLimiter` 钩子)、ProviderManager、Context、Config(`secret` 最小长度校验)、Errors、Types、Constants、UserStore(接口，含 `revokeSessions`)、RateLimiter(接口)
- **Provider**：Local Provider（`PasswordProvider`，存储由业务层注入回调；`register` 对已存在的 identifier 抛 `IDENTIFIER_TAKEN`；`login` 统一返回 `INVALID_CREDENTIALS`，不区分账号是否存在）、Supabase Provider（依赖官方 `@supabase/supabase-js`）
- **Adapter**：Bcrypt（`bcryptjs`）、Logger、JWT（`jose`，session 签发/校验）。Crypto/Fetch 推迟到实际有 Provider 需要时再加（见第 4 节目录结构的说明）
- **Plugin**：`plugins/storage`(sqlite/postgresql/mongodb 的 KV 连接抽象，`KeyValueStore.setIfNotExists` 原子写)、`plugins/identity`(`createUserStore`，统一身份记录的具体实现，`findOrCreate` 对新身份原子抢占，避免并发孤儿记录)
- **`src/auth`**：`login`/`register`/`verify` 已实现；`refresh`/`logout` 暂不实现（原因见第 4 节、第 6 节）

---

## 20. Roadmap

| 版本 | 内容 |
|---|---|
| v0.1 | Local Password、Supabase、ProviderManager、AuthClient |
| v0.2 | GitHub、Google、Apple |
| v0.3 | Firebase、Clerk、Better Auth、Auth0 |
| v0.4 | Prisma Plugin、Redis Plugin、Drizzle Plugin |
| v0.5 | Passkey、WebAuthn、MFA、Magic Link、Email OTP、SMS OTP |

---

## 21. 架构哲学

Auth SDK 不是身份管理系统（IAM），也不是认证服务器（Identity Provider）。它的定位是一个**轻量、可插拔的认证编排 SDK，内置统一身份与 session 管理**。

SDK 统一各种身份认证方式、输出统一的用户身份（`IdentityRecord`）和可校验的 session，不关心业务层如何设计权限模型、组织结构、RBAC。

- Core 永远保持稳定，不依赖任何具体 Provider 或具体 Plugin 实现。
- 所有认证能力均通过 Provider 扩展。
- 所有存储/基础设施能力均通过 Plugin 或 Adapter 提供，Core 只依赖它们定义的接口。
- 新增功能以模块形式扩展，而不是修改核心。
- 不维护"当前有哪些活跃 session"这类可变服务端状态（见第 2.3 节），但内置 JWT 签发/校验、统一用户身份记录、`tokenVersion` 撤销机制——这是本次实现过程中，根据"装了就能管完 auth"这个真实目标做的方向调整，不是从一开始就有的设计。
- 保持"一次 `pnpm add` 即可用"的安装体验，这是本 SDK 相对于自建认证系统的核心价值。

最终目标：构建一个高度模块化、易于扩展、易于维护的认证 SDK，使未来新增任何 Provider、Plugin 或认证方式时，都无需修改现有核心架构。
