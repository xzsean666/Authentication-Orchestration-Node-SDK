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
  secret: string; // JwtAdapter 的签名密钥，至少 32 字符（HS256 建议 >= 256 bit），过短直接在构造期抛错
  providers: AuthProvider[];
  userStore: UserStore; // 必填，见第 1.4 节
  session?: { expiresIn?: string }; // 可选，默认 "7d"
  rateLimiter?: RateLimiter; // 可选，见第 1.6 节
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
  tokenVersion: number; // 非 optional：新建时为 0，revokeSessions 每次 +1
}

interface UserStore {
  findOrCreate(input: FindOrCreateInput): Promise<IdentityRecord>;
  getById(id: string): Promise<IdentityRecord | null>;
  updateMetadata(id: string, patch: Record<string, unknown>): Promise<IdentityRecord | null>;
  revokeSessions(id: string): Promise<IdentityRecord | null>;
}
```

契约：

- `findOrCreate` 按 `provider + providerUserId` 查找：找到就返回已有记录（`email`/`phone`/`username`/`avatar` 会用本次传入的值刷新，**`metadata`/`tokenVersion` 绝不在这里被覆盖**）；找不到就创建一条新记录，`metadata` 用传入值（默认 `{}`），`tokenVersion` 固定为 `0`。
- **`findOrCreate` 的"查找 → 不存在则创建"必须是原子操作**，不能是"先 `get` 判断、再 `set`"两步——并发的两次首次登录会因为这个时间窗口产生两条互相不知道对方存在的孤儿记录。具体做法见 `src/plugins/identity/createUserStore.ts`：用 `KeyValueStore.setIfNotExists` 原子抢占身份指针，抢占失败则退回"已存在"分支返回赢家的记录。**抢占指针和写入身份记录本身仍是两次独立的存储调用**，输了抢占的一方查记录时赢家可能还没写完（尤其是有真实网络延迟的后端），因此这一步要带几次短暂重试再判定为"指针悬空"，不能查一次没找到就直接断定并自行覆盖指针。
- `updateMetadata` 是**浅合并**（`{ ...existing.metadata, ...patch }`），不是整体覆盖——`patch` 里没提到的字段保持不变。传整个新对象进去如果想清空某个字段，需要显式把该字段设为 `undefined`。
- `revokeSessions` 把 `tokenVersion` 加 1，使这个 `id` 之前签发的所有 session 立即失效（见 1.5/1.6 节、6.3 节）。允许读-改-写（非原子）：这是低频的管理操作，并发调用最坏情况只是多加了几次版本号，不影响正确性。
- `getById`/`updateMetadata`/`revokeSessions` 找不到对应 `id` 时返回 `null`，不抛错——是否转换成 `AuthError("USER_NOT_FOUND")` 由调用方（`AuthClient`）决定，`UserStore` 实现本身不依赖 `AuthError`。

### 1.5 `JwtAdapter`

```ts
interface JwtAdapter {
  sign(payload: Record<string, unknown>, expiresIn: string): Promise<string>;
  verify(token: string): Promise<Record<string, unknown>>;
}
```

`AuthClient` 用它给 `{ sub: identityRecord.id, ver: identityRecord.tokenVersion }` 签名/校验 session token。`verify` 内部把 `jose` 的错误转换成 `AuthError`：过期 → `TOKEN_EXPIRED`，其它任何校验失败（签名不对、格式不对、缺 `sub`）→ `TOKEN_INVALID`。`ver` 字段本身不由 `JwtAdapter` 解释——`AuthClient.verifySession` 拿到 payload 后自己比对 `ver` 与当前 `IdentityRecord.tokenVersion`，不一致则抛 `SESSION_REVOKED`（见 6.3 节）。

### 1.6 `RateLimiter`（可选钩子）

```ts
interface RateLimiter {
  /** 返回 false 表示这次调用应被拒绝（超出频率限制）。key 由实现自行从 providerName/input 中提取。 */
  consume(providerName: string, input: unknown): Promise<boolean>;
}
```

SDK 不内置任何具体限流实现（内存计数器/Redis/滑动窗口等），只定义这个接口，与 `UserStore` 是同一个模式——由业务层实现并通过 `AuthClientConfig.rateLimiter` 注入。只挂在 `AuthClient.login()` 上（暴力破解的主要入口），`register`/`verify` 不挂。`consume` 返回 `false` 时，`login()` 直接抛 `AuthError("RATE_LIMITED", ...)`，不会调用到具体 Provider。

契约：

- `input` 是调用方传给 `login()` 的原始凭证，对 `PasswordProvider` 来说包含明文密码——实现里不能把 `input` 原样打日志/上报到监控系统。
- `consume` 抛出的任何异常都会被 `AuthClient` 当作"限流失败"处理，**fail-closed**（转换成 `AuthError("RATE_LIMITED")` 并拒绝这次调用，不是放行）——限流器本身故障（比如 Redis 连不上）往往正是最需要拦截异常流量的时候，实现不需要自己吞掉异常来保可用性。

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

**`createCredential` 必须是"仅当不存在时创建"，不能是无条件覆盖写**：签名是 `createCredential(identifier, passwordHash): Promise<AuthUser | null>`，返回 `null` 表示 `identifier` 已存在、未创建。`LocalProvider.register` 据此判断，`null` 时抛 `AuthError("IDENTIFIER_TAKEN")`。这个检查必须在存储层原子完成（例如 `INSERT ... ON CONFLICT DO NOTHING`／唯一键冲突），不能是"先 `findCredential` 查一遍、没有就 `createCredential`"这种应用层先查后写——否则并发或者干脆没查就直接写，都会让重复注册静默覆盖已有账户的密码哈希，等价于无认证的账户接管。参考实现见 `src/plugins/storage/createLocalCredentialStore.ts`（基于 `KeyValueStore.setIfNotExists`，见第 6 节）。

**Local 登录失败必须返回统一的 `INVALID_CREDENTIALS`，不区分"账号不存在"与"密码错误"**：`LocalProvider.login` 在 `findCredential` 返回 `null` 时，仍然要用一个常量哈希去做一次 `bcrypt.compare`（构造期预计算一次即可），耗时与真实账号的校验路径基本一致，然后统一抛 `AuthError("INVALID_CREDENTIALS")`。这是为了同时堵住两种用户枚举手段：响应内容差异和响应耗时差异（CWE-203/CWE-208）。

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
| `INVALID_CREDENTIALS` | Local/Password Provider 登录校验失败——不管是账号不存在还是密码错误，统一返回这个码，防止用户枚举 |
| `IDENTIFIER_TAKEN` | Local/Password Provider 注册时 identifier 已被占用 |
| `SESSION_REVOKED` | `AuthClient.verifySession` 时 JWT 本身有效，但 `tokenVersion` 与当前 `IdentityRecord` 不一致（已被 `revokeSessions` 撤销） |
| `RATE_LIMITED` | 注入的 `RateLimiter.consume` 返回 `false`，`login()` 被拒绝 |
| `PROVIDER_NOT_FOUND` | `AuthClient` 调用了一个 `ProviderManager` 中未注册的 provider name |
| `TOKEN_EXPIRED` | TokenProvider 校验时发现 token 已过期 |
| `TOKEN_INVALID` | TokenProvider 校验时发现 token 格式错误或签名不合法 |
| `PROVIDER_ERROR` | 第三方 Provider（如 Supabase/GitHub）返回了非预期错误，原始错误存入 `cause` |
| `NETWORK_ERROR` | Adapter 层的 HTTP 请求失败（超时、DNS、连接重置等） |
| `USER_NOT_FOUND` | `AuthClient` 层按 `id` 找不到 `IdentityRecord`（`verifySession`/`getUser`/`updateMetadata`/`revokeSessions`） |

---

## 4. 模块规格表

| 模块 | Purpose | Input | Output | Dependencies |
|---|---|---|---|---|
| `AuthClient` | SDK 唯一入口：调度 Provider + 统一身份/session 编排 | `AuthClientConfig` | `login/register/verify` → `Promise<{ user: IdentityRecord; session: string }>`；`verifySession/getUser/updateMetadata/revokeSessions` | `ProviderManager`、`Context`、`UserStore` |
| `ProviderManager` | Provider 生命周期管理 | 构造时传入 `AuthProvider[]` | `get(name): AuthProvider`、`has(name): boolean` | 无（纯内存 Map） |
| `Context` | 跨模块共享基础能力 | `AuthClientConfig` | `{ config, logger, jwt, rateLimiter? }` | Adapter 层 |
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
  /** 仅当 key 不存在时写入；返回是否写入成功（false = key 已存在，未覆盖）。必须是存储层原子操作。 */
  setIfNotExists(key: string, value: T): Promise<boolean>;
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

- `setIfNotExists` 不能用"先 `get` 判断、`get` 为空再 `set`"这种应用层两步实现——这样做在并发场景下有 TOCTOU 竞态窗口。必须落到存储层的原子原语：sqlite/postgres 用 `INSERT ... ON CONFLICT DO NOTHING`（分别用 `changes`/`rowCount` 判断是否真正插入了行），mongodb 用 `insertOne` 撞唯一 `_id` 抛出重复键错误（`error.code === 11000`）后转换为 `false`。这是 `createLocalCredentialStore`（防重复注册）和 `createUserStore.findOrCreate`（防并发孤儿记录）两处修复的共同基础。

- 同一个 `StorageConnection` 上多次调用 `namespace(name)`（相同的 `name`）必须复用同一张底层表/collection，不同 `name` 之间数据互不影响。
- `namespace(name)` 里的 `name` 会被拼进 SQL 建表语句（SQL 标识符无法参数化绑定），实现必须对 `name` 做白名单校验（`/^[a-zA-Z0-9_]+$/`），不合法直接抛错。
- 对应驱动包（`better-sqlite3`/`pg`/`mongodb`）未安装时，`connectStorage` 必须抛出包含 `pnpm add <driver>` 提示的清晰错误，不能让原始的 `Cannot find module` 直接冒泡。
- `close()` 释放底层连接/连接池（sqlite 的 `db.close()`、pg 的 `pool.end()`、mongo 的 `client.close()`）。
