# Expert Review Round 110：Nightwatch 身份方案落实与消费方对接

## 1. 锚点

- 评审开始：2026-12-07 19:24:59 CST +0800。
- 评审结束：2026-12-07 19:40:43 CST +0800。
- 工作树来源：各仓 `git rev-parse --short HEAD` 与 `git status --short`；执行探针和聚焦测试前再次打印。
- 所有在审代码均位于 `dev`。ledger 的未跟踪文件不属于身份代码域，本轮结论不标 provisional。

| 仓库 | HEAD | 工作树 |
| --- | --- | --- |
| devbie（报告主仓） | `b222e6ae` | 干净 |
| newbie-modules | `7af3a8b` | 干净 |
| fewbie-modules | `1f7ae30` | 干净 |
| nightwatch-backend | `5d9990a1` | 干净 |
| nightwatch-frontend | `afbfddd3` | 干净 |
| crewbie-console-backend | `759c1d0` | 干净 |
| crewbie-console-frontend | `0f97c19` | 干净 |
| jdy-backend | `4416dc2` | 干净 |
| jdy-frontend | `1bd087c` | 干净 |
| ledger | `723d38e` | 仅有未跟踪的 `.trae/documents/designs/compass-product-design.md`、`.trae/documents/designs/tide-product-design.md` |

## 2. 范围与方法

### 2.1 范围

`scope: plan`——以既有身份 ADR 组合为方案真源，核对其当前代码及消费方对接，不扩审通用 CI、部署、Starter、CLI 或非身份业务。

方案主张与代码映射：

| 主张 | 方案依据 | 当前实现核对面 |
| --- | --- | --- |
| C1：Nightwatch 使用标准 OAuth/OIDC wire，并保留 PKCE、nonce、scope、client 归属边界 | newbie-modules ADR-076；nightwatch-backend ADR-081/086 | `nightwatch-backend/src/modules/oauth/**`、`src/modules/security/oidc/**`、`src/modules/security/token/**`、`src/modules/security/authorization/scope.guard.ts` |
| C2：Web 登录把上游 `sub` 映射到宿主账户，再签发宿主 Session | newbie-modules ADR-076；nightwatch-backend ADR-086 | `newbie-modules/packages/modules/account/auth/nightwatch/**`、`auth/login-by-nightwatch.controller.ts`、`auth/auth.service.ts` |
| C3：crewbie 复用统一 account 与 account-access，不改变宿主权限模型 | nightwatch-backend ADR-086 | crewbie 的 account 装配副本、宿主 Session 测试、fewbie callback/lock |
| C4：JDY 删除上游 token BFF，使用 JDY Session，并对账户管理面 fail-closed | jdy-backend ADR-002；jdy-frontend ADR-020 | JDY account 装配副本、前端 callback/session、authorization policy、初始 ADMIN seed |
| C5：ledger 保持直接 OIDC RP，仅切换标准 transport | ledger ADR-039/041；newbie-modules ADR-076 | `ledger/crates/ledger-oauth/**`、`ledger/src-tauri/src/oauth.rs`、`src-tauri/src/lib.rs` |

明确排除：devbie CLI 与模板实现、newbie-starter、fewbie-starter、crewbie-runtime、Nightwatch 非身份业务、JDY 业务 CRUD、ledger 非 OAuth 功能、生产发布状态。

### 2.2 方法与独立性

- 先读 ADR 决策，再读 Provider、registry、宿主与桌面的当前代码；没有把历史实施记录当作本轮执行证据。
- 高风险发现交由无共享上下文的独立代理反驳，主线程随后读码裁决。复核仍基于同一基础模型，属于**部分独立**。
- 使用真实 `OAuthService` 与真实 JDY `prisma/seed.ts` 的最小受控探针；替身只替代数据库和外围服务，不替代被测判断逻辑，不写真实数据库。
- 多个 Explore 首轮结果仅为代码片段，不作为结论；主线程重新读取关键实现并执行测试。
- 证据等级分别标为 `executed`、`static`、`inferred`。P0/P1 均有 executed 证据与独立复核。

### 2.3 本轮执行结果

以下计数均直接来自对应命令输出：

| 被测对象 | 命令要点 | 结果 |
| --- | --- | --- |
| Nightwatch OAuth/OIDC 与 Nightwatch account | 容器内 `node --import tsx --test`，传入 oauth、oidc、userinfo、nightwatch、callback、pending contract 测试路径 | `72` 通过，`0` 失败 |
| crewbie account | 同一 Node 测试入口，传入 Nightwatch service、callback、pending contract | `22` 通过，`0` 失败 |
| JDY account | 同一 Node 测试入口，传入 Nightwatch service、callback、pending contract | `22` 通过，`0` 失败 |
| fewbie account-access callback | `vitest run packages/modules/account-access/test/oauth-callback.test.tsx` | `16` 通过 |
| JDY session store | `vitest run src/fewbie/framework/api-client/session-store.test.ts` | `6` 通过 |
| newbie 装配一致性 | 三仓分别执行 `NEWBIE_MODULES_PATH=/home/worldzhy/src/newbie-modules npx newbie modules apply --check` | Nightwatch、crewbie、JDY 均输出 module copies/sources/generated wiring match |
| fewbie account-access 真源 | `npm run check:contract && npm run check:types` | 通过；account-access contract 与类型匹配 |

ledger Rust 测试本轮**未执行成功**：两次容器入口均在测试前报 `cargo: not found`，后续执行被取消。因此 ledger 结论只标 `static`，不引用 ADR 中的历史绿灯冒充本轮结果。

## 3. 结论摘要与评分

**主干实现符合既定方案，但尚未完全收口。** 标准 token/revoke wire、完整 ID Token/userinfo 校验、Web 宿主自有 Session、JDY 授权收口和 ledger 直接 RP 架构均已落地。阻断“完全符合方案”的是 Consent 二次校验缺口与 JDY seed 权限生命周期偏差。

- **crewbie：对接正确。** 上游 Nightwatch token 只用于 OIDC 交换和 userinfo；浏览器取得的是 crewbie 宿主 Session。
- **JDY：主登录链路对接正确。** 旧上游 token BFF 未见残留，账户管理授权 fail-closed；但每次部署执行 seed 会恢复初始账号的 ACTIVE/ADMIN，需要修正。
- **ledger：核心 OIDC 对接正确。** RS256/JWKS、iss/aud/exp/nonce、PKCE、标准 form/raw JSON 和 public-client revoke 均与 ADR 一致；回调 pending 消费顺序和 HTTP timeout 属于健壮性缺口。

评分仅针对本次身份方案范围，不代表整个工作区，也不宣称“绝对最优”。

| 维度 | 评分 | 理由 |
| --- | --- | --- |
| 安全 | 8/10 | 核心身份校验和宿主 Session 边界可靠；Consent 与 seed 仍有安全生命周期缺口 |
| 架构 | 9/10 | Provider、Web RP、桌面 RP 的职责划分与 ADR 一致，没有复制第二套账户框架 |
| 契约 | 8/10 | 标准 wire 与 revoke 归属正确；Consent 可绕过 client scope 白名单 |
| 测试 | 7/10 | 关键协议负向测试丰富；两个已复现缺口未被测试捕获，pending 测试存在虚假成功语义 |
| 门禁 | 7/10 | 本域装配检查与聚焦回归通过；Consent/seed 回归未形成事前拦截，ledger 本轮无新增执行证据 |
| 治理 | 9/10 | ADR 取代链清晰，Web 与桌面的不同边界均有明确决策 |

## 4. P0

未发现符合 P0 矩阵的问题。

## 5. P1

### R110-01 — Nightwatch Consent 可写入超出 client 白名单的 scope

- **仓库/暴露面**：nightwatch-backend，live（当前装配代码；不等同于本轮检查了生产部署）。
- **可达性**：任意已登录 Nightwatch 用户；需要一个已登记 client，并掌握自己发起流程的 PKCE verifier。
- **影响**：正确性/授权契约。可持久化越白名单 consent，并签发携带该 scope 的授权码。PKCE 兑换仍然有效，因为调用者本来就知道自己的 verifier。
- **证据等级**：`executed` + `static`；独立反驳后保留。
- **代码证据**：
  - `nightwatch-backend/src/modules/oauth/oauth.service.ts:174-216` 的 `authorize()` 校验 scope、openid nonce 与 S256。
  - `nightwatch-backend/src/modules/oauth/oauth.service.ts:242-280` 的 `approveConsent()` 只重新校验 client 与 redirect URI，随后直接持久化 body scope 并发码。
  - `nightwatch-backend/src/modules/oauth/oauth.controller.ts:219-236` 将前端 body 直接展开传入 service。
  - 该路径违反 nightwatch-backend ADR-081 第 4 项“scope 越权请求”攻击面必须覆盖的既有约束；ADR-086 明确保留 ADR-081 的 scope 边界。
- **执行证据环境**：`HEAD=5d9990a1`，`git status --short` 无输出。
- **探针路径**：以真实 `OAuthService` 配置 `client.scopes=["openid"]`，对相同输入 `scope="openid account.read"`、已登记 redirect、S256 challenge 和 nonce 先调用 `authorize()`，再调用 `approveConsent()`；Prisma 仅由记录写入的受控替身代替。
- **实际输出**：

```json
{
  "authorizeError": {
    "error": "invalid_scope",
    "error_description": "scope(s) outside client whitelist: account.read"
  },
  "consentScope": "openid account.read",
  "codeScope": "openid account.read"
}
```

- **裁决**：当前 OAuth 业务路由默认拒绝使影响未扩大为已证明的数据越权，因此不定 P0；但任意登录用户可真实破坏 client scope 契约，定 P1。
- **修复方向**：让 authorize 与 consent 共用同一服务端校验函数；至少重验 scope 白名单、openid nonce、S256 参数，并增加“直接调用 consent 也不能越权”的行为回归。

### R110-02 — JDY 每次 seed 都恢复初始账号 ACTIVE 并重新授予 ADMIN

- **仓库/暴露面**：jdy-backend，source/ops；jdy-backend ADR-002 明确项目尚未上线。
- **可达性**：特定的 `INITIAL_ACCOUNT_EMAIL` 账号身份持有者，需要等待一次部署/seed 链触发；不是匿名远程直接利用。
- **影响**：宿主账户状态与权限生命周期。管理员后续禁用该账号或撤销 ADMIN 后，下一次 seed 会撤销这些管理决定。
- **证据等级**：`executed` + `static`；独立反驳后保留。
- **代码证据**：
  - `jdy-backend/prisma/seed.ts:63-76` 对已有账号无条件写入 `status: ACTIVE`，缺少 ADMIN 时重新创建角色绑定。
  - `jdy-backend/prisma.config.ts:9-12` 将该文件注册为 Prisma seed。
  - `jdy-backend/deploy/compose.application.yml:20-44` 在迁移后执行 `prisma db seed`，backend 依赖其成功完成。
  - 该行为与 jdy-backend ADR-002 所采用的宿主账户状态管理，以及 newbie-modules ADR-076 的“账户状态归宿主”边界不一致；seed 的幂等不应等于每次恢复权限。
- **执行证据环境**：`HEAD=4416dc2`，`git status --short` 无输出。
- **探针路径**：通过 Node module hooks 只替换 Prisma/adapter，执行真实 `prisma/seed.ts`；已有用户固定为 `id="disabled-user", roles=[]`，不连接数据库。
- **实际输出**：

```json
{
  "updates": [
    {
      "where": { "id": "disabled-user" },
      "data": {
        "status": "ACTIVE",
        "roles": { "create": [{ "roleId": "admin-role" }] }
      }
    }
  ]
}
```

- **裁决**：需要特定初始账号及部署链，且 JDY 尚未上线，不定 P0；权限与禁用状态会被真实恢复，定 P1。
- **修复方向**：将“首次 bootstrap ADMIN”与“每次部署的声明式资产 seed”分开；已有用户的 status/role 不应由常规 seed 静默改写，紧急恢复应走显式恢复命令。增加已有 INACTIVE、已撤销 ADMIN 用户的负向测试。

## 6. P2

### R110-03 — Nightwatch pending 用户测试模拟了生产上不可能出现的 Session 成功

- **仓库/暴露面**：newbie-modules 及装配测试副本，test-only；生产代码没有该漏洞。
- **证据等级**：`executed` + `static`。
- `newbie-modules/packages/modules/account/auth/nightwatch/nightwatch-auth.service.test.ts:375-385` 创建 PENDING_APPROVAL 用户后，mock `issueLoginSession()` 并断言 token 成功。
- 真实共享出口 `newbie-modules/packages/modules/account/auth/auth.service.ts:105-148` 会重新读取账号并拒绝 PENDING_APPROVAL/INACTIVE。
- 本轮该测试在 Nightwatch、crewbie、JDY 均通过，但它只证明 mock 的行为，不能证明“pending 可登录”。应把测试改成断言 `PendingApprovalException`，或把用户创建断言与不签发 Session 的真实出口测试组合起来。

### R110-04 — ledger 在 state 比对前消费 pending OAuth flow

- **仓库/暴露面**：ledger，source；可用性。
- **证据等级**：`static`。
- `ledger/src-tauri/src/oauth.rs:186-201` 先 `guard.take()`，再比较 `pending.state`。
- 伪造格式合法但 state 错误的 deep link 虽不能换 token，却能清掉真实登录的 pending flow，使用户需要重新登录。
- 应先完成 state 比对，再原子取出并清除 pending；增加错误 state 后原 flow 仍可完成的回归。

### R110-05 — ledger OAuth HTTP 客户端未设置 timeout

- **仓库/暴露面**：ledger，source；可用性。
- **证据等级**：`static`。
- `ledger/src-tauri/src/lib.rs:163-174` 与 `ledger/src-tauri/src/oauth.rs:410-414` 构造 reqwest client 时未设置 timeout。
- `ledger/crates/ledger-oauth/src/transport.rs:63-157` 的 token、refresh、revoke 请求直接依赖这些 client，没有外层 deadline。
- 对端连接或响应停滞时，登录/刷新/登出可能长期等待。建议统一设置 connect/request timeout，并用挂起服务测试错误分类与恢复。

## 7. 误报剔除

- **“ledger 也必须映射到宿主 Account/Session”是误报。** newbie-modules ADR-076 与 nightwatch-backend ADR-086 明确要求桌面 ledger 保持直接 OIDC RP。
- **“ledger 刷新时 ID Token 验签失败仅告警，属于本轮新增偏离”不成立。** ledger ADR-039 第 3 阶段已明确该策略，ADR-041 第 3 项继续保留；本轮不将其改列为缺陷。
- **“JDY 仍有每请求 Nightwatch userinfo 身份解析”不成立。** 对 `NightwatchAccessTokenSessionResolver`、`jdy_session`、旧 BFF 路径的源码检索未见旧实现；检索命中的 userinfo 是 newbie security 自身协议端点、Nightwatch account 的一次性登录交换，以及生成 API 类型，不是旧 BFF 残留。
- **“pending 测试成功说明生产会签发 Session”是误报。** 真实 `AuthService.issueLoginSession()` fail-closed；问题是测试线束语义，见 R110-03。
- **“crewbie 使用完整 ID Token 验证属于过度设计”不成立。** newbie-modules ADR-076 明确要求 signature/issuer/audience/nonce 与 userinfo sub 一致性校验。

## 8. 已核验通过的不变量

1. **标准协议边界成立。** token 使用 snake_case form 与顶层 JSON，成功响应带 no-store/no-cache；revoke 使用 public-client client_id，并验证 Session 的 oauthClientId。Nightwatch 聚焦测试覆盖标准错误、跨 client revoke、code replay、PKCE、refresh 和 userinfo。
2. **Web 上游身份不会被直接当成本站 Session。** `newbie-modules/packages/modules/account/auth/nightwatch/nightwatch-auth.service.ts:86-139` 使用 `openid-client` 完成 state/PKCE/nonce、ID Token 与 userinfo sub 校验；`auth/login-by-nightwatch.controller.ts:59-115` 先校验 callback state，再输出宿主 `loginResult.token`。
3. **已有邮箱自动链接有 verified 门禁。** `nightwatch-auth.service.ts:152-220` 对已有同邮箱账号要求 `email_verified=true`，已有 ExternalIdentity 始终按 `(provider, sub)` 保持权威；相关正反向测试本轮通过。
4. **宿主账户状态与 TOTP 仍由共享 Session 出口控制。** 真实 `auth.service.ts:105-148` 对 PENDING/INACTIVE 拒绝签发，不因 Nightwatch 登录而绕开。
5. **统一前端 callback 的凭证处理成立。** `crewbie-console-frontend/src/fewbie/modules/account-access/features/oauth-callback/oauth-callback.tsx:32-84` 固定并立即清除 hash，adopt 后验证 Session，失败即 discard；`lib/oauth-callback.ts:31-56` 校验 proof，并拒绝 `//`、反斜杠和控制字符跳转。registry callback 测试本轮通过，crewbie/JDY lock 指向同一 fewbie-modules commit。
6. **JDY 管理面不是“登录即全允许”。** `jdy-backend/src/application/authorization/jdy-permission.authorizer.ts:24-38` 仅显式放行 JDY 业务资源，account 管理资源委托 AccountPermissionAuthorizer，未知资源返回 false。
7. **ledger 身份仍只来自验签 ID Token。** 静态核对 `ledger/crates/ledger-oauth/src/oidc.rs`、`pkce.rs`、`transport.rs` 与 `src-tauri/src/oauth.rs`，确认 RS256/JWKS/kid、iss/aud/exp/nonce、S256/state、标准 token/refresh/revoke wire 和 keychain 路径仍在；对 `/account/me`、HS256、`tokenTypeHint`、`idToken` 旧 wire 的定向检索无匹配。

## 9. 覆盖率清单

### 已审

- 上述 ADR 的现行决策、取代关系和验收要求。
- Provider 的 authorize/consent/token/refresh/revoke、discovery/JWKS/userinfo、ID Token 签发与 OAuth scope guard。
- newbie account 的 Nightwatch 登录、账户映射、共享 Session 出口及相关测试。
- fewbie account-access 的 proof/hash/redirect/Session adoption，以及 crewbie/JDY 的安装锁与薄 adapter。
- JDY 宿主授权策略、初始 ADMIN seed 及其部署触发代码。
- ledger 的 OIDC、PKCE、transport 与 Tauri callback/refresh/keychain 代码。
- newbie 三宿主当前装配一致性；fewbie registry contract/type 与聚焦测试。

### 未审或未执行

- 本轮没有重新启动真实 Nightwatch/crewbie/JDY 服务做浏览器端到端，也没有访问生产环境或检查线上 OAuth client 记录。
- 本轮没有构建或启动 ledger 原生应用；macOS 之外的 deep-link/keychain 不在范围内。
- ledger Rust 测试未执行成功，故 ledger 的所有本轮代码判断均为 static。
- 不审非身份 CI、通用部署、数据库迁移、devbie CLI、Starter 模板和消费方业务功能。
- “框架最优”只按既有 ADR 的目标、当前边界与已发现缺陷判断，不作无法证实的全局最优声明。

## 10. 修复优先级

1. **R110-01**：先统一 authorize/consent 服务端校验并补直接 consent 越权回归，避免 Provider 契约继续依赖前端转交。
2. **R110-02**：把 JDY 初始 bootstrap 与常规 seed 解耦，确保禁用和撤权不会被部署反转。
3. **R110-03**：修正 pending 测试语义，让测试能区分“创建待审批用户”和“成功建立 Session”。
4. **R110-04/R110-05**：收口 ledger 的 pending 原子性与 HTTP deadline，并在可用 Rust 工具链中补跑 crate/宿主测试。

## 11. 台账指针

本轮遵循只读边界，没有修改各仓 findings/backlog，也没有修改业务代码或提交修复。后续立项时以 `R110-01` 至 `R110-05` 为跨仓引用 ID，分别落入 nightwatch-backend、jdy-backend、newbie-modules 与 ledger 的所属台账。
