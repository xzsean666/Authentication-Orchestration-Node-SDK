# 业务流程图

> 基于当前 `src/` 实现（v0.1 MVP）梳理的实际业务流程，配合审计发现的问题一并标注。
> 架构层面的静态设计见 [ARCHITECTURE.md](./ARCHITECTURE.md)，本文档聚焦"一次请求实际怎么流转"。
>
> **2026-07-16 更新**：本文档第 6 节列出的全部问题已修复（详见 [nextsession.md](./nextsession.md) 的对应记录）。原始审计时的攻击时序图仍保留在第 3 节，标注为"修复前"，用于说明问题曾经的样子；流程图正文已更新为修复后的实际行为。

---

## 1. 整体组件关系

```mermaid
flowchart TB
    App[Application 业务代码]
    Client[AuthClient]
    PM[ProviderManager]
    Local[LocalProvider]
    Supabase[SupabaseProvider]
    UserStore[UserStore\nplugins/identity]
    Storage[StorageConnection\nsqlite / postgresql / mongodb]
    JWT[JwtAdapter\njose]
    Bcrypt[BcryptAdapter\nbcryptjs]

    App -->|login/register/verify| Client
    Client --> PM
    PM -->|按 name 取实例| Local
    PM -->|按 name 取实例| Supabase
    Local --> Bcrypt
    Client -->|findOrCreate/getById/updateMetadata| UserStore
    UserStore --> Storage
    Client -->|sign/verify| JWT
    Client -->|返回| App
```

---

## 2. 登录（login）时序

```mermaid
sequenceDiagram
    participant App as Application
    participant AC as AuthClient
    participant RL as RateLimiter(可选)
    participant PM as ProviderManager
    participant P as Provider(Local/Supabase)
    participant US as UserStore
    participant JWT as JwtAdapter

    App->>AC: login(providerName, credential)
    opt 配置了 rateLimiter
        AC->>RL: consume(providerName, credential)
        alt 超出频率限制
            RL-->>AC: false
            AC-->>App: throw AuthError(RATE_LIMITED)
        end
    end
    AC->>PM: get(providerName)
    alt provider 未注册
        PM-->>AC: throw PROVIDER_NOT_FOUND
        AC-->>App: AuthError(PROVIDER_NOT_FOUND)
    else provider 存在
        PM-->>AC: provider 实例
        AC->>P: login(credential)
        Note over P: Local: findCredential → bcrypt.compare（不存在时对常量哈希比较，耗时一致）<br/>Supabase: signInWithPassword
        alt 校验失败
            P-->>AC: throw AuthError(INVALID_CREDENTIALS / PROVIDER_ERROR)
            AC-->>App: 原样抛出 AuthError
        else 校验成功
            P-->>AC: AuthUser
            AC->>US: findOrCreate({provider, providerUserId, ...})
            US-->>AC: IdentityRecord（跨 Provider 稳定的 id + metadata + tokenVersion）
            AC->>JWT: sign({ sub: id, ver: tokenVersion }, expiresIn)
            JWT-->>AC: session token
            AC-->>App: { user: IdentityRecord, session }
        end
    end
```

**✅ 已修复（原 High 级用户枚举问题）**：`LocalProvider.login` 现在不管账号是否存在都会执行一次 `bcrypt.compare`（账号不存在时对一个构造期预生成的常量哈希比较），且统一抛 `AuthError("INVALID_CREDENTIALS")`——响应内容和响应耗时都不再泄露"这个邮箱是否已注册"（原 CWE-203/CWE-208 风险已消除）。

---

## 3. 注册（register）时序 —— 曾经的 Critical 账户接管问题（已修复）

### 3.1 修复前的攻击时序（历史记录，代码已不是这样）

```mermaid
sequenceDiagram
    participant Attacker as 攻击者
    participant AC as AuthClient
    participant P as LocalProvider
    participant Cred as createLocalCredentialStore
    participant KV as KeyValueStore(sqlite/pg/mongo)
    participant US as UserStore

    Attacker->>AC: register("local", { identifier: "victim@a.com", password: "任意新密码" })
    AC->>P: register(credential)
    P->>P: bcrypt.hash(新密码)
    Note right of P: ❌ 没有先调用 findCredential 检查<br/>identifier 是否已被注册
    P->>Cred: createCredential("victim@a.com", newHash)
    Cred->>KV: set("victim@a.com", { passwordHash: newHash, user })
    Note right of KV: INSERT ... ON CONFLICT DO UPDATE<br/>Mongo upsert:true<br/>=> 直接覆盖受害者原有密码哈希，无任何拦截
    KV-->>Cred: ok
    Cred-->>P: AuthUser
    P-->>AC: AuthUser
    AC->>US: findOrCreate({provider:"local", providerUserId:"victim@a.com"})
    Note right of US: 命中同一 provider+providerUserId<br/>=> 复用受害者原有的 IdentityRecord.id
    US-->>AC: 受害者的 IdentityRecord（未变）
    AC-->>Attacker: { user, session }
    Note over Attacker: 攻击者随后可用新密码以受害者身份登录 —— 账户被接管
```

- 触发路径（修复前）：`LocalProvider.register` 不检查已存在凭证 + `createLocalCredentialStore.createCredential` 无条件 `kv.set`（覆盖写而非"仅当不存在时写入"）；三个存储后端的 `set()` 全是 upsert 语义，进一步保证了"覆盖必定成功"；`AuthErrorCode` 里也没有任何"已存在"错误码，说明这是设计阶段就没处理过的契约缺口，不是随手的实现疏漏。

### 3.2 修复后的时序（当前代码的实际行为）

```mermaid
sequenceDiagram
    participant Attacker as 攻击者(或正常重复提交)
    participant AC as AuthClient
    participant P as LocalProvider
    participant Cred as createLocalCredentialStore
    participant KV as KeyValueStore(sqlite/pg/mongo)

    Attacker->>AC: register("local", { identifier: "victim@a.com", password: "任意密码" })
    AC->>P: register(credential)
    P->>P: bcrypt.hash(密码)
    P->>Cred: createCredential("victim@a.com", hash)
    Cred->>KV: setIfNotExists("victim@a.com", { passwordHash: hash, user })
    Note right of KV: sqlite/pg: INSERT ... ON CONFLICT DO NOTHING（按受影响行数判断）<br/>mongo: insertOne 撞唯一 _id，捕获 code 11000<br/>=> 已存在时原子拒绝写入，不会覆盖
    KV-->>Cred: false（已存在，未写入）
    Cred-->>P: null
    P-->>AC: throw AuthError("IDENTIFIER_TAKEN")
    AC-->>Attacker: AuthError(IDENTIFIER_TAKEN)
    Note over Attacker: 受害者原密码哈希完全未被触碰，仍可用旧密码正常登录
```

**✅ 修复方式**：`KeyValueStore` 新增原子原语 `setIfNotExists`（`src/plugins/storage/KeyValueStore.ts`，三个后端各自实现于 `sqliteConnection.ts`/`postgresConnection.ts`/`mongoConnection.ts`），`createLocalCredentialStore.createCredential` 改用它、已存在时返回 `null`（`src/plugins/storage/createLocalCredentialStore.ts`），`LocalProvider.register` 收到 `null` 时抛新增错误码 `IDENTIFIER_TAKEN`（`src/providers/local/LocalProvider.ts`）。测试见 `LocalProvider.test.ts`/`createLocalCredentialStore.test.ts` 中"重复注册"相关用例。

---

## 4. verifySession / getUser / updateMetadata / revokeSessions 时序

```mermaid
sequenceDiagram
    participant App as Application
    participant AC as AuthClient
    participant JWT as JwtAdapter
    participant US as UserStore

    App->>AC: verifySession(token)
    AC->>JWT: verify(token)
    alt 签名不合法/格式错误
        JWT-->>AC: throw AuthError(TOKEN_INVALID)
    else 已过期
        JWT-->>AC: throw AuthError(TOKEN_EXPIRED)
    else 校验通过
        JWT-->>AC: payload { sub: id, ver: tokenVersion }
        AC->>US: getById(id)
        alt 找不到（账号被删）
            US-->>AC: null
            AC-->>App: throw AuthError(USER_NOT_FOUND)
        else 找到，但 ver !== identity.tokenVersion
            US-->>AC: IdentityRecord（tokenVersion 已变）
            AC-->>App: throw AuthError(SESSION_REVOKED)
        else 找到且 ver 匹配
            US-->>AC: IdentityRecord
            AC-->>App: IdentityRecord（含最新 metadata）
        end
    end

    App->>AC: updateMetadata(id, patch)
    AC->>US: updateMetadata(id, patch)
    Note right of US: 浅合并 { ...existing.metadata, ...patch }
    US-->>AC: 更新后的 IdentityRecord 或 null
    AC-->>App: 返回 或 throw USER_NOT_FOUND

    App->>AC: revokeSessions(id)
    AC->>US: revokeSessions(id)
    Note right of US: tokenVersion + 1（读-改-写，低频管理操作，不需要原子化）
    US-->>AC: 更新后的 IdentityRecord 或 null
    AC-->>App: 返回 或 throw USER_NOT_FOUND
    Note over App: 这个 id 之前签发的所有 session 的 ver 都对不上新的 tokenVersion，<br/>下次 verifySession 全部抛 SESSION_REVOKED
```

**✅ 已修复（原"无法撤销 session"的已知风险）**：`IdentityRecord` 新增 `tokenVersion` 字段，`AuthClient.login/register/verify` 签发 JWT 时把它一起签进去，`verifySession` 额外比对；`AuthClient.revokeSessions(id)` 把 `tokenVersion` 加一，从而让改密码/强制下线这类"立即使旧 session 失效"的需求得到支持，SDK 仍然不需要维护一份"当前有效 session 列表"。

---

## 5. Provider 内部分支（Local vs Supabase）

```mermaid
flowchart LR
    subgraph LocalLogin["LocalProvider.login/verify"]
        L1[findCredential 回调] --> L2[stored ?? dummyHash 二选一]
        L2 --> L4[bcrypt.compare（账号存在与否耗时一致）]
        L4 -->|!stored 或不匹配| L5[throw INVALID_CREDENTIALS]
        L4 -->|stored 且匹配| L6[返回 AuthUser]
    end

    subgraph LocalRegister["LocalProvider.register"]
        R1[bcrypt.hash 新密码] --> R2[createCredential\n= setIfNotExists]
        R2 -->|已存在| R3[throw IDENTIFIER_TAKEN]
        R2 -->|不存在| R4[返回 AuthUser]
    end

    subgraph Sup["SupabaseProvider（TokenProvider）"]
        S1[client.auth.signInWithPassword\n/getUser/signUp] --> S2{error 或无 user?}
        S2 -->|是| S3[throw PROVIDER_ERROR / TOKEN_INVALID]
        S2 -->|否| S4[toAuthUser 转换字段]
        S4 --> S5[返回 AuthUser]
    end
```

---

## 6. 问题清单汇总（全部已修复）

| 级别 | 问题 | 位置 | 状态 |
|---|---|---|---|
| Critical | 重复 `register` 会静默覆盖已存在账户的密码，导致账户接管 | `LocalProvider.ts`、`createLocalCredentialStore.ts`、`{sqlite,postgres,mongo}Connection.ts` | ✅ 已修复：`KeyValueStore.setIfNotExists` 原子写 + `IDENTIFIER_TAKEN` 错误码，见第 3.2 节 |
| High | Local 登录失败时 `USER_NOT_FOUND` / `INVALID_PASSWORD` 区分明显，且前者跳过 `bcrypt.compare`，存在用户枚举与计时侧信道 | `LocalProvider.ts` | ✅ 已修复：统一 `INVALID_CREDENTIALS` + 常量哈希兜底比较，见第 2 节 |
| Medium | `AuthClientConfig.secret` 只做非空校验，未限制最小长度/熵，HS256 弱密钥可被暴力破解 | `Config.ts` | ✅ 已修复：最小长度 32 字符校验 |
| Medium | `invokeProvider` 把原始 `error`（可能含第三方响应体/敏感 cause）整体传给 logger，无脱敏 | `invokeProvider.ts` | ✅ 已修复：只记录 `errorName`/`errorMessage` |
| Medium | `createUserStore.findOrCreate` 是"查 → 判断 → 写"三步非原子操作，并发首次登录同一身份时可能产生孤儿 `IdentityRecord` | `createUserStore.ts` | ✅ 已修复：复用第 3.2 节同一个 `setIfNotExists` 原子原语抢占身份指针 |
| Low | SDK 内没有任何登录频率限制/暴力破解防护钩子 | 全局设计 | ✅ 已修复：新增可选 `RateLimiter` 钩子（`AuthClient.login` 专用），见第 2 节 |
| Low（原非新发现） | Session 无撤销/黑名单机制，改密码/强制下线做不到 | `AuthClient.ts`/`UserStore.ts` | ✅ 已修复：`tokenVersion` + `revokeSessions`，见第 4 节 |

### 6.1 复审新发现（对本轮修复本身的问题，同样已修复）

修完上面 7 条之后又做了一轮复审，专门检查这轮新写的代码，发现 4 个问题：

| 级别 | 问题 | 位置 | 状态 |
|---|---|---|---|
| Medium | `createUserStore.findOrCreate` 的原子抢占修复仍有更窄的残留竞态：抢占 `identities` 指针和写 `users` 记录是两次独立调用，输了抢占的一方如果在赢家写完 `users` 记录之前就去查，会把"还没写完"误判成"悬空指针"并自行覆盖，产生孤儿记录 | `createUserStore.ts` | ✅ 已修复：`findWinner` 帮助函数，查不到时重试 3 次（间隔 15ms）再判定为真悬空 |
| Low-Medium | `tokenVersion` 没有对字段缺失做防御性兜底，历史（这次改动之前写入、没有该字段的）记录会让 `verifySession` 误判 `SESSION_REVOKED`、`revokeSessions` 算出 `NaN` | `createUserStore.ts`、`AuthClient.ts` | ✅ 已修复：读取处全部 `?? 0` 兜底 |
| Low | `RateLimiter.consume()` 抛异常时不会转换成 `AuthError`，与"第三方异常必须转换"这条规则不一致 | `AuthClient.ts` | ✅ 已修复：`login()` 包一层 try/catch，fail-closed 转换成 `AuthError("RATE_LIMITED")` |
| 提示性 | `RateLimiter.consume` 会收到明文密码（`input`），文档没提醒不要打日志 | `RateLimiter.ts` | ✅ 已修复：接口注释 + SPEC.md 1.6 节补充警告 |

---

## 7. 做得比较好的地方（一并记录，避免只列问题）

- 三个存储后端的 `namespace(name)` 统一走 `assertValidNamespace`（`/^[a-zA-Z0-9_]+$/` 白名单）+ 参数化查询，表名拼接前有防护，SQL/NoSQL 注入面控制得不错。
- `AuthError` 统一错误模型 + `invokeProvider` 统一 try/catch 包装，第三方异常不会直接冒泡给业务层，符合 SPEC 里定义的契约。
- 密码用 `bcryptjs` 且 `saltRounds` 可配置；JWT 用 `jose`、`HS256` + 显式 `exp`，会话签名与过期校验路径正确。
- 子路径导出（`exports` + optional peerDependencies）设计得当，未使用的 Provider/驱动不会被打包进消费方产物。
- 核心分层（Core / Provider / Plugin / Adapter）职责边界清晰，测试覆盖了大部分"happy path"，架构文档与代码实现高度一致。
- `setIfNotExists` 统一落到存储层的原子原语（`ON CONFLICT DO NOTHING` / 唯一键冲突），而不是应用层"先查后写"——不过"抢占指针"和"写记录"仍是两次独立调用之间的窗口，复审时发现了这一点残留竞态并加了重试兜底（见 6.1 节），说明"原子写"本身不等于"整条链路没有竞态"，值得记录下来提醒自己。
- `RateLimiter`/`UserStore` 都是"Core 定义接口、业务层实现"的同一个模式，SDK 没有为了"看起来功能更全"而内置一个自己都不确定生产可用性的限流/撤销存储实现。
