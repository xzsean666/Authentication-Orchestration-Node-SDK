# 外部对接项目文档登记表

> 这份文档只做一件事：给 AI/开发者一个"接入某个 Provider/Plugin 之前，去哪查最新官方文档"的索引。链接只指向官方文档首页/根路径，具体 API 细节以官方文档当时的最新版本为准，不在本文件里复述、也不猜测深层路径（深层路径容易随官方改版失效）。
>
> 状态说明：**MVP** = v0.1 范围内已使用；**Roadmap** = 后续版本计划接入，尚未开始。

---

## Provider（认证方式）

| 对接项目 | 官方文档 | 状态 |
|---|---|---|
| Local Password | 无外部依赖，仅依赖 `adapters/bcrypt` | MVP |
| Supabase Auth | https://supabase.com/docs/guides/auth | MVP |
| GitHub OAuth | https://docs.github.com/en/apps/oauth-apps | Roadmap（v0.2） |
| Google OAuth | https://developers.google.com/identity/protocols/oauth2 | Roadmap（v0.2） |
| Apple Sign In | https://developer.apple.com/sign-in-with-apple/ | Roadmap（v0.2） |
| Firebase Auth | https://firebase.google.com/docs/auth | Roadmap（v0.3） |
| Clerk | https://clerk.com/docs | Roadmap（v0.3） |
| Auth0 | https://auth0.com/docs | Roadmap（v0.3） |
| Better Auth | https://www.better-auth.com/docs | Roadmap（v0.3） |
| Discord OAuth | https://discord.com/developers/docs/topics/oauth2 | Roadmap |
| WeChat 开放平台 | https://developers.weixin.qq.com/doc/ | Roadmap |

## Plugin（存储：`plugins/storage`、`plugins/identity`）

| 对接项目 | 官方文档 | 状态 |
|---|---|---|
| better-sqlite3 | https://github.com/WiseLibs/better-sqlite3/blob/master/docs/api.md | MVP |
| pg（node-postgres） | https://node-postgres.com/ | MVP |
| MongoDB Node.js Driver | https://www.mongodb.com/docs/drivers/node/current/ | MVP |
| Prisma | https://www.prisma.io/docs | Roadmap（未排期，关系型建模的备选方案） |
| Drizzle ORM | https://orm.drizzle.team/docs/overview | Roadmap（未排期） |
| Kysely | https://kysely.dev/docs/intro | Roadmap（未排期） |
| TypeORM | https://typeorm.io/ | Roadmap（未排期） |
| Mongoose | https://mongoosejs.com/docs/ | Roadmap（未排期） |

## Adapter（基础能力封装）

| 对接项目 | 官方文档 | 状态 |
|---|---|---|
| JWT（jose） | https://github.com/panva/jose | MVP，`AuthClient` session 签发/校验用 |
| bcryptjs | https://github.com/dcodeIO/bcrypt.js | MVP，`LocalProvider` 密码哈希用（选纯 JS 实现，理由见 [BUILD.md](./BUILD.md)） |

---

## 使用约定

1. 新增/修改任何 Provider、Plugin、Adapter 前，先打开对应行的官方文档链接，确认接口是否有变化，再动手。
2. 新增一个尚未登记的对接项目时，同步在本文件加一行，不要把链接散落在 `ARCHITECTURE.md` 或代码注释里，避免维护成本重复。
3. 如果某个链接已失效，直接更新为该项目当前的官方文档主页，不要删除这一行（保留"这里应该有文档"的记录）。
