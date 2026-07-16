# Auth SDK

> Authentication Orchestration SDK for Node.js — 统一各种登录方式，不管走哪个 Provider，都给你同一个内部 `id`、一个可校验的 session，以及一个可以按 id 读/改的 `metadata`。

状态：**v0.1 MVP 已实现**（Core + Local + Supabase + 统一身份/Session + SQLite/PostgreSQL/MongoDB 存储）。当前进度与待办见 [docs/nextsession.md](./docs/nextsession.md)。

---

## 这是什么

Auth SDK 不是身份管理系统（IAM），也不是认证服务器。它是一个轻量、可插拔的**认证编排层**：你的 Node.js 后端项目 `pnpm add` 它之后，用同一套 API 接入 Local 密码登录、Supabase、以后的 Firebase/Clerk/Auth0/GitHub/Google 等任意数量的登录方式。

不管用户从哪个 Provider 登录，SDK 都会：

1. 换算出一个**跨 Provider 稳定的内部 `id`**（同一个人不管走 Local 还是 Supabase，只要你希望，都能落到你自己数据库的同一条记录）。
2. 签发一个 SDK 自己能校验的 **session（JWT）**。
3. 维护一份可以按 `id` 读/改的 **`metadata`**（业务自定义属性，jsonb 式，浅合并更新）。

存储后端可以是 **SQLite / PostgreSQL / MongoDB** 三选一，换数据库只改一行配置。详细架构见 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)。

---

## 安装

本项目不发布到 npm registry，直接从 GitHub 安装，并锁定到一个 tag：

```bash
pnpm add github:xzsean666/Authentication-Orchestration-Node-SDK#v0.1.0
```

完整安装说明（含版本升级、`prepare` 自动构建原理、SQLite 的 pnpm 构建脚本审批坑）见 [docs/BUILD.md](./docs/BUILD.md)。

## 使用

```ts
import { AuthClient } from "auth-sdk";
import { LocalProvider } from "auth-sdk/providers/local";
import { SupabaseProvider } from "auth-sdk/providers/supabase";
import { connectStorage, createLocalCredentialStore } from "auth-sdk/plugins/storage";
import { createUserStore } from "auth-sdk/plugins/identity";

// 存储只需要配一次：{ type, url } 三选一（sqlite / postgresql / mongodb）
const storage = await connectStorage({ type: "postgresql", url: process.env.DATABASE_URL! });

const auth = new AuthClient({
  secret: process.env.AUTH_SECRET!,
  userStore: createUserStore(storage),
  providers: [
    new LocalProvider(createLocalCredentialStore(storage.namespace("local_credentials"))),
    new SupabaseProvider({ url: process.env.SUPABASE_URL!, anonKey: process.env.SUPABASE_ANON_KEY! }),
  ],
});

// 不管走 local 还是 supabase，返回的都是同一套 { user, session }
const { user, session } = await auth.login("local", { identifier: "a@example.com", password: "hunter2" });

const current = await auth.verifySession(session);       // 校验 session + 取回最新 metadata
await auth.updateMetadata(current.id, { plan: "pro" });   // 按 id 改 metadata（浅合并）
const fresh = await auth.getUser(current.id);             // 按 id 查
```

按需从子路径 import 用到的 Provider/Plugin（`auth-sdk/providers/<name>`、`auth-sdk/plugins/<name>`），未使用的部分及其第三方依赖不会被打包进你的项目。

一个可以直接跑起来的完整例子（独立项目，真实通过 GitHub 安装）见 [`examples/basic-local-auth`](./examples/basic-local-auth)。

---

## 特性

- **Provider-first**：新增登录方式不需要改动 SDK 核心。
- **统一身份 + Session**：不管哪个 Provider 登录，都是同一套 `{ id, session, metadata }`，`verifySession`/`getUser`/`updateMetadata` 由 SDK 自己实现，不用每个项目重新造轮子。
- **存储可插拔**：SQLite / PostgreSQL / MongoDB 三选一，一份连接配置搞定 Local 凭证存储和统一身份存储，换数据库不用改业务代码。
- **TypeScript 全类型**，接口规格见 [docs/SPEC.md](./docs/SPEC.md)。
- **按需引入**：子路径导出 + ESM/CJS 双格式，不用的 Provider/存储驱动不进你的产物。

---

## 文档索引

| 文档 | 内容 |
|---|---|
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | 系统架构、模块划分、数据流、包与分发策略 |
| [docs/SPEC.md](./docs/SPEC.md) | 接口签名、错误码、命名规范 |
| [docs/BUILD.md](./docs/BUILD.md) | 安装、构建、release 流程 |
| [docs/INTEGRATIONS.md](./docs/INTEGRATIONS.md) | 各 Provider/Plugin 的官方文档链接 |
| [docs/nextsession.md](./docs/nextsession.md) | 当前进度与待办 |
| [AGENTS.md](./AGENTS.md) | AI 协作规范 |

---

## Roadmap

| 版本 | 内容 |
|---|---|
| v0.1 | Local Password、Supabase、统一身份/Session、SQLite/PostgreSQL/MongoDB 存储 |
| v0.2 | GitHub、Google、Apple OAuth |
| v0.3 | Firebase、Clerk、Better Auth、Auth0 |
| v0.4+ | Prisma/Drizzle 等 ORM 式存储（如果需要关系型建模而不是 KV） |
| v0.5 | Passkey、WebAuthn、MFA、Magic Link、OTP |
