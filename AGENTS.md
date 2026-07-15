# AGENTS.md — AI 协作规范

本文件是 AI（以及人类协作者）在本仓库工作时必须遵循的规范。目标不是写出"最优雅"的代码，而是写出**任何一次会话的 AI，都能在有限上下文里可靠理解、修改、扩展**的系统。

项目背景：Auth SDK 是一个 Node.js 认证编排 SDK，架构细节见 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)。本文件只规定"怎么协作"，不重复"系统长什么样"。

---

## 1. 核心理念

优化 AI 可理解性，而不是人类审美上的优雅。一个模块该不该拆分，看的是"AI 能否脱离整个项目单独理解它"，而不是行数或文件大小。

---

## 2. 执行协议（严格顺序）

在开始任何一步之前，先声明：**当前在第几步、这一步要产出什么**。四步严格按顺序执行，不允许跳步：

1. **Step 1 — 架构设计**：输出系统架构、模块划分（含职责）、数据流、关键设计决策。产出物是 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)。❌ 不写实现代码。
2. **Step 2 — 文档**：产出 [docs/SPEC.md](./docs/SPEC.md)（系统规格）和 [docs/BUILD.md](./docs/BUILD.md)（构建与使用说明）。❌ 不写实现代码。
3. **Step 3 — 交接**：产出/更新 [docs/nextsession.md](./docs/nextsession.md)，记录当前进度、已完成部分、待办任务、下一步动作、风险与未知项。
4. **Step 4 — 实现**：只有在用户明确批准之后，才开始写代码、实现模块。

### 自我纠正规则

如果在实现过程中发现自己：过早写代码、模块划分变差、复杂度持续上升——**停下来重构，而不是硬着头皮继续往前赶**。

---

## 3. 架构原则

- **认知优先分解**：模块怎么拆，看 AI 能否孤立理解它，不看行数。
- **单一职责**：一个模块只做一件事，输入输出清晰，没有隐藏依赖。
- **局部可理解性**：AI 应该能不读完整个项目就理解一个模块。避免逻辑散落在多个文件里、避免跨文件依赖链。
- **命名即文档**：命名必须明确反映用途，禁止 `cfg`、`tmp`、`svc` 这类缩写。具体命名规则见 [docs/SPEC.md 第 5 节](./docs/SPEC.md#5-命名规范)。
- **显式行为**：不允许隐藏副作用、magic 逻辑、隐式状态变更，行为必须从代码本身可见。
- **复杂度控制**：控制流保持简单、逻辑可预测，避免深层嵌套和多用途函数。
- **组合优于继承**：继承会引入隐藏行为，AI 更难推理，优先用组合。
- **明确入口**：系统的主入口、配置入口、模块边界必须清晰（对应 `AuthClient` 作为唯一入口）。
- **显式依赖**：所有依赖必须显式 import，来源可见，禁止全局隐藏状态或隐式注入。
- **可增量构建**：系统必须支持逐步开发，每一步都可独立测试。

### 本项目的具体落地

- **新增 Provider 的固定流程**：新建 `src/providers/<name>/` → 实现对应的 `AuthProvider`/`PasswordProvider`/`OAuthProvider`/`TokenProvider` 接口 → 在 `ProviderManager` 里注册 → 完成。**不允许修改 Core 的任何既有代码**。
- **目录结构的唯一权威来源**是 [docs/ARCHITECTURE.md 第 4 节](./docs/ARCHITECTURE.md#4-目录结构)，本文件不重复维护目录树，避免两处定义漂移。
- 接口签名的唯一权威来源是 [docs/SPEC.md](./docs/SPEC.md)。

---

## 4. 对接外部项目前，先查文档登记表

任何新增或修改 Provider / Plugin / Adapter 的工作，动手前先查 [docs/INTEGRATIONS.md](./docs/INTEGRATIONS.md)，里面登记了每个外部项目（Supabase、Firebase、GitHub OAuth、Prisma 等）的官方文档链接。不要凭记忆猜测第三方 API 的当前形态。新增一个尚未登记的对接项目时，同步在该文件加一行。

---

## 5. Git 工作流约定

每个主要步骤（Step 1 / Step 2 / Step 3 / Step 4 中的每个子任务）完成后：

```bash
git add .
git commit -m "feat: <描述这一步做了什么>"
```

不 push。

> 说明：这是项目层面的约定，供任何 AI 会话参考。实际执行时，是否在某一刻创建 commit，仍然遵循当次会话的操作规范——不会在未与用户确认的情况下自动提交。

---

## 6. 反模式（必须避免）

- 大而难懂的模块 / "God" 工具文件。
- 过度抽象、为了未来可能用不到的场景设计接口。
- 深继承链。
- 隐藏配置（配置项散落在代码各处而不是集中在 `Config`）。
- 逻辑散落在多个文件里，需要来回跳转才能理解一个功能。
- Provider 之间互相 import 或互相调用。

---

## 7. Package / 分发相关约定

- 本项目发布方式是 **GitHub 直装**（`pnpm add github:xzsean666/Authentication-Orchestration-Node-SDK#<tag>`），不发布到 npm registry。完整说明见 [docs/BUILD.md](./docs/BUILD.md)。
- 对外接口（`AuthProvider`/`AuthUser`/`AuthError` 等）的兼容性规则见 [docs/ARCHITECTURE.md 第 17 节](./docs/ARCHITECTURE.md#17-兼容性与升级策略)，改动这些类型前先确认是否构成破坏性变更。
- 包结构是单包 + subpath exports（非 monorepo），新增 Provider/Plugin 时记得在 `package.json` 的 `exports` 里补充对应子路径，具体设计见 [docs/ARCHITECTURE.md 第 16 节](./docs/ARCHITECTURE.md#16-包与导出策略)。
