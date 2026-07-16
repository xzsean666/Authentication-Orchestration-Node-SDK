# 示例：Local 登录 + 统一身份/Session

这不是仓库自身的代码，是一个**完全独立的消费方项目**（有自己的 `package.json`/`node_modules`），用来验证：其他项目通过 `pnpm add github:xzsean666/Authentication-Orchestration-Node-SDK#v0.1.0` 安装本 SDK 之后，是否真的能正常构建、正常 import、正常跑起来。

## 运行

```bash
cd examples/basic-local-auth
pnpm install   # 会从 GitHub 拉取 auth-sdk 的 v0.1.0 tag，并触发它的 prepare 构建
pnpm start
```

预期输出：一系列 `OK: ...` 断言，最后一行 `全部通过：github:...#v0.1.0 这条安装链路可用。`

## 这个例子做了什么

用 `type: "sqlite", url: ":memory:"` 作为存储（不需要额外起数据库），走一遍：

1. `register` 一个 Local 用户
2. `login` 拿到统一 `id` + `session`
3. `verifySession` 校验 session
4. `updateMetadata`/`getUser` 按 `id` 改/查 metadata
5. 重复登录确认 `id` 不变、`metadata` 不丢
6. 错误密码 / 篡改 session 都能正确拒绝并返回预期的 `AuthError` code
