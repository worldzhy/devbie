# Nightwatch 第三方账户与宿主自有会话统一实施计划

## Context

Nightwatch 对 crewbie、jdy、ledger 的角色与 Google、Lark 相同：它是第三方 OIDC Provider，只负责证明上游身份。网站消费方通过 newbie account 将上游 `sub` 映射到宿主自己的 `AccountExternalIdentity` / `User`，再签发宿主自己的 Session；Nightwatch token 不作为 crewbie 或 jdy 的业务会话。

当前存在三类分裂：

- Nightwatch token/revoke 使用 camelCase 与业务 `{code,error,data}` 信封，标准 OIDC 客户端无法直接消费。
- crewbie 已采用正确的宿主自有账户会话模式，但 Nightwatch 适配器仍手写协议且未校验 ID Token/nonce。
- jdy 把 Nightwatch access token 当作本站会话并维护独立 BFF，与统一账户模型冲突。

目标是由框架提供完整第三方账户登录能力，宿主只保留配置、业务用户投影和授权策略；不引入旧协议兼容层，不执行生产部署。

## 固定契约

### 第三方账户登录

统一链路：

```text
Nightwatch OIDC
  -> state + PKCE + ID Token 签名/issuer/audience/nonce 校验
  -> userinfo sub 一致性校验
  -> AccountExternalIdentity / User
  -> AuthService.issueLoginSession()
  -> 宿主自有 access token + HttpOnly refresh cookie
```

复用现有公共出口 `newbie-modules/packages/modules/account/auth/auth.service.ts` 的 `issueLoginSession()`，保留宿主 TOTP、账户状态、审计和 refresh rotation。上游 token 不写入宿主数据库，不用于宿主业务 API。

已有 ExternalIdentity 始终按 `sub` 登录。首次绑定宿主已有邮箱账号时，必须同时满足 userinfo `email_verified=true`；邮箱缺失或未验证时禁止自动绑定，返回明确的 account-linking-required 错误，不创建 Session，也不创建重复用户。没有同邮箱宿主用户时仍可按现有规则创建 PENDING 用户，并将邮箱标记为未验证。

第三方 API 授权是独立能力；只有确需调用上游业务 API 时才保存上游 token，本次网站登录不引入该能力。

### Nightwatch 标准协议

`POST /oauth/token` 使用 form snake_case：

- `grant_type`、`client_id`、`code`、`redirect_uri`、`code_verifier`
- `grant_type`、`client_id`、`refresh_token`

成功响应为顶层 `access_token`、`refresh_token`、`token_type`、`expires_in`、`scope`、`id_token`；错误为顶层 `error`、`error_description`，均不经过业务信封。响应设置 `Cache-Control: no-store` 与 `Pragma: no-cache`。

`POST /oauth/revoke` 使用 form `token`、`token_type_hint`、`client_id`，成功返回空 HTTP 200。revoke 不再要求额外 Bearer access token；服务端必须校验 refresh token 对应 OAuth Session 的 `oauthClientId` 与 `client_id` 一致，未知或已吊销 token 按 RFC 7009 返回 200，归属不匹配不得撤销其他 client 的 Session。

discovery 补齐 OIDC 必需的 `subject_types_supported: ["public"]`，声明 `revocation_endpoint_auth_methods_supported: ["none"]`，并在 `claims_supported` 增加 `email_verified`。userinfo 按 Nightwatch 自有 `UserEmail.isVerified` 返回 `email_verified`，不能只返回邮箱字符串。

IAM 管理 API、authorize/consent 和其他业务 API 保持现有业务信封。实现上仅在 oauth 模块内使用 `@Res()` 和专用协议异常过滤器绕过全局信封，不修改 devbie 全局 interceptor/filter，不保留 camelCase/信封双读。

### fewbie 回调

在 fewbie-modules 的 `account-access` 新增 `oauth-callback` feature，不放入 fewbie-starter：hash、proof、TOTP 和 session adoption 属于账户访问契约，而 starter 的 api-client 继续只负责通用宿主 session/refresh。

组件通过 ports 注入 `adoptSession`、`validateSession`、`completeTotp`、`discardSession`，通过 props 注入 labels、安全默认跳转、navigation、notice 和 shell。复用现有 `login-page/totp-challenge.tsx`，registry 不出现 crewbie/jdy 名称或 `/tasks`、`/jdy` 硬编码。

宿主 hash 契约保持 `token/expiresIn/totpToken/proof/redirectUrl`，它不是 OIDC wire，不改 snake_case。

## 实施步骤

### 阶段 0：ADR 与旧状态迁移

先在各治理仓提交已采纳 ADR，编号按该仓历史最大号 + 1，跨仓引用使用 `<repo> ADR-<n>`：

- newbie-modules：标准 OIDC wire、oauth 模块信封旁路、account 使用 `openid-client`、网站宿主自有账户会话边界。
- nightwatch-backend：Nightwatch 作为与 Google/Lark 对等的第三方 Provider，以及现存 client 的一次性契约切换。
- fewbie-modules：`account-access/oauth-callback` 的 hash/proof、ports 和宿主 adapter 契约。
- jdy-backend：jdy 自有 account/session 与 JDY 授权策略。
- jdy-frontend：删除上游 token BFF，改用 fewbie 宿主自有会话和 registry callback。
- ledger：标准 snake_case/form/raw JSON transport。

旧 ADR 只改状态和 `Superseded by` 范围，已采纳正文与实施记录不改：

- nightwatch-backend ADR-081：仅取代“不实现 OIDC”的排除项；ADR-085：仅取代第 2 项中 JDY 不建立自有账号体系/直接使用 Nightwatch token 的部分。
- jdy-backend ADR-001：仅取代四表-only、Nightwatch token 直接鉴权、后端不签发宿主自有会话及每请求 userinfo 的条目；独立宿主、独立数据库、非破坏复制继续有效。
- jdy-frontend ADR-019：仅取代第 2–5 项中的上游 token BFF、上游 token 加密 cookie、业务代理及无 JDY 自有账户回调的条目；fewbie 宿主与 JDY-only Copilot 边界继续有效。
- ledger ADR-039：仅取代“沿用信封、不改 wire”及派生的 camelCase/envelope 实施口径；RS256、JWKS、ID Token、nonce、keychain 继续有效。

ADR 设计提交与代码提交分开。

### 阶段 1：提炼 fewbie callback，crewbie 先消费

fewbie-modules：

- 新增 `packages/modules/account-access/features/oauth-callback/{index.ts,types.ts,oauth-callback.tsx}` 与 `lib/oauth-callback.ts`。
- 更新 `fewbie.module.json` 的 files、layers、labels、ports、states、ui 和契约版本。
- 覆盖 proof、session、TOTP、安全 redirect、hash 清理、验证失败清 session、port 调用顺序等测试。

crewbie-console-frontend：

- 通过 fewbie CLI 安装更新后的 `account-access`。
- 将 `src/components/auth/oauth-callback.tsx` 缩为宿主 adapter，接入 `setSession/clearSession`、`getAccountMe`、`postAuthLoginByTotp`、queryClient、router、toast 和 `defaultRedirectPath="/tasks"`。
- google/lark/nightwatch/totp 四个现有路由继续复用同一组件；删除宿主重复的 parser/proof 实现。
- nightwatch-frontend 本期不重构，避免扩大改动面。

验证 fewbie registry 检查和 crewbie 前端 lint/test/build 后，用浏览器覆盖 Google、Lark、Nightwatch、TOTP、proof mismatch、验证失败和安全跳转，再分别提交。

### 阶段 2：标准协议与全部现存消费方一次切换

newbie-modules provider：

- 修改 `packages/modules/oauth/oauth.controller.ts`、`oauth.dto.ts` 和模块内协议异常过滤器；service 内部类型可保持 camelCase，wire 映射集中在协议边界。
- 修改 `packages/modules/security/oidc/oidc.controller.ts` 与 `oidc-userinfo.controller.ts`，补齐 subject type、revocation auth metadata 和 `email_verified`。
- revoke 改为 public client `client_id` + token 归属校验，审计 actor 从被撤销 Session 解析，不再依赖 Bearer user。
- 增加经过真实全局 interceptor/filter 的 HTTP 契约测试，覆盖 token、refresh、标准错误、revoke 归属、discovery/userinfo 及 IAM 管理 API 回归。

newbie-modules account：

- 修改 `auth/nightwatch/nightwatch-auth.service.ts`，用 `openid-client` 接管 discovery、PKCE、authorization code grant、ID Token 和 userinfo；保留控制器路由、transaction cookie 与 `loginByNightwatch()` 账户映射接口。
- 在 `newbie.module.json` 声明依赖；删除手写 discovery、PKCE、token envelope 和 userinfo HTTP。
- 用真实 RS256/JWKS mock Provider 覆盖 state/nonce/signature/issuer/audience/sub 不一致、缺失 ID Token、标准错误、旧信封拒绝和超时；保留登录审计、pending、inactive 契约测试。
- 补充账号绑定测试：已验证邮箱可链接已有用户；未验证或缺失邮箱遇到同邮箱已有用户时 fail closed；已有 ExternalIdentity 不受后续邮箱变化影响。

消费方同步：

- nightwatch-backend：装配 oauth/account/security 更新；无 schema 变更，不生成 migration。
- crewbie-console-backend：装配 account 更新，业务映射不变。
- ledger：修改 `crates/ledger-oauth/src/transport.rs`，删除 `Envelope<T>` 和 camelCase wire struct，切换 snake_case form/raw JSON 与 `token_type_hint`；revoke 改为发送 `client_id`，删除 Bearer access token 参数及调用方传参；标准错误改为顶层 `error/error_description`，并补 transport 测试。
- ledger 不改登录架构：仍直接作为 Nightwatch OIDC Relying Party，不引入 newbie account 或宿主 Session；桌面 deep link、PKCE、state/nonce、ID Token/JWKS 验签、keychain、自动刷新、离线策略、scope、UI、业务数据和数据库结构均保持不变。

此阶段必须同时验证 Provider、crewbie 和 ledger，不能只改提供方。ledger 实测 authorize → token → ID Token 验签 → refresh → revoke；crewbie 实测登录/TOTP/refresh/logout；Nightwatch 第一方登录、consent 和业务 API 同步回归。

### 阶段 3：jdy 接入 newbie account 并签发 jdy 自有会话

jdy-backend：

- 使用 `NEWBIE_MODULES_REF=origin/dev` 执行 `npx newbie modules add account`，由 CLI 补齐 audit、aws-ses、aws-sms、security、redis、Prisma schema 和 managed dependencies。
- 当前仍为未上线本地项目，使用 `prisma db push`，不创建 migration，不改四张 JDY 业务表的数据复制语义。
- 删除 `NightwatchAccessTokenSessionResolver`、AsyncLocalStorage middleware 及旧测试，由 `AccountAccessTokenSessionResolver` 解析宿主自有 Session。
- 将 `NightwatchIdentityModule` 收敛为 JDY authorization policy 模块。不能保留“userId 非空即允许全部资源”：仅明确放行的 JDY/Copilot 业务能力允许 jdy ACTIVE 用户，account 管理委托 `AccountPermissionAuthorizer`，未知资源 fail closed。
- 参考 crewbie `prisma/seed.ts` 的原子权限模式建立幂等初始 ADMIN；通过 `INITIAL_ACCOUNT_EMAIL` 创建无默认密码的 ACTIVE jdy 账号，首次 Nightwatch 登录按 email 链接。普通新用户仍走 `PENDING_APPROVAL`。
- 配置 `NIGHTWATCH_AUTH_ISSUER/CLIENT_ID/CALLBACK_URL`、`APP_FRONTEND_URL` 和 jdy 自有安全密钥，删除 Nightwatch public key 作为本站业务鉴权 keyring 的配置。

jdy-frontend：

- 安装更新后的 `account-access`，建立 Nightwatch 登录入口、nightwatch-callback 和 totp-callback，默认安全跳转 `/jdy`。
- 复用 crewbie 的 `src/api/request.ts` 薄 adapter 和框架 `src/lib/api-client/**`；重新生成 apits，不手改生成文件。
- `JdyShell` 改用 jdy 自有 session bootstrap、`getAccountMe`、logout、session-expired/inactive 处理；Copilot SSE 使用 jdy 自有 Bearer、可信目标校验、401 refresh 后单次 replay。
- 删除 `src/lib/server/auth/{oauth,session,proxy,config}.ts`、`src/app/api/auth/**`、`src/app/api/backend/**`、`src/api/auth.ts`、BFF request 和 `jdy_session` 依赖；移除旧 OAUTH/JDY_SESSION/JDY_BACKEND_URL 环境变量及无其他使用者的 `jose`。
- `NEXT_PUBLIC_BASE_URL` 改为 jdy-backend 业务 API 地址，修改后重新 build。

jdy 端到端验证：初始 ADMIN 链接、新用户 pending/批准、inactive、TOTP、冷启动 refresh、logout、JDY CRUD、文件流程、Copilot SSE；普通用户访问 User/Role/Permission/ExternalIdentity 管理 API 必须拒绝，ADMIN 可管理；删除宿主自有 Session 后即使 Nightwatch 上游 Session 仍存在，JDY 请求也必须 401；旧 BFF 路由全部 404。

## 验证与交付门禁

- 所有 Node 命令在现有 Node 容器中运行，不安装宿主机工具；逐仓执行 `format:check`、lint、test、build，newbie 宿主加 `newbie doctor`，fewbie 宿主加结构/模块 drift 检查。
- registry 与宿主同步按既定 newbie/fewbie 流程；消费仓验证后机械 back-port 时以 registry 当前 HEAD 做最小改动，`diff -rq` 为空。
- 关键路径行为测试与实现同提交，不接受先交付后补测；浏览器验证覆盖真实 Nightwatch Provider，不用 mock 替代最终取证。
- 额外验收 OIDC 必需 discovery 元数据、revoke 跨 client 拒绝，以及未验证邮箱不能自动接管同邮箱宿主账号；ledger 实测无 Bearer 的 client_id revoke。
- ledger 执行现有 Rust format/check/clippy/test 和真实 OAuth 链路。
- 每阶段按仓独立提交，暂存显式路径并核对 staged 清单；不夹带 nightwatch-backend/frontend 已有 ahead 提交，不做生产部署、不合并 main。
