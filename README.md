# Auth SDK

> Authentication Orchestration SDK for Node.js — 统一各种登录方式，输出统一的用户模型，不绑定数据库、不管 Session。

状态：**MVP 设计阶段**（v0.1，Local + Supabase）。当前仓库只有文档，尚无实现代码，详见 [docs/nextsession.md](./docs/nextsession.md)。

---

## 这是什么

Auth SDK 不是身份管理系统（IAM），也不是认证服务器。它是一个轻量、无状态的**认证编排层**：你的 Node.js 后端项目 `pnpm add` 它之后，用同一套 API 接入 Local 密码登录、Supabase、Firebase、Clerk、Auth0、GitHub/Google/Apple/Discord OAuth 等任意数量的登录方式，SDK 把它们统一转换成同一个 `AuthUser` 类型，剩下的（Session、用户表、权限）仍由你的业务系统决定。

详细架构见 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)。

---

## 安装

本项目不发布到 npm registry，直接从 GitHub 安装，并锁定到一个 tag：

```bash
pnpm add github:xzsean666/Authentication-Orchestration-Node-SDK#v0.1.0
```

完整安装说明（含版本升级、`prepare` 自动构建原理）见 [docs/BUILD.md](./docs/BUILD.md)。

## 使用

```ts
import { AuthClient } from "auth-sdk";
import { SupabaseProvider } from "auth-sdk/providers/supabase";

const auth = new AuthClient({
  secret: process.env.AUTH_SECRET!,
  providers: [new SupabaseProvider({ url: "...", anonKey: "..." })],
});

const user = await auth.login("supabase", { identifier: "a@example.com", password: "hunter2" });
```

按需从子路径 import 用到的 Provider（`auth-sdk/providers/<name>`），未使用的 Provider 及其第三方依赖不会被打包进你的项目。

---

## 特性

- **Provider-first**：新增登录方式不需要改动 SDK 核心。
- **Plugin-first**：不绑定任何数据库/ORM，数据库能力完全可选。
- **Stateless**：不管理 Session、用户表、权限，只负责"凭证 → 统一用户"。
- **TypeScript 全类型**，接口规格见 [docs/SPEC.md](./docs/SPEC.md)。
- **按需引入**：子路径导出 + ESM/CJS 双格式，不用的 Provider 不进你的产物。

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
| v0.1 | Local Password、Supabase |
| v0.2 | GitHub、Google、Apple |
| v0.3 | Firebase、Clerk、Better Auth、Auth0 |
| v0.4 | Prisma / Redis / Drizzle Plugin |
| v0.5 | Passkey、WebAuthn、MFA、Magic Link、OTP |
