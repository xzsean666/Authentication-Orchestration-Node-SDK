# Auth SDK 规格说明书

> 本文档是 [ARCHITECTURE.md](./ARCHITECTURE.md) 的下一层落地文档：只描述"接口长什么样、契约是什么"，不描述实现。实现见 Step 4，仅在用户明确批准后进行。

---

## 1. 核心类型

### 1.1 `AuthUser`

所有 Provider 的输出必须收敛为这个类型，SDK 内部（Core、`auth/*`）不认识任何其它用户形状。

```ts
interface AuthUser {
  provider: string; // Provider name，如 "local" | "github" | "supabase"
  providerUserId: string; // Provider 侧的原始用户 ID，同一 provider 下唯一
  email?: string;
  phone?: string;
  username?: string;
  avatar?: string;
  metadata?: Record<string, unknown>; // Provider 特有、无法归一化的原始信息
}
```

### 1.2 `AuthError`

```ts
class AuthError extends Error {
  code: AuthErrorCode;
  provider?: string;
  cause?: unknown; // 原始第三方错误，仅用于日志排查，不对业务层暴露结构
}
```

### 1.3 `AuthClientConfig`

```ts
interface AuthClientConfig {
  secret: string; // JwtAdapter 的签名密钥
  providers: AuthProvider[];
  userStore: UserStore; // 必填，见第 1.4 节
  session?: { expiresIn?: string }; // 可选，默认 "7d"
}
```

### 1.4 `UserStore` / `IdentityRecord`

Core 只定义这两个类型（`src/core/UserStore.ts`），不实现——具体实现是 Plugin 层的 `createUserStore`（`src/plugins/identity`）。这是 `AuthClient` 把"任意 Provider 的 `AuthUser`"换算成"跨 Provider 稳定的内部身份"的契约。

```ts
interface FindOrCreateInput {
  provider: string;
  providerUserId: string;
  email?: string;
  phone?: string;
  username?: string;
  avatar?: string;
  metadata?: Record<string, unknown>;
}

interface IdentityRecord {
  id: string; // 内部生成（crypto.randomUUID()），跨 Provider 稳定
  provider: string;
  providerUserId: string;
  email?: string;
  phone?: string;
  username?: string;
  avatar?: string;
  metadata: Record<string, unknown>; // 非 optional：找不到时默认 {}
}

interface UserStore {
  findOrCreate(input: FindOrCreateInput): Promise<IdentityRecord>;
  getById(id: string): Promise<IdentityRecord | null>;
  updateMetadata(id: string, patch: Record<string, unknown>): Promise<IdentityRecord | null>;
}
```

契约：

- `findOrCreate` 按 `provider + providerUserId` 查找：找到就返回已有记录（`email`/`phone`/`username`/`avatar` 会用本次传入的值刷新，**`metadata` 绝不在这里被覆盖**）；找不到就创建一条新记录，`metadata` 用传入值（默认 `{}`）。
- `updateMetadata` 是**浅合并**（`{ ...existing.metadata, ...patch }`），不是整体覆盖——`patch` 里没提到的字段保持不变。传整个新对象进去如果想清空某个字段，需要显式把该字段设为 `undefined`。
- `getById`/`updateMetadata` 找不到对应 `id` 时返回 `null`，不抛错——是否转换成 `AuthError("USER_NOT_FOUND")` 由调用方（`AuthClient`）决定，`UserStore` 实现本身不依赖 `AuthError`。

### 1.5 `JwtAdapter`

```ts
interface JwtAdapter {
  sign(payload: Record<string, unknown>, expiresIn: string): Promise<string>;
  verify(token: string): Promise<Record<string, unknown>>;
}
```

`AuthClient` 用它给 `{ sub: identityRecord.id }` 签名/校验 session token。`verify` 内部把 `jose` 的错误转换成 `AuthError`：过期 → `TOKEN_EXPIRED`，其它任何校验失败（签名不对、格式不对、缺 `sub`）→ `TOKEN_INVALID`。

---

## 2. Provider 接口

### 2.1 基础接口 `AuthProvider`

所有 Provider 必须实现：

```ts
interface AuthProvider {
  readonly name: string;
  login(input: unknown): Promise<AuthUser>;
  register(input: unknown): Promise<AuthUser>;
  verify(input: unknown): Promise<AuthUser>;
}
```

契约：

- `login` / `register` / `verify` 只允许做 `Credential → 校验 → AuthUser` 这一件事。
- **禁止**在 Provider 内部：创建/查询业务数据库、创建 Session、签发 JWT、写 Redis、写任何 ORM。这些是业务层或 Plugin 的职责，不是 Provider 的职责。
- Provider 之间不允许互相 `import`，也不允许通过 Context 访问其它 Provider 的实例。
- 第三方 SDK 抛出的原生异常必须在 Provider 内部 catch 并转换为 `AuthError`，不允许原样冒泡给调用方。

**"不碰数据库"在 Local Provider 上具体怎么落地**：Local 密码登录必然需要"查/存密码哈希"，但 Provider 不能自己连 DB。解法是 `LocalProvider` 的配置要求业务层注入两个回调（`findCredential` / `createCredential`），Provider 内部只做哈希与校验，实际存储完全由业务层实现（见 v0.1 实现 `src/providers/local/LocalProvider.ts`）。

**"Provider 通过 Adapter 而不是直接依赖第三方库"的例外**：这条原则针对的是通用基础设施（HTTP、加密等），不是 Provider 自身的厂商 SDK。`SupabaseProvider` 直接依赖官方 `@supabase/supabase-js`（作为 optional peerDependency）——重新实现一遍 GoTrue REST 协议没有必要，用官方 SDK 更贴近 Supabase 自己的维护节奏。

### 2.2 `PasswordProvider`

用于 Local / Username-Password / Email-Password：

```ts
interface PasswordCredential {
  identifier: string; // email 或 username
  password: string;
}

interface PasswordProvider extends AuthProvider {
  login(input: PasswordCredential): Promise<AuthUser>;
  register(input: PasswordCredential): Promise<AuthUser>;
}
```

### 2.3 `OAuthProvider`

用于 GitHub / Google / Apple / Discord 等：

```ts
interface OAuthCallbackInput {
  code: string;
  state?: string;
}

interface OAuthProvider extends AuthProvider {
  getAuthorizationUrl(state?: string): string;
  login(input: OAuthCallbackInput): Promise<AuthUser>;
}
```

契约：`register` 对 OAuth Provider 通常等价于 `login`（OAuth 场景下"首次登录即注册"），Provider 内部可以直接把 `register` 实现为调用 `login`。

### 2.4 `TokenProvider`

用于 Firebase / Supabase / Clerk / Better Auth / Auth0 等托管认证服务：

```ts
interface TokenCredential {
  token: string;
}

interface TokenProvider extends AuthProvider {
  verify(input: TokenCredential): Promise<AuthUser>;
}
```

契约：流程固定为 `Token → 向服务方或用公钥校验 → AuthUser`，Token 的获取（登录页、SDK 弹窗等）不属于本 SDK 职责，本 SDK 只负责校验已获得的 Token。

---

## 3. 错误码

统一定义在 `src/core/Errors.ts`，所有 Provider 必须复用这套错误码，不允许自定义新的顶层错误码（Provider 特有的细节放进 `AuthError.cause`）。

| 错误码 | 触发场景 |
|---|---|
| `INVALID_PASSWORD` | Local/Password Provider 校验密码失败 |
| `PROVIDER_NOT_FOUND` | `AuthClient` 调用了一个 `ProviderManager` 中未注册的 provider name |
| `TOKEN_EXPIRED` | TokenProvider 校验时发现 token 已过期 |
| `TOKEN_INVALID` | TokenProvider 校验时发现 token 格式错误或签名不合法 |
| `PROVIDER_ERROR` | 第三方 Provider（如 Supabase/GitHub）返回了非预期错误，原始错误存入 `cause` |
| `NETWORK_ERROR` | Adapter 层的 HTTP 请求失败（超时、DNS、连接重置等） |
| `USER_NOT_FOUND` | 凭证校验通过但找不到对应用户（如 Local Provider 查无此邮箱） |

---

## 4. 模块规格表

| 模块 | Purpose | Input | Output | Dependencies |
|---|---|---|---|---|
| `AuthClient` | SDK 唯一入口：调度 Provider + 统一身份/session 编排 | `AuthClientConfig` | `login/register/verify` → `Promise<{ user: IdentityRecord; session: string }>`；`verifySession/getUser/updateMetadata` | `ProviderManager`、`Context`、`UserStore` |
| `ProviderManager` | Provider 生命周期管理 | 构造时传入 `AuthProvider[]` | `get(name): AuthProvider`、`has(name): boolean` | 无（纯内存 Map） |
| `Context` | 跨模块共享基础能力 | `AuthClientConfig` | `{ config, logger, jwt }` | Adapter 层 |
| `Config` | 校验并规范化用户传入的配置 | 原始配置对象 | `AuthClientConfig`（校验后） | `Errors`、`Types` |
| `Errors` | 统一错误类型与错误码 | - | `AuthError`、`AuthErrorCode` | 无 |
| Provider（各实现） | 把某个具体认证方式转换为 `AuthUser` | 该 Provider 自身的 Credential 类型 | `Promise<AuthUser>` | `providers/base` 接口 + `adapters/*` |
| Adapter（各实现） | 封装单一第三方基础能力 | 因 Adapter 而异（如 `JwtAdapter.sign(payload)`） | 因 Adapter 而异 | 对应第三方库（如 `jose`、`bcryptjs`） |
| `StorageConnection`（各实现） | 连接一个数据库，按 namespace 开 KV "表" | `url` | `namespace(name): KeyValueStore` | `better-sqlite3`/`pg`/`mongodb`（按需） |
| `createUserStore` | 用 `StorageConnection` 实现 `UserStore` | `StorageConnection` | `UserStore` | `plugins/storage` |

---

## 5. 命名规范

对应 [AGENTS.md](../AGENTS.md) 的"命名即文档"原则，在本项目中落地为：

- 禁止缩写：不允许 `cfg`、`tmp`、`svc`、`mgr`、`ctx`（除了 `Context` 实例变量本身习惯性命名为 `ctx`，这是唯一例外）。
- 接口命名以能力命名，不以厂商命名：`TokenProvider` 而不是 `SupabaseLikeProvider`。
- 文件名与其导出的主类型同名：`AuthClient.ts` 导出 `AuthClient`。
- Provider 目录名使用小写厂商名（`github`、`supabase`），目录内主类名使用帕斯卡命名 + `Provider` 后缀（`GithubProvider`、`SupabaseProvider`）。
- 错误码使用全大写 SCREAMING_SNAKE_CASE，见第 3 节。

---

## 6. `KeyValueStore` / `StorageConnection`

```ts
interface KeyValueStore<T = unknown> {
  get(key: string): Promise<T | null>;
  set(key: string, value: T): Promise<void>;
}

interface StorageConnection {
  namespace<T = unknown>(name: string): KeyValueStore<T>;
  close(): Promise<void>;
}

type StorageConfig =
  | { type: "sqlite"; url: string }
  | { type: "postgresql"; url: string }
  | { type: "mongodb"; url: string };

function connectStorage(config: StorageConfig): Promise<StorageConnection>;
```

契约：

- 同一个 `StorageConnection` 上多次调用 `namespace(name)`（相同的 `name`）必须复用同一张底层表/collection，不同 `name` 之间数据互不影响。
- `namespace(name)` 里的 `name` 会被拼进 SQL 建表语句（SQL 标识符无法参数化绑定），实现必须对 `name` 做白名单校验（`/^[a-zA-Z0-9_]+$/`），不合法直接抛错。
- 对应驱动包（`better-sqlite3`/`pg`/`mongodb`）未安装时，`connectStorage` 必须抛出包含 `pnpm add <driver>` 提示的清晰错误，不能让原始的 `Cannot find module` 直接冒泡。
- `close()` 释放底层连接/连接池（sqlite 的 `db.close()`、pg 的 `pool.end()`、mongo 的 `client.close()`）。
