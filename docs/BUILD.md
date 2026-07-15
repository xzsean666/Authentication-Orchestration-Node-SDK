# 构建与使用说明

> 本 SDK **不发布到 npm registry**，而是直接从 GitHub 仓库 `github.com/xzsean666/Authentication-Orchestration-Node-SDK` 通过 pnpm 的 git 依赖能力安装。这一节是面向"消费方项目"和"本仓库维护者"两种读者写的，分别看第 2 节和第 3 节。

---

## 1. 环境要求

- Node.js：与本仓库 `package.json` 中 `engines.node` 保持一致（待 Step 4 落地时确定具体版本，建议 LTS）。
- 包管理器：pnpm（本项目及推荐的消费方项目都使用 pnpm，不使用 npm/yarn）。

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
import { SupabaseProvider } from "auth-sdk/providers/supabase";

const auth = new AuthClient({
  secret: process.env.AUTH_SECRET!,
  providers: [new SupabaseProvider({ url: process.env.SUPABASE_URL!, anonKey: process.env.SUPABASE_ANON_KEY! })],
});

const user = await auth.login("supabase", { identifier: "a@example.com", password: "hunter2" });
```

只 import 用到的 Provider 子路径。`SupabaseProvider` 依赖官方 `@supabase/supabase-js`，作为 optional peerDependency 声明——用到它时需要额外 `pnpm add @supabase/supabase-js`；未使用的 Provider 对应的第三方依赖不需要安装。

---

## 3. 维护者：仓库内部开发

> 以下命令是约定，具体脚本实现留待 Step 4（代码实现阶段）落地。

| 命令 | 用途 |
|---|---|
| `pnpm install` | 安装本仓库开发依赖 |
| `pnpm build` | 构建 `src/` 为 `dist/`（ESM + CJS + `.d.ts`），建议使用 tsup |
| `pnpm test` | 运行单元测试，建议使用 Vitest |
| `pnpm lint` | 静态检查 |

### 3.1 双输出格式

`package.json` 的 `exports` 字段需要同时提供 `import`（ESM）、`require`（CJS）、`types`（`.d.ts`）三个入口，具体 map 结构见 [ARCHITECTURE.md 第 16 节](./ARCHITECTURE.md#16-包与导出策略)。目的是让消费方无论自己是 ESM 还是 CJS 项目都能直接使用，不需要额外转译配置。

### 3.2 Release 流程（替代 npm publish）

1. 确认 `docs/ARCHITECTURE.md` 第 17 节的兼容性规则：本次改动是 major / minor / patch。
2. 更新 `package.json` 的 `version` 字段。
3. 打 tag：`git tag v0.1.0`。
4. 推送 tag：`git push origin v0.1.0`（推送代码本身按常规流程，不在此文档约定范围内自动执行）。
5. 通知消费方项目：新版本对应 tag 是什么，是否包含破坏性变更。

不存在 `npm publish` 步骤，`prepare` 脚本在消费方 `pnpm install` 时才会真正执行构建，因此本仓库的 release 只是"打一个可安装的 tag"，不产出任何需要人工上传的制品。
