# 构建与使用说明

> 本 SDK **不发布到 npm registry**，而是直接从 GitHub 仓库 `github.com/xzsean666/Authentication-Orchestration-Node-SDK` 通过 pnpm 的 git 依赖能力安装。这一节是面向"消费方项目"和"本仓库维护者"两种读者写的，分别看第 2 节和第 3 节。

---

## 1. 环境要求

- Node.js `>= 18`（`package.json` 的 `engines.node`）。
- 包管理器：pnpm（本项目及推荐的消费方项目都使用 pnpm，不使用 npm/yarn）。
- 如果要用 `plugins/storage` 的 `type: "sqlite"` 后端（`better-sqlite3`），见第 2.4 节的 pnpm 构建脚本审批说明——这是一个真实会踩到的坑，不是理论风险。

---

## 2. 消费方：如何安装与使用

### 2.1 安装

**必须**在安装地址后面带上 git tag，锁定到一个具体版本，不要只写裸仓库地址（裸地址会漂浮在默认分支最新 commit 上，不可复现、也无法感知破坏性变更）：

```bash
pnpm add github:xzsean666/Authentication-Orchestration-Node-SDK#v0.1.0
```

等价写法：

```bash
pnpm add git+https://github.com/xzsean666/Authentication-Orchestration-Node-SDK.git#v0.1.0
```

升级到新版本时，把 `#v0.1.0` 换成目标 tag，再 `pnpm install`。

### 2.2 安装时发生了什么

因为没有 npm registry 上预先构建好的产物，`package.json` 里会声明：

```jsonc
{
  "scripts": {
    "prepare": "pnpm build"
  }
}
```

pnpm 在处理 git 依赖时，会在本地拉取该 tag 对应的源码、安装其 `devDependencies`、执行 `prepare` 生命周期脚本完成构建，再把构建产物（`dist/`）暴露给消费方。这意味着：

- 本仓库不需要把 `dist/` 提交进 git（保持仓库干净）。
- 但 `prepare` 脚本本身必须可靠、无需额外网络/密钥即可完成构建，否则消费方的 `pnpm install` 会失败。

### 2.3 使用

```ts
import { AuthClient } from "auth-sdk";
import { LocalProvider } from "auth-sdk/providers/local";
import { SupabaseProvider } from "auth-sdk/providers/supabase";
import { connectStorage, createLocalCredentialStore } from "auth-sdk/plugins/storage";
import { createUserStore } from "auth-sdk/plugins/identity";

// 一份数据库连接，同时喂 Local 密码存储和统一用户身份存储
const storage = await connectStorage({ type: "postgresql", url: process.env.DATABASE_URL! });

const auth = new AuthClient({
  secret: process.env.AUTH_SECRET!,
  userStore: createUserStore(storage),
  providers: [
    new LocalProvider(createLocalCredentialStore(storage.namespace("local_credentials"))),
    new SupabaseProvider({ url: process.env.SUPABASE_URL!, anonKey: process.env.SUPABASE_ANON_KEY! }),
  ],
});

// 不管走 local 还是 supabase，都拿到同一套 { user, session }
const { user, session } = await auth.login("local", { identifier: "a@example.com", password: "hunter2" });

const current = await auth.verifySession(session);       // 校验 session，取回最新 metadata
await auth.updateMetadata(current.id, { plan: "pro" });   // 按 id 改 metadata（浅合并）
const fresh = await auth.getUser(current.id);             // 按 id 查
```

只 import 用到的 Provider/Plugin 子路径。`SupabaseProvider` 依赖官方 `@supabase/supabase-js`；三种存储后端分别依赖 `better-sqlite3`/`pg`/`mongodb`——全部是 optional peerDependency，只需要装你实际用到的那一个。

### 2.4 用 SQLite 存储时的一个坑：pnpm 默认阻止原生模块的构建脚本

`better-sqlite3` 需要在安装期编译/下载原生绑定，而 pnpm 出于安全考虑，默认**不会**自动运行依赖的构建脚本（即使你已经 `pnpm add` 成功，运行时也会报 `Could not locate the bindings file`）。本仓库自己开发时就踩过这个坑，解法是在**你自己项目**的 `package.json` 里显式允许：

```jsonc
{
  "pnpm": {
    "onlyBuiltDependencies": ["better-sqlite3"]
  }
}
```

或者交互式运行 `pnpm approve-builds` 手动勾选。这一步只有用到 `type: "sqlite"` 时才需要——`postgresql`/`mongodb` 的驱动都是纯 JS/无需编译的，不受影响。

---

## 3. 维护者：仓库内部开发

| 命令 | 用途 |
|---|---|
| `pnpm install` | 安装本仓库开发依赖 |
| `pnpm build` | 用 tsup 构建 `src/` 为 `dist/`（ESM + CJS + `.d.ts`/`.d.cts`） |
| `pnpm test` | 用 Vitest 跑单元测试 |
| `pnpm typecheck` | `tsc --noEmit`，只做类型检查不产出文件 |

暂无 `pnpm lint` 脚本（未接 ESLint/Biome 之类的工具），见 [nextsession.md](./nextsession.md) 的待办。

### 3.1 双输出格式

`package.json` 的 `exports` 字段需要同时提供 `import`（ESM）、`require`（CJS）、`types`（`.d.ts`）三个入口，具体 map 结构见 [ARCHITECTURE.md 第 16 节](./ARCHITECTURE.md#16-包与导出策略)。目的是让消费方无论自己是 ESM 还是 CJS 项目都能直接使用，不需要额外转译配置。

### 3.2 Release 流程（替代 npm publish）

1. 确认 `docs/ARCHITECTURE.md` 第 17 节的兼容性规则：本次改动是 major / minor / patch。
2. 更新 `package.json` 的 `version` 字段。
3. 打 tag：`git tag v0.1.0`。
4. 推送 tag：`git push origin v0.1.0`（推送代码本身按常规流程，不在此文档约定范围内自动执行）。
5. 通知消费方项目：新版本对应 tag 是什么，是否包含破坏性变更。

不存在 `npm publish` 步骤，`prepare` 脚本在消费方 `pnpm install` 时才会真正执行构建，因此本仓库的 release 只是"打一个可安装的 tag"，不产出任何需要人工上传的制品。
