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

### 2.3 Stateless

SDK 不负责 Session、RBAC、User Table、Organization、Tenant、Permission。这些交给业务系统。SDK 只负责 Authentication 本身（校验凭证 → 返回统一用户）。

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
│   │   └── Constants.ts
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
│   ├── plugins/                    # v0.4 待实现，MVP 阶段目录不存在
│   │   ├── prisma/
│   │   ├── drizzle/
│   │   ├── redis/
│   │   └── mongoose/
│   │
│   ├── adapters/
│   │   ├── bcrypt/                 # v0.1 已实现，LocalProvider 用
│   │   ├── logger/                 # v0.1 已实现，Context 用
│   │   ├── jwt/                    # 推迟：v0.1 没有 Provider 需要本地签发/校验 JWT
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

> `plugins/`、`adapters/jwt`、`adapters/crypto`、`adapters/fetch`、`utils/` 在 v0.1 代码里还不存在——按"不为假设中的未来需求写代码"的原则，只有真正有 Provider/Plugin 需要它们时才会创建，避免空目录和占位文件。当前实现进度以 [nextsession.md](./nextsession.md) 为准。

各目录职责：

| 目录 | 职责 |
|---|---|
| `src/core` | SDK 唯一稳定层：入口调度、Provider 生命周期、配置、错误、类型 |
| `src/providers` | 每个认证方式一个子目录，只依赖 `providers/base` 的接口和 `adapters` |
| `src/auth` | 面向业务动作的编排函数（login/register/verify/refresh/logout），协调 Core 与 Provider |
| `src/plugins` | 数据库/缓存等基础设施能力，Core 不感知，需业务显式 `auth.use(...)` |
| `src/adapters` | 封装第三方基础库（JWT、加密、HTTP 等），Provider 不直接依赖第三方库 |
| `src/utils` | 与业务无关的纯函数工具 |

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
  secret: "xxxxx",
  providers: [new LocalProvider(/* ... */), new SupabaseProvider(/* ... */)],
});

await auth.login("local", { identifier: "a@example.com", password: "hunter2" });
await auth.register("local", { identifier: "a@example.com", password: "hunter2" });
await auth.verify("supabase", { token: "..." });
```

方法的第一个参数是 `ProviderManager` 里注册的 provider name，第二个参数是该 Provider 自己定义的凭证类型（见 [SPEC.md](./SPEC.md)）。v0.1 没有实现 `logout`——`AuthProvider` 接口本身不包含 logout 语义，SDK 又是 Stateless（不管理 Session），logout 在当前架构下没有明确的执行内容，留到有 Session/Token 撤销需求时再设计（见 [nextsession.md](./nextsession.md)）。

`AuthClient` 自己不处理认证逻辑，只负责调度到正确的 Provider。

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

---

## 10. 认证流程

```
Application → AuthClient → ProviderManager → Provider → AuthUser → Application
```

SDK 不保存任何状态，每次调用都是一次独立的、无副作用（除凭证校验本身）的求值。

---

## 11. Plugin 系统

SDK 不依赖数据库。数据库/缓存能力全部 Plugin 化，业务显式接入：

```ts
auth.use(new PrismaPlugin());
auth.use(new RedisPlugin());
```

SDK Core 不感知 Plugin 的存在，Plugin 只是 Core 之外的可选增强层。MVP 阶段暂不实现，见第 15 节 Roadmap。

---

## 12. Adapter 层

Adapter 封装所有基础能力（JWT、Crypto、Hash、HTTP、Logger、Fetch、Random、UUID）。Provider 不直接依赖第三方库，而是通过 Adapter：

```
GithubProvider → HttpAdapter → GitHub API   ✅
GithubProvider → fetch()                    ❌
```

这样做的意义：更换底层 HTTP 库、Mock 测试、统一超时/重试策略时只需改 Adapter，不用碰所有 Provider。

---

## 13. Context

所有模块共享 Context，避免大量重复 import：

```ts
ctx.config;
ctx.logger;
ctx.jwt;
ctx.crypto;
ctx.fetch;
```

Context 生命周期跟随 `AuthClient` 实例。

---

## 14. Config

统一配置入口，所有 Provider 的配置在构造 `AuthClient` 时集中传入：

```ts
const auth = new AuthClient({
  secret: "xxxxx",
  providers: [
    new LocalProvider({ hash: "bcrypt" }),
    new SupabaseProvider({ url: "", anonKey: "" }),
    new GithubProvider({ clientId: "", clientSecret: "" }),
  ],
});
```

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

- `AuthProvider` / `PasswordProvider` / `OAuthProvider` / `TokenProvider` / `AuthUser` / `AuthError` 是 SDK 对外的**稳定契约**。这些接口的破坏性变更（删除字段、改变字段语义、改变方法签名）才允许触发 major 版本号提升，且必须在 release note 中显式说明迁移方式。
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

- **Core**：AuthClient、ProviderManager、Context、Config、Errors、Types、Constants
- **Provider**：Local Provider（`PasswordProvider`，存储由业务层注入回调）、Supabase Provider（依赖官方 `@supabase/supabase-js`）
- **Adapter**：Bcrypt（`bcryptjs`）、Logger。JWT/Crypto/Fetch 推迟到实际有 Provider 需要时再加（见第 4 节目录结构的说明）
- **Plugin**：暂不实现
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

Auth SDK 不是身份管理系统（IAM），也不是认证服务器（Identity Provider）。它的定位是一个**轻量、可插拔、无状态的认证编排 SDK**。

SDK 只负责统一各种身份认证方式、输出统一的用户模型，不关心业务层如何存储用户、管理 Session、设计权限模型或组织结构。

- Core 永远保持稳定，不依赖任何具体 Provider。
- 所有认证能力均通过 Provider 扩展。
- 所有基础设施能力均通过 Plugin 或 Adapter 提供。
- 新增功能以模块形式扩展，而不是修改核心。
- 保持无状态（Stateless），让 SDK 可以运行于任何 Node.js 框架或运行环境。
- 保持"一次 `pnpm add` 即可用"的安装体验，这是本 SDK 相对于自建认证系统的核心价值。

最终目标：构建一个高度模块化、易于扩展、易于维护的认证 SDK，使未来新增任何 Provider、Plugin 或认证方式时，都无需修改现有核心架构。
