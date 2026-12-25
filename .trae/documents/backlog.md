# Devbie 待办登记

本文件登记"已评审确认、但未排期或未并入当期提交"的遗留项。每项写明来源、现状与判据，避免只存在于会话里。
完成一项后直接删除该条目（本文件只保留当前生效的未办事项）。

来源标记：`[安全评审 round2 2026-10-30]` 指 `expert-review-2026-10-30-round2.md`（本仓 `.trae/documents/`，已入库）。

## 当前状态（2026-12-22 关闭式审计）

- **主线在途**：ADR-100 框架侧已发版（deploy-stack 1.4.0 / newbie-cli 1.31.0），宿主侧阶段 2–5 已落地并取证（nightwatch-backend `6ef68bf7`，A2–A4），`requires.resources` 行校验也已随 1.31.0 生效。发版窗口（2026-12-22）已收口两条遗留：已发布的 `newbie-cli` 1.31.0 经 tarball 取证 `TEMPLATE_FILES` 已是 35 条（**此前「已发布物仍是 41 条」的判断不成立**，收缩提交 `954015df` 早于 1.31.0 的发版提交 `57dc6e19`），无需补发；`fewbie-cli` 1.22.3 已用 `registry:sync` 重生成快照，携带 notification-center 3.0.0（devbie `d2ffd762`，fewbie-starter 已锁 `^1.22.3`）。
- **需决策**：组三能力上收（StateSurface / R108-05/06/07/09，每个都要求先出 ADR）。
- **条件触发**：inhibition、infra runner、crewbie 相关（仓不在工作区）、严格 CSP、`text-[…]` 门禁。

## P0（未修复）

（暂无）

## P1（安全评审 round2，devbie 11 条）

（暂无）

> 本轮 11 条已于 2026-10-30 全部关闭，证据为 dev 分支提交 `6c85bbee`（newbie）、`8ada5196`/`4aba8d19`（newbie-cli）、`1daf36df`（worklog）、`6109cc5f`（web-monitor-sdk）、`cf8bee5c`（aws-secrets-cli）。其中 documentdb 一项改为「默认用运行时信任库、可用 `DOCUMENTDB_CA_FILE` 指向自备 CA 包」，未把 CA PEM 直接入库。

## 发布收尾遗留（2026-11-23）

> 2026-11-23 发布：`@devbie/cli-kit` 1.1.0、`@devbie/modules-state` 1.3.0、`@devbie/newbie-cli` 1.21.1、`@devbie/newbie` 1.20.0、`@devbie/module-hub-cli` 1.2.0、`@devbie/fewbie-cli` 1.15.2。newbie-starter / fewbie-starter / nightwatch-backend / nightwatch-frontend / crewbie-console-frontend / crewbie-console-backend 已升 pin；两个 starter 的 dev→main PR 已合并，`check:template-deps` 双栈均无漂移。

> 本节 6 条已于 2026-11-23 全部关闭，取证见 `findings.md` 的「发布收尾债清零」节。要点：nightwatch-frontend 与 crewbie-console-frontend 已把框架文件拉齐到模板（cf 走 `--adopt` 建基线，随后按 R2/R3/R4/R7 改造宿主代码）；crewbie-console-backend 把两处只存在于宿主的模块改动（task 详情交付事实、`Task.heartbeatAt` 列）回灌 newbie-modules main `1acf07c` 后完成 ADR-041 锁迁移；四个宿主的 dev→main PR（nb #70、nwf #51、cf #3、cb #3）均已合并；fewbie-modules dev 已快进到 main；nightwatch-world 升 `@devbie/style-guide@^1.8.0`。顺带修复 newbie-starter CI 顺序缺陷（`prisma generate` 必须早于 lint，否则类型感知 DTO 规则误报），证据 newbie-starter #70。

> 本轮 11 条已于 2026-10-30 全部关闭，证据为 dev 分支提交 `6c85bbee`（newbie）、`8ada5196`/`4aba8d19`（newbie-cli）、`1daf36df`（worklog）、`6109cc5f`（web-monitor-sdk）、`cf8bee5c`（aws-secrets-cli）。其中 documentdb 一项改为「默认用运行时信任库、可用 `DOCUMENTDB_CA_FILE` 指向自备 CA 包」，未把 CA PEM 直接入库。

## 安全评审 round5 复核后（devbie 自身条目，2026-11-03 入账）

> 真源：`.trae/documents/reviews/expert-review-2026-11-03-round5.md` §12（复核裁决）与 §13（逐项处理方案）。宿主/registry/frontend 条目登记在各自仓库；本文件只列 devbie 仓库自身条目。W1（R5-01/R5-02 及随附 clickhouse 装配）已于 2026-11-03 完成，取证见 `findings.md` 的「W1 落地」节；W3 的 devbie 自身条目（R5-06/N-2/R5-08、前端 P2、治理 P2）已于 2026-11-03 完成，取证见「W3 落地」节。

## P1（安全评审 round3 2026-10-31，未修复）

> 真源：`.trae/documents/reviews/expert-review-2026-10-31-round3.md`（附录 A 台账）。已关闭：R3-01～R3-04（P0）、R3-05～R3-10（devbie）、R3-24（frontend）、R3-11/R3-12/R3-14/R3-17/R3-18/R3-20（registry）、R3-21/R3-22/R3-23（backend 宿主层）、R3-26～R3-32（模板/ops 与文档治理，2026-11-01）；R3-15 已随 ADR-047 消失；R3-16 于 2026-11-02 关闭（aws-ses 发送接口已有 `@RequirePermission(Create, "AwsSesEmail")`，任意收件人是模块的合理能力，不再视为缺陷）；R3-19 于 2026-11-02 用户拍板保持现状，作为 artifact 标在 registry 仓 backlog；R3-25 于 2026-11-09 按 round30 裁决关闭（前端测试现况 12 文件/109 用例全绿，open 引用失真，详见 findings.md round30 节 R30-01）。本节自此无未修复条目。

> 治理残余（2026-11-03 清理）：newbie-starter / fewbie-starter ci.yml timeout-minutes、devbie release-check.yml concurrency+timeout 已于 2026-11-03 全部修复推送（d71749e、35eb3bb、1366d8e8）。Wave 4 运维脚本安全（newbie-starter G4-1~G4-4）+ 模板 Dockerfile + smoke test 骨架已全部完成（981e14f、80b3e66、beca0bb、e8b907d）。

## P2

> `@devbie/apits@1.2.1` 与 `@devbie/fewbie-cli@1.4.2` 于 2026-10-31 发布（`fd0ab734`、`b0299e82`）：apits 的 bin 直指 `dist/cli.js`（shebang + 自执行守卫，替代 1.2.0 的 `bin/apits` wrapper）；fewbie 脚手架 spec 收紧到 `@devbie/apits@^1.2.1`，bin 仍按已安装包的 `bin` 字段解析（存量 1.2.0 安装继续可用）。端到端验证：临时项目用已发布的 `npx @devbie/fewbie-cli@1.4.2 apits` 成功安装 `@devbie/apits@1.2.1` 并生成 `src/api/_gen/api.ts`。

> 2026-11-06 批量发布补齐"已修未发"的 7 个包（版本 bump 提交 `523f21a8`，registry `latest` 已逐个核对）：`@devbie/apits@1.2.2`（路径参数不进 body/query 且编码、15s 超时、watcher fd 泄漏、watch 重建失败非 0 退出）、`@devbie/health-sdk@1.2.2`（上报 10s 超时 + watcher 泄漏）、`@devbie/heartbeat-sdk@1.2.1`（心跳 10s 超时）、`@devbie/backend-monitor-sdk@1.3.2`（事件字段按 DTO 上限 clamp）、`@devbie/modules-state@1.1.1`（只记录/卸载 CLI 自装依赖）、`@devbie/aws-secrets-cli@1.1.7`（拉取失败改 fatal，sst v4 随之入库）、`@devbie/fewbie-cli@1.4.4`（脚手架 web-monitor 去掉 APP_ID）。发布前按 checklist 做过 clean build + 全量测试 + `npm audit`（仅剩已登记的 10 条 lint 工具链 moderate）；tarball 解包核对修复标记均在位。fewbie-starter 已随之升 `@devbie/fewbie-cli@^1.4.4` 与 `@devbie/heartbeat-sdk@^1.2.1`（`1032cfe`，dev 已推送）；`check:template-deps` 的 web-monitor 1.5.2 报错仍来自脚本克隆 main，待 dev 合入后转绿。

> `@devbie/fewbie-cli@1.4.5` 于 2026-11-06 发布（`1edb5742`）：发布物不再携带 `dist/.tsbuildinfo`（tarball 135772 B / 81 文件 / 0 缓存，1.4.4 为 148732 B）；registry `latest` 已核对。

## 安全评审 round3 P2（devbie 仓自身条目，二次取证后 open，2026-11-02 入账）

> 来源：`.trae/documents/reviews/expert-review-2026-10-31-round3.md` §P2「CLI 健壮性 / 契约一致性 / 无界增长」中归属 devbie 的条目。P2-26（cli-kit 网络调用无超时）、P2-27（fewbie create 泄漏临时 clone）复核为误报；P2-29（NewbieFactory.create god object）属有意 bootstrap 门面，out-of-scope。

（Wave 3 全部完成：P2-22 aws-secrets-cli non-interactive、P2-25 apits timeout、P2-28 drift 路径常量化，均已推 devbie `2072ffbc`）

> `@devbie/newbie` 发布项已关闭：1.11.3 于 2026-10-31 发布（`ecb4431b`），消费仓 nightwatch-backend（`f1d574f`）与 newbie-starter（`58dbbdc`）已升级，并在 `node_modules/@devbie/newbie/dist` 核验两处修复已生效（UnknownRequestError 回固定文案、访问日志只记 `request.path`）。其他仓 P2 状态见各自 backlog。

> 其他仓的条目已按仓登记到各自 backlog；截至 2026-11-09，round3/round4 拆 ID 入账的 P2 大多数已修复或按现状标定（详见各仓 `backlog.md` 的 round31 核对段），但未全部关闭：G1 的关闭记录在 `.trae/documents/specs/backlog-plan-2026-11-03.md`（G1-1/G1-2），nightwatch-frontend 的 round3 段仍留有 2026-11-09 新入账 follow-up。本文件只保留 devbie 自身条目。

## 暂不做（条件触发后再启动）

- [ ] `[2026-11-05 设计讨论，未拍板]` **infra runner 契约（挂起，随 newbie-modules 同日期条目共进）**：为 feature 模块的声明式 AWS 资源提供框架 runner——`newbie infra apply/status/destroy`，基于 ADR-047 aws-cloudformation + aws-identity 执行，栈名 `<app>-<module>-<stage>`；outputs 生成 env 文件经 render-env 合并、doctor 校验栈状态与 prerequisites；部署链在 compose up 前跑一次 infra-apply（沿用 ADR-008 one-shot 模式）。已拍板：不开新仓，runner 落 devbie，模板随模块落 newbie-modules，编排契约落 newbie-starter；外部运行时（Lambda/ECS）另立 service 产物。落地前先出 ADR（本仓写 runner/部署链契约，与 registry 仓 manifest 契约互相引用）。

## 其他

- [x] `[2026-12-09]` **精简代码注释**：代码注释容易过时而误导 Agent；清理冗余或失效注释，仅保留解释非显然约束、设计原因与意图的注释。2026-12-24 全仓收口：devbie `6eb02333` + `a2741631`、newbie-starter `ceb3756`、fewbie-starter `bf38706` + `d7741e9`（含 `.fewbie/framework.json` 基线重生成）、nightwatch-backend `37e52b41`、nightwatch-frontend `71a7a708` + `bc47e45e`，registry 侧 newbie-modules `15229bf2`（中文注释英文化 + 装饰横幅收敛）与 fewbie-modules `ea2c2e2`，两侧重装后 `modules apply --check` / `modules update --check` 均绿。尾巴已于 2026-12-24 收口：newbie-modules 两处中文断言文案英文化（`492deb12`），nightwatch-backend 经本地 registry（`NEWBIE_MODULES_PATH`）`modules update` 提升 pin 并重装配（`ff893b7b`，`apply --check` 绿、build 绿）；nightwatch-frontend 的 `next-env.d.ts` 取消跟踪（`b5d6f4f2`），与 `.gitignore` 既有忽略一致，`next dev` / `next build` 的路径切换不再产生脏改动。

- [x] `[2026-12-24 注释清理收尾]` **两处需 main 提升后才生效的尾巴** — done：fewbie-starter PR #80（`58c19eb`）与 fewbie-modules PR #35（`21556cc`）已合并，nightwatch-frontend 跑 `fewbie template update` 落地（`63ebacdb`，`check:template` 绿），devbie 快照重生成到 `21556cc`（`check:registry-snapshot` 绿）。

- （已完成）外部 registry 验证：`@devbie/fewbie-cli` 1.12.0 已发布，nwf 升级后 `modules apply/update/adapters --check` 全绿并挂进 CI（`1d5978c` + `8584cbc`）。crewbie 不在工作区，其 pin 升级仍由下文条目跟踪。

- [x] `[2026-11-12 ADR-044 遗留]` **frontend-monitor 手机号读路径清尾（P3）** — done（2026-12-25）：读侧一次清空，存储列按 ADR-044 保留。registry `abb04d14` 删除 `error.service.ts` 的 `ilike(phone, …)`、`analysis` 的 `$match.phone` 与控制器传参、`pvuvip` 的 `$group.phone` 及 `ajax/custom/environment/error` 响应 DTO 的 `phone` 字段；nightwatch-backend `28f3857a` 经本地 registry `modules update` 装配（`apply --check` 绿、1674 测试通过）；nightwatch-frontend `34dcee82` 移除 `user-traces`/`errors` 手机号搜索框与 `detail-shared` 的 `phone` 展示、删除 `searchByPhone` 词条，`apits` 重生成 `api.ts` 去掉 4 个响应 DTO 的 `phone`（377 测试通过）。

- [ ] **严格 CSP（nonce 化）**（R23-01 后续，2026-11-08）：`deploy/Caddyfile.tmpl` 已落地基线安全头，但 `script-src/style-src` 仍为 `'unsafe-inline'`（Next.js bootstrap 与 theme 内联脚本所需）。后续方向：proxy.ts（Next 16 proxy 约定）生成 per-request nonce 注入 CSP 头与内联脚本，或 theme 脚本外部化 + Next nonce 支持就绪后收紧为 `script-src 'self' 'nonce-…'`。涉及 newbie-starter（Caddyfile）与 fewbie-starter（layout/proxy 模板）。

> 最近一轮（2026-10-25，installation 凭证收敛评审）登记的 5 项已全部关闭：ADR-019 勘误、审计资源常量命名统一、静态扫描覆盖加固、并发窗口结论（接受，installation 只做软吊销）、people-evaluation 契约测试修复。关闭证据见 newbie-modules `33b7b37`、nightwatch-backend `2ca7e68`。

## round30 评审入账（2026-11-09，workspace scope）

> 来源：本仓 `.trae/documents/reviews/expert-review-2026-11-09-round30.md`；台账见同目录 `findings.md` round30 节（R30-01~06 全量字段）。

> R30-02（ClickHouseModel 原始插值面收敛，P3）真源登记在 newbie-modules backlog（`packages/modules/clickhouse/clickhouse.model.ts` 属 registry），此处不再重复跟踪。

## round31 backlog 核对入账（2026-11-09，plan scope）

> 来源：本仓 `.trae/documents/reviews/expert-review-2026-11-09-round31.md`（scope = 6 份 backlog 的声明清单，判定表 R31-01…R31-53）。本文件只登记待办，不复制正文。

- [x] `[R31-08]` **本文件 `:46`「newbie-modules 目前有 R4-04/R4-09 + 13 条 P2 + 2 条 G1 P2」为过期陈述（P3）**：该仓现状为 R4-04/R4-09 已修复、13 条 P2 段写「Wave 5 最后一条已修复」、9 条误报已剔除。**fixed（2026-11-09）**：已改写为「这些条目已在各仓 backlog 结清（截至 2026-11-09）」并删除「目前有」。

- [ ] `[2026-11-09 环境变量管理面已上线，Lambda 另立]` **`aws-secrets-cli` 轮换 Lambda 支持组 secret `__rotation`（ADR-005 §5）**：现策略按 `devbie:secret-type` tag 选型，组 secret 的配方在组 JSON 的 `__rotation`（engine/passwordKey/secretArnOfMaster/automaticallyAfterDays）。改造为读整组、只改 `passwordKey` 指向的变量并回写；部署仍复用账户级 binding 的 `rotationLambdaArn`（ADR-056）。前提：`newbie secrets deploy-rotation` 重新部署并以一个组 secret 做端到端轮换取证。

## ADR-046/ADR-056 实现收尾（2026-11-13）

- [ ] **接入页浏览器端到端验证**：nightwatch-frontend 两段式接入页（接入账户 → 保存角色 → rotation ARN / 解绑）已完成 lint/build 与接口面核对（OpenAPI 已暴露 `/accounts`、`/consumers`，本地迁移后 1 binding / 1 usage 数据完好），但尚未做浏览器点击级验证。
- [x] **生产环境确认 AWS Accounts 权限组** — done（2026-12-26，生产只读核对）：生产库存在 `AWS Accounts` 组（`routePath=/aws-accounts`、`HEADER_NAVIGATION`、`navOrder=2`、`navLabel=AWS Accounts`、`navIcon=Cloud`），资源含 `AwsCrossAccountBinding` / `AwsCrossAccountBindingUsage` / `Ec2Instance` / `RdsInstance`（各 List/Get/Create/Update/Delete 五原子）；MEMBER 角色绑定 15 个 builtin 组（含 AWS Accounts，不含 All/IAM），ADMIN 绑定全部 17 个；`https://nw.inceptionpad.com/aws-accounts` 返回 200。
## ADR-062 通知投递规则（P2 已落地，2026-11-13）

> 真源：newbie-modules `.trae/documents/decisions/ADR-062-notification-delivery-rules-decouple-severity-from-push.md`。已完成：P0 三张表 + alert 固化 verdict + 记录挂 alertId（registry `66177de` → backend `22c5086`，migration `20261113140042_notification_delivery_rules`）；P1 `NotifyResult` 增加 `decision` / `reason`、alert 存 `verdictReason`、每次投递写 `NotificationDeliveryAttempt`、宿主 push 腿改读 `decision`（registry `d34712b` → backend `14e6a4b`，migration `20261113142406_notification_alert_verdict_reason`）；P2 旧门禁退场 + 规则 CRUD/模拟器/投递原因（registry `e157c7b`→`8c6ad23` → backend `89278e9`/`91d6114` + frontend `c2ce1d5`，migration `20261113152000_drop_notification_minimum_severity`）。reason 取值收敛为 `rule` / `no-rule-matched`。P2 要点：删 `recoveryOf`/`minimumSeverity`/`pushSuppressed`；规则表首装 seed 两条默认规则（`high→deliver`、`recovered→deliver`，后者保证恢复推送不被静默）；settings 页新增规则表（拖拽排序、不露 priority、suppress 归「例外」）与模拟器；通知详情加投递原因折叠。以下为剩余阶段。

- [x] **P3 silence（已落地，2026-11-13）**：`NotificationSilence` 时间窗 + matcher，实时段原因独立成列 `runtimeReason`（`subscription-off` / `recovery-opt-out` / `channel-off` / `silenced` / `no-port`），按序求值命中即短路；静默只拦推送，站内记录保留。真源 newbie-modules ADR-063，registry `60b2a20` → backend 装配 + migration `20261113152829_add_notification_silence`；E2E 已取证 attempt 落 `runtimeReason=silenced` + `silenceId`（中心推送开关打开后）。
- [x] **P3 静默管理 UI（已落地，2026-11-13）**：settings 页静默窗口卡片——列表（生效中/待生效/已结束）、新建（严重度/阶段/通知键 matcher + 结束时间 + 备注）、立即结束、删除；条件留空即静默全部。后端窗口到期自动失效，无需定时任务。
- [ ] **P3 inhibition（暂缓，条件触发）**：抑制需要源告警可终止——`NotificationAlert` 目前只在 `notify()` 时改写 `state`，无 TTL / 自动 resolved，抑制会因源告警悬挂而永久生效。前置条件：alert 状态机补齐过期与自动 resolved 后再按 ADR-063 落地独立实体 `NotificationInhibition`（不复用 `NotificationDeliveryRule`，该表语义为「有序、priority、参与裁决」）。
- [x] **github 模块漂移（非本轮引入）** — **fixed（2026-11-14 核验）**：registry `e976d46 feat(github): fail fast on foreign targets and surface 403 permissions` 已把 `GitHubPermissionError` / `probeProvisioningTarget` 等宿主改动回写（在 `origin/dev`），消费仓 `newbie-modules.json` 的 github `sourceCommit` 已 pin 到 `e976d46`；`diff -rq` 零差异，`newbie modules apply --check` 绿（registry `1ab63d8` 下复核）。
- [x] **staging 的 GitHub Actions 一键部署仍不可用（2026-11-20）** — **已不成立（2026-12-22 审计）**：`deploy-staging.yml` 现为纯 `workflow_dispatch`（输入 `sha` + 可选前端提交），OIDC 信任与 `nightwatch/staging/*` 读取已随 `shared.yml` 栈更新落地；2026-12-21 首轮 staging release + apply 全绿（release `5832fadb…`，站点 200）。

## ADR-056 M1 收尾（2026-11-21）

- [x] **registry `api-client` 与模板 `src/lib/api-client/**` 双通道归属** — **fixed（M2，2026-11-21）**：删除 registry `api-client` 项，`auth` 的 `registryDependencies` 同步移除；`template update` 的重叠检测改为 `assetCoversPath` 最长前缀/glob 判定，registry 具体文件落在 framework 子树即报错。顺带退场与框架重复的 `app-shell` / `chart` / `page-header`。
- [x] **基线新鲜度门禁随发布生效** — **VERIFIED（2026-12-22）**：`syncTemplateBaseline` 已在已发布 CLI 内（fewbie-starter 实装 `@devbie/fewbie-cli` 1.21.1 的 `dist/commands/template/update.js` 含 `is stale (` 分支），fewbie-starter 的 `check:template` 就是 `fewbie template update --check --template-path .`，因此过期基线在 CI 直接失败，无需另加门禁。

## ADR-056 M2 遗留（2026-11-21）

- [x] **api-client 测试回填模板（2026-11-22，R83-19）**：原决定因 vitest + axios-mock-adapter 与模板 node:test 双 runner 而搁置；改为直接用 node:test 写在 `src/framework/api-client/*.test.ts`（protocol / failure / session-store / refresh-exchange，axios 走 adapter 注入替身），与 `npm test` 同栈；放在 `src/framework/**` 是为了避开宿主对 `src/lib/api-client/*.test.ts` 的 vitest 扫描。（2026-11-26：该规避性做法由 ADR-081 推翻，运行器统一为 vitest；迁移见「ADR-081 落地交付项」。）
- [ ] **`text-[13px]` 类任意字号门禁（R83-15 残留）**：R3 已拦任意色值与未定义 palette、R6 已拦任意 radius；nightwatch-frontend 2026-12-22 实测仍有 21 处 `text-[<数字>px|rem]`（10 个文件，含容器内已装模块副本），需先在 framework theme 增补 micro-typography token（如 `text-2xs`）并迁移宿主，才能把 `text-\[` 纳入 OFF_SCALE。
- [ ] **`use-session-bootstrap` / `use-sign-out` 未落框架**：两者依赖宿主的登录路径、登出接口与响应字段，随 `auth` registry 项在宿主实现；框架只保留 `src/lib/api-client/**` 的通用会话能力。

## ADR-056 M3 遗留（2026-11-21）

- [x] **`.github/**` 仍为 host 所有权**：R12 的 ADR 门禁与结构检查步骤只加在 fewbie-starter 自身 CI；宿主（含 nightwatch-frontend）不会通过 `template update` 获得。**（2026-11-26 已落地）** 结构门禁已由两宿手工接入（nightwatch `0e7a3fde`、crewbie `6da7247`，含 crewbie 的类型与模块门禁）；`check:framework-adr` 仍只在 fewbie-starter 运行——框架文件由模板下发、不得在宿主手改，ADR 属于 starter 仓，宿主无需该门禁。
- [ ] **R12 的「版本号/changelog」未自动化**：当前只校验框架路径变更必须带 `.trae/documents/decisions/` 下的 ADR；版本递增仍靠发布清单人工执行。
- [x] **宿主 `package.json` 不会拿到 npm script 别名** — **部分关闭（2026-12-22 审计）**：nightwatch-frontend 已有 `check:structure`（`check:page-contract`/`layout-shell`/`primitives`/`routes` 组合）并在 `ci.yml:42` 执行；`check:framework-adr` 按设计不下发宿主（框架文件由模板下发、ADR 属 starter 仓）。剩余只有 crewbie 两宿，随「crewbie 不在工作区」的条目一起跟踪。

## fewbie 终极状态落地（2026-11-21）

- [ ] **crewbie-console-frontend 的 `@devbie/fewbie-cli` pin 待升级**：该宿主不在当前工作区，其 `package.json` / 锁文件仍指向旧版本；工作区可用时升到 `^1.12.0` 并跑 `modules apply --check` / `modules update --check`。

## round 87 遗留（2026-11-22）

- [ ] **R87-23 残余 / R87-11**：两栈 help 首句语气（大写 vs 小写）统一；`fewbie-modules` 英文默认文案与「copy 经 labels 传入」准入标准的处理政策定稿（注释已说明默认值仅供 demo）。

## ADR-068 落地交付项（2026-11-23）

> 2026-11-23 关闭：registry 快照重建已提交（`9300cc56`，随后 `0fb9c0d8` 按 ADR-071 修正读取路径），`check:registry-snapshot` 比对 `1947911` 全绿；fewbie-modules dev→main 已合并（PR #15，main `e2b4291`）；nightwatch-frontend 宿主安装与薄壳改动已提交（`23a9db5`）。

## ADR-069 落地交付项（2026-11-23）

> 2026-11-23 关闭：`@devbie/fewbie-cli@1.17.0` 已发布；fewbie-modules `79c3095` 随 PR #14/#15 进入 main；两个宿主 `fewbie.lock.json` 的 `commit: "dev"` 已改锚到 `e2b4291`（nwf `131d8d2`、cf `a60fa63`，安装哈希未变）；nightwatch-frontend 宿主改动已提交。

## ADR-071 落地交付项（2026-11-23）

> 2026-11-23 关闭：`@devbie/fewbie-cli@1.17.0` 已发布，registry 核对 `latest=1.17.0`、tarball 在位、无过期 deprecated（bump 提交 `2e0c0a95`，153 测试全绿，audit 仅剩余 lint 工具链 waiver 内的 3 条 moderate）。fewbie-starter / nightwatch-frontend / crewbie-console-frontend 均升 `^1.17.0`，锁文件仅版本行变化，安装产物哈希未变（两个宿主的 lock commit 锚点同批改到 `e2b4291`）；nwf 的 `modules update --check` / `apply --check` / `modules adapters --check` 全绿，cf 的 `update --check` / `apply --check` 全绿（该宿主无 i18n 声明，adapters 门禁不适用）。

## ADR-072 / query-client 退场交付项（2026-11-23）

> 2026-11-23 关闭：fewbie-modules PR #17 已合并（main `ff2084c`）；registry 快照按 `1f52bf6` 重生成（9 项，`check:registry-snapshot` 全绿），`@devbie/fewbie-cli@1.17.2` 已发布（`latest=1.17.2`、tarball 在位；build 干净、154 测试通过、audit 仅剩既有 waiver 的 3 条 moderate）。三个消费方升 `^1.17.2`：nightwatch-frontend `514f3f6`、fewbie-starter `20cd025`、crewbie-console-frontend `11dfce4`；nwf 的 `modules update` / `apply` / `adapters --check` 与 cf 的 `update` / `apply --check` 全绿，锁文件仅版本行变化。

## ADR-073 落地交付项（2026-11-23，已完成）

> 2026-11-24 关闭：fewbie-modules PR #18 已合并（main `69126ab`），dev 已快进同步。registry 现为 8 项，谓词位于 `account-access/lib/password-policy.ts`。devbie registry 快照按 `69126ab` 重生成，`check:registry-snapshot` / `check:registry-dist` 全绿；155 用例通过；`@devbie/fewbie-cli@1.17.3` 已发布（`latest=1.17.3`，tarball 200）。消费方：nightwatch-frontend `53dd6e3`（IAM 新建用户弹窗去掉 password 字段与 checklist；卸载模块、adapter 与 `modules.password-checklist` 两语言字典；update/apply/adapters --check、format、lint、build 全绿）、crewbie-console-frontend `d148848`（卸载声明与安装产物，update/apply --check、format、lint、build 全绿）、fewbie-starter `79aac93`（CLI 升 `^1.17.3`，format/lint/build 全绿）。



## ADR-075 回退交付项（ADR-076，2026-11-24）

- 生产部署 env：`nw.inceptionpad.com` 的 module-hub 上报地址需在 AWS Secrets Manager 设为 `NW_MODULE_HUB_ENDPOINT=https://nw.inceptionpad.com/api/module-hub/reports`（完整 URL，注意复数 `reports`），与 backend #71 部署同窗口执行；本地 `/Users/worldzhy/src/credentials/nw.inceptionpad.com` 已更正为 `/reports`。若生产当前仍是 `NW_MODULE_HUB_BASE_URL`，需同时换回键名。
- 存量 application 无需回填：旧键名与完整 URL 形态在回退后恰好正确。
- workspace 外 `/Users/worldzhy/src/e2e-deploy/*` 保持的 `MODULE_HUB_ENDPOINT` 与回退后契约一致，无需改动。
- F5（frontend-monitor-sdk `core.ts` 硬编码 `/api/frontend-monitor/reports`）仍为独立待办，不在本次范围。

## ADR-077 落地交付项（2026-11-24）

- 已落地：fewbie-starter `291ae08`（`getRequestConfig` 返回 `timeZone`，`NEXT_TIMEZONE` cookie，缺失/非法回落 UTC）；newbie-modules `b722955`（frontend-monitor 查询边界按瞬时解析）；nightwatch-frontend `0e89978`（`src/lib/datetime.ts`、`DisplayTimezoneSync`、审计/备份时区标注、监控域边界改 ISO）；nightwatch-backend `99b50ae1`（`func.toDate` 数字串按 epoch 毫秒、pvuvip history 同口径、lock 锚到 `b722955`）。
- [x] 浏览器取证（2026-11-24 完成，审计日志部分）：登录后审计日志列头显示「时间 ( Asia/Shanghai )」，首行 `2026年11月24日 14:14:45`；设置页把账号时区改为 `UTC` 后同一行列头变「时间 ( UTC )」、值变 `2026年11月24日 06:14:45`（正好 −8h），改回 `Asia/Shanghai` 后恢复原值。监控查询窗口未做同款视觉对比，原因与残余见下一条（该残余已由 `d5e1a2c` 收口，仍为静态验证）。
- [x] `account.dto.ts` 的 `timezone` 写入口校验（2026-11-24 完成）：newbie-modules `ab04800` 新增 `helpers/timezone.validator.ts`（IANA 形状 + `Intl.DateTimeFormat` 探测，与前端读 `NEXT_TIMEZONE` 同口径），覆盖 `UpdateMeDto` / `CreateUserDto` / `UpdateUserDto` 三个写入口并带 `timezone.validator.test.ts`；nightwatch-backend `897724de` 同步锁到 `ab04800`，顺带把 `modules/session/session.service.ts` 对齐 registry 消除 `apply --check` 漂移。
- [x] notification-center 绝对时间时区（2026-11-24 完成）：fewbie-modules `f285e3b1` 给 `NotificationPresentationConfig` 增加可选 `timeZone` 并透传到 `formatTimestamp` / `RelativeTime` tooltip / 详情面板（缺省仍用运行时区）；nightwatch-frontend `b1523e55` 用 `npx fewbie modules update notification-center` 重装模块并在 `notification-host.tsx` 传 `useTimeZone()`。
- [x] **监控页日界限仍是设备时区（D5 残余）**（2026-11-24 完成，nightwatch-frontend `d5e1a2c`）：11 个文件（`requests` / `requests/detail` / `errors` / `errors/detail` / `pages/list` / `pages/visit` / `resources` / `resources/detail` / `user-traces` / `user-traces/detail` / `user-traces/components/analysis-detail`）改用 `zonedStartOfDay/zonedEndOfDay(..., dt.timeZone)`。CH 端点（`ajax` / `error` / 相邻记录窗口）继续发送 epoch **秒**，Mongo 端点（`analysis` / `pages` / `resource`）发送 ISO-Z；`user-traces` 详情边界先经 `fromServerTime` + `toInstant` 把 CH 墙钟串还原为瞬时。`overview` 及 `top` / `province-chart` 是 `quickHours` 任意瞬时选窗，不涉日历日，保持原样。验证：容器内 `tsc --noEmit` / `npm run lint` / `prettier --check` / `fewbie modules update --check` 全绿。ADR-077 勘误已同步。
  - **2026-11-24 分钟粒度修正（nightwatch-frontend `cf94d82`，round105 收口）**：选时精确到分钟的页面（`errors` / `errors/detail` / `pages/list` / `pages/visit` / `resources` / `resources/detail` / `user-traces`）改用 `zonedWallClockToInstant`，不再被截成日界；`requests` / `requests/detail` / `pages/page` 保持整日。`zonedEndOfDay` 补 999ms。新增 `toIsoBound` / `toEpochSeconds` / `formatWallClock`，页面间交接改存展示时区墙钟串。
  - **2026-11-24 round106 修正（nightwatch-frontend `bbeb343`）**：`custom` 的 picker 是日期粒度（无 `withTime`），上一条把它列进分钟级是误判——按分钟换算会让 `endTime` 落在结束日 00:00，后端 `$lte` 排除整天。已回到整日语义。日界 helper 改为读浏览器本地 parts（`zonedWallClockDayStart/DayEnd`），修掉"浏览器时区在展示时区以东时整日页选错日"；`toInstant` → `parseInstant`、`formatWallClock` → `toDisplayWallClock`。`datetime.test.ts` 的 3 条 `.000` 断言同步为 `.999` 并补跨时区/DST 用例——此前 `npm test` 是红的，而上一条的"验证全绿"未包含单测。验证：`tsc --noEmit` / `npm run lint` / `prettier --check` / `npm test`（201 passed）/ `fewbie modules update --check` 全绿。

## ADR-081 落地交付项（2026-11-26）

> 决策正文见 `.trae/documents/decisions/ADR-081-test-runner-unification-vitest.md`。全生态统一 vitest；推翻 R83-19 的规避性做法。

- [x] **fewbie-starter 迁移** — **done（2026-12-22 审计）**：`7d9cad8 test(template): unify the ecosystem on vitest (ADR-081)`；`vitest.config.mts` 在位、`"test": "vitest run"`、`node:test` 残留 0 处。
- [x] **nightwatch-frontend 跟随** — **done（2026-12-22 审计）**：`7b72edc8 test(shell): run framework tests under vitest and drop the host api-client copies (ADR-081)`；`vitest.config.mts` 已无 `exclude`，测试位于 `src/fewbie/framework/api-client/*.test.ts`，宿主 `src/lib/api-client/*.test.ts` 已删。
- [ ] **crewbie-console-frontend 跟随**：删 `exclude` 与模板残留 `src/smoke.test.ts`（或改写为有效用例）；补 `vitest` 进 devDependencies 与 `npm test` 脚本。该仓不在工作区，随 crewbie 组一起跟踪。
- [ ] **回归门禁**（迁移完成判据）：逐仓迁移前后用例数与断言数一致（命令取证）；四仓 `npm test` / `lint` / `build` 全绿；`fewbie template update --check` 在 nightwatch-frontend 与 crewbie-console-frontend 通过；阴性对照——框架测试改错一个断言，两个宿主 `npm test` 必须同时变红。**2026-12-22 现状**：fewbie-starter 与 nightwatch-frontend 两仓已在各自 CI 内跑 vitest；剩余判据只能在 crewbie 迁移后一次做完。

## Round 108 修复计划（2026-11-26，评审报告 round108）

> 报告：`.trae/documents/reviews/expert-review-2026-11-26-round108-frontend-reuse.md`；台账：`findings.md` Round 108。

### 组一：门禁（方向已定：先修违规再接门禁）

> 2026-11-26 全部完成。执行中修正了两处前提，见每条括注。

- [x] **R108-17**（前置）：`check-primitives.mjs` 跳过 barrel 再导出，只统计声明；两宿从 5 行误报降到 0，并做阴性对照。fewbie-starter `d0befc8`，自测含「barrel 不报 + 真重复仍报红」。
- [x] **R108-04**（先于 R108-03）：三个 account-level 布局换 `SidebarShell`（projects / aws-accounts / jdy）。nightwatch `0e7a3fde`；框架侧补 `min-w-0` 防宽表格顶开整页（fewbie-starter ADR-016、`c427cb3`）。
- [x] **R108-03**：页面契约修复。**实际口径修正**：原报告的 31 行输出含 6 个误报（子组件在上、页面在下的合规页面），同时漏报 6 个页面根为裸元素的真实违规；页面门禁改为按默认导出 body 判定（fewbie-starter ADR-017、`4f58aaf`/`6fe504d`）。修正后 nightwatch 26 个页面、crewbie 8 个页面全部通过（`0e7a3fde`、`6da7247`）；登录 / 回调 / brand 走「路由薄委托 + 视图组件」。
- [x] **R108-01**：两宿 `package.json` 增加 `check:structure`，`ci.yml` 增加步骤；crewbie 另补 `next typegen` + `tsc --noEmit` + `modules apply/update/adapters --check`。nightwatch `0e7a3fde`、crewbie `6da7247`。

### 组二：止血与清扫（方向已定）

> 2026-11-26 全部完成（9/9 条），commit 见各仓 dev 分支。

- [x] **R108-02** — fixed（crewbie `836c951`）：request.ts 改为再导出框架 `apits.ts`，宿主钩子保留，行为零变更。
- [x] **R108-08** — fixed（fewbie-modules `6280c94`）：三份 `Math.max(0, Math.trunc(page ?? 0))` 抽到 console-kit `lib/pagination.ts` → `clampPage()`，两消费模块（audit-query / iam-query）已依赖 console-kit。
- [x] **R108-12** — fixed（fewbie-starter `1b73df3`）：SheetPanel 两行中文注释改英文。
- [x] **R108-13** — fixed（crewbie `836c951`）：`query-keys/admin.ts` → `console.ts`，内容本就是 `consoleKeys`。
- [x] **R108-14** — fixed（crewbie `e8d786a` + 无 commit）：① smoke.test.ts 标题 `fewbie-basic-template` → `crewbie-console smoke`；② 两宿 untracked 空目录 `password-checklist/` 已清理；③ CI 镜像标签实际全用 `@v7` 无 sha256 pin 残留（报告误报，skip）。
- [x] **R108-15** — fixed（nightwatch `0bf7b977`）：12 个组件 `from "cn"` → `from "@/lib/utils"`。
- [x] **R108-16** — fixed（nightwatch `0bf7b977` + `c4211e65`）：① 15 个 `from "cn"` 同 R108-15 已合批；② `cn` 依赖 `^0.5.0` → `^0.5.2`，对齐另外两宿。
- [x] **R108-18** — fixed（fewbie-modules `6280c94`）：4 个模块 `contract.framework` 从 `^1.7.0`/`^1.15.0` → `^1.20.0`（与 fewbie-starter cli 版本对齐）；`account-access` 的 `contract.version: 2.3.0` 是真升级，不强制对齐。

### 组三：能力上收（待拍板，需 ADR）
- [ ] **StateSurface 上收**：抽出布局原语（居中/卡片/撑满高度 + 图标与操作位），`EmptyState` / `ErrorState` / `LoadingState` 成为其预设；`actionPending` 由组合解决。拍板后先出 ADR 再动代码。
- [ ] **R108-05**：`TableShell` 与空状态原语替换宿主手写块（依赖上一条）。
- [ ] **R108-06**：provider-free 相对时间组件上收到框架（模块 `RelativeTime` 依赖 `NotificationPresentationProvider`，不能直接换 import）。
- [ ] **R108-09**：copilot「pathname → route」纯函数形态与未知路由语义写入模块契约（需 ADR）。
- [ ] **R108-07**：`console-iam-host` 端口适配器跨宿主分叉收敛（宿主内抽 mapper 与模块提供端口工厂二选一，后者需 ADR）。

### ADR-092 落地（收敛式部署，方案 A 已定稿）

> 契约阶段已完成（2026-12-17）：ADR-092 改写 D1/D2/D3 与引用并转为「已采纳」；ADR-080 补记写回翼、ADR-006 补记宿主所有的边界、ADR-008 补记完整引用变量。Round 112 的 R112-01/03/05 由 ADR 修订关闭，R112-02/04 转为代码落地项。完整步骤见 ADR-092「落地步骤」，按下列顺序执行。

- [x] **框架（newbie-starter）**：`deploy.sh` 删除位置参数、无参整栈、plan/report、调用写回；`lib.sh` 新增 `write_image_tags` 与 digest 校验；`render-env.sh` 改注完整引用；两份 compose 改 `${BACKEND_IMAGE}` 等四条变量；`deploy/test/` 扩四条键、digest、写回原子性。已落地 2026-12-17（`deploy/test` 两套 bash 用例全绿）。
- [x] **渲染器（devbie）**：`newbie assemble` 的 `compose.modules.yml` 渲染器改用完整引用变量。已落地 2026-12-17（deploy-compose / deploy-plan 用例全绿）。
- [x] **宿主（两仓）**：`environment.yml` 首启种子写四条完整引用；四处 SSM 调用点去服务列表；build-push 补 `id` 取 `outputs.digest` 注入 `<SERVICE>_IMAGE_TAG`（值为 `<repo>@sha256:…`，变量名沿 ADR-080 保留）；通知转 plan/report，诊断读 `deploy-events.jsonl`。已落地 2026-12-17（`deploy-assets.test.ts` 的 wiring 用例改为断言 digest 注入与无参调用）。
- [x] **runbook 去重**：`environment-runbook.md` 的「结构性变更」一节改为指向 ADR-092，操作步骤只留一处。已落地 2026-12-17。
- [x] **宿主 CLI 升版（发布顺序约束）**：`@devbie/newbie-cli` 1.25.0 已发布（渲染器产出 `${BACKEND_IMAGE}`），两宿主 pin 升到 `^1.25.0` 并重装；nightwatch-backend 用新 CLI 跑 `newbie modules apply`（`NEWBIE_MODULES_REF=origin/dev`）后工作树只剩 pin 改动，`compose.modules.yml` 与手工同步版本逐字节一致，`newbie doctor` 0 error。2026-12-17 完成。
- [x] **newbie-starter dev → main**：模板漂移门读 main，PR #85 已合并（main `8177b5bf`），宿主 CI 的 `template update --check` 随之为绿。2026-12-17 完成。
- [x] **staging 代际迁移演练**：按 ADR-092 补记的六步在 staging 完成——旧代 `deploy.sh` 直接发第一次失败于 `invalid reference format`（`deploy.sh:57`），升级脚本与资产、修正私有区两条镜像引用后，以四条 digest 跑无参 `deploy.sh` 收敛成功（写回四条键、plan/report/`deploy-events.jsonl` 齐全、退出码 0），再模拟前端侧单键注入得到 `no service changes`。2026-12-17 完成。
- [x] **prod 代际迁移**：按 ADR-092 补记六步在 prod（`i-04efc5d5a3bcd2fe1`）完成。合并 PR #84（main `99f19e81`）后第一次 `Deploy main` 在 `deploy.sh:57` 失败于 `invalid reference format`（旧代插值 + 完整引用，容器未变）；备份 `/root/pre-adr092-20261217T164320Z`、升脚本、抽资产、修私有区两条镜像引用后，四条 digest 无参收敛退出码 0（写回四键、plan/report/`deploy-events.jsonl` 齐全，`/api/health/live` 200）；再 dispatch `Deploy main` 全绿，写回只动 backend / web-scanner / penetration-runner 三条键，`frontendImageTag` 未被动过。2026-12-17 完成。
- [x] **nightwatch-frontend dev → main（ADR-092 前端半）** — **已合并（2026-12-22 审计）**：PR #64 已合入 `origin/main`（`27e52a4c`）；前端此后只做构建与打标签，生产前端随 backend 的 prod bundle 上线（ADR-098）。

### ADR-093 落地（数据存储归资源，2026-12-19 定稿）

> 方案已定稿并转为 ADR-093（草稿 `designs/datastore-ownership-draft.md` 已删除）。两侧并行：部署侧一个文件、四段同构；代码侧一个来源、一套契约。按 ADR-093「落地步骤」执行。

- [x] **框架（newbie-starter）**：`compose.datastores.yml` 模板初版（postgres + postgres-migrate，宿主存在即不覆盖）；`compose.framework.yml` 移除 postgres；`render-env.sh` 只写 `.env`；脚本固定三层 `-f`。2026-12-19 完成。
- [x] **CLI 与包（devbie）**：`@devbie/newbie-redis|mongo|clickhouse` 1.0.0 与 `@devbie/newbie-cli` 1.26.0 已发布；`compose.modules.yml` 渲染退役；`doctor` 按 `resources[]` 校验包依赖与生成绑定。
- [x] **Registry（newbie-modules）**：mongo / redis / clickhouse 目录已删，`layer: datastore` 退场，admission 条目改写为 `requires.resources`。
- [x] **宿主（nightwatch-backend）**：`compose.datastores.yml` 四段、`src/modules/{redis,mongo,clickhouse}` 删除、三包依赖与 import codemod、CLI pin 升级完成。
- [x] **D5 校验与 D4 收窄**（2026-12-19，ADR-093 补记）：`doctor` 的 env 白名单相等校验（含拒绝 `env_file`）、`deploy.sh` 就绪门后的部署管道键断言、`deploy/test/compose-env.test.sh`；postgres / postgres-migrate / clickhouse-migrate / clickhouse-backup / penetration-runner / frontend 收窄为显式键，前端运行时键改由宿主 framework 块声明。
- [x] **发布落地顺序**：2026-12-19 完成——starter `dev` → main（#87）、`@devbie/newbie-cli` 1.27.0 发布（devbie #196）、宿主 `template update` 与 pin 升级。切换后首次真实发布已发生，postgres 等服务的 env 面重建属预期。

### 本地开发编排（ADR-090 落地后遗留）

- [ ] **crewbie 迁移基线**：`crewbie-control` 未提交 `prisma/migrations/**`，开发覆盖层的 `postgres-migrate` 暂用 `prisma db push`（ADR-036 仅限本地）；基线落地后切回 `migrate deploy`。
- [ ] **crewbie-shell 依赖卷**：`crewbie-control-node_modules` 由 compose 的 API 容器使用，`crewbie-shell` 未挂同一卷，shell 内的依赖操作与容器不一致；重建 shell 时补挂。
- [ ] **crewbie-web 的 API 指针**：`NEXT_PUBLIC_BASE_URL` 本地已改 `3201`，`apits.config.ts` 默认仍是 `127.0.0.1:3000/api-json`，待统一到 dev API 端口（nightwatch 同款默认还在）。
- [ ] **crewbie 数据卷命名**：`crewbie-pgdata` 的显式 `name:` 在 ADR-091 下应去掉（派生为 `crewbie_postgres-data`），需先拷数据到新卷再删旧卷，避免丢本地库。
- [ ] **孤儿卷清理**：`crewbie-web_crewbie-web-node_modules`（早前以 compose 项目名 `crewbie-web` 创建）已无归属，与 `crewbie-web-node_modules` 重复。

### ADR-091 / newbie-cli 1.24.0 收尾

- [ ] **生产网络切换窗口**：两宿主开发栈已迁到 compose 默认网络；生产原为 `<APP_NAME>_nwb`。**2026-12-22 降级**：ADR-092/098 之后实例只按一份 `compose.yml` 收敛、容器已整体重建（staging 实测只剩 `nightwatch_default`），生产大概率同步完成——下一次部署窗口用 `docker network ls` 核对一次即可删除本条。
- [ ] **审计豁免登记**：`npm audit --omit=dev` 在 `@devbie/newbie` 上留 2 个 moderate（`dot-object` → 旧版 `glob`，绝对 ignore 模式在路径含大括号时被绕过）。修复只能把 `dot-object` 降到 0.8.1（major 降级、API 不同），按"依赖 major 默认不做"豁免；该包用于对象路径展开而非文件遍历，不受此缺陷影响。
- [x] **宿主 git 全局代理**：`http.proxy=127.0.0.1:7897` 保留——GitHub 通路依赖 Clash，节点存活是前置条件，不是可移除的负担。故障时按 runbook「网络与代理」一节的顺序诊断（先测节点，不要先怀疑代理配置）。

## @devbie/newbie-mongo 的 mongoose 驱动 CVE（2026-12-19 入账）

- [x] **mongoose 7 → 9** — **done（2026-12-23，本地提交未推送）**：`@devbie/newbie-mongo` 依赖改为 `mongoose@^9.13.6` + `@nestjs/mongoose@^12.0.3`（`mongodb@7.9.1`，两条 critical 消失）；`MongoModelRegistry.getOrCreateModel` 去掉泛型 `connection.model<T>()` 调用（mongoose 9 的该重载会让 `tsc` 堆爆 4 GB，改为无泛型调用后窄化）。消费侧同步：newbie-modules `b6cd59b2` 把 frontend-monitor 迁到 mongoose 9 API（`Model.count` → `countDocuments`、`updateOne({multi:true})` → `updateMany`、`DeleteResult` 改从 mongoose 的 `mongo` 命名空间取、`cron-parser` 4→5 改 `CronExpressionParser.parse`、`newbie.module.json` 依赖改 `cron-parser: 5.x`），nightwatch-backend 用 `NEWBIE_MODULES_PATH` + `NEWBIE_MODULES_REF=HEAD` 重装并把宿主依赖升到 `cron-parser@^5.11.0`。`RELEASE_CHECKLIST.md` 的豁免条目已在同轮移除。**推送时序（未完成）**：先发 `@devbie/newbie-mongo@1.1.0`，再推 newbie-modules `dev`，最后把宿主的 `newbie-modules.json` pin 从本地 sha 改回 registry `origin/dev` 并推宿主——顺序颠倒会让宿主 `modules apply --check` 指向不存在的提交。
- [ ] **mongoose 9 运行时回归**：`npm run build` / `lint` / 单测已过，但 mongo 侧（`countDocuments`、`updateMany`、`toObject` 展开、cron-parser 5 的 `prev()`）尚未在 `nightwatch` 本地栈上做接口级冒烟，下一次重启前后端时补做 pvuvip / site / resource 相关端点验证。

## 发布两段式（ADR-095）后续（2026-12-20 入账；2026-12-21 起以 ADR-098 为口径）

- [x] **nightwatch-frontend 并入同一次发布**（2026-12-21 完成）：`deploy-staging.yml` 只留"校验 sha 在 dev + CI 过 → 构建推 `<sha>` / `staging`"，`deploy.yml` 只留"provenance + staging 门（改读 staging 记录的 `frontendSha`）→ 构建推 `<sha>` / `<PR head>` / `prod`"；两条都删掉 SSM 下发、SSM 等待、健康检查与飞书通知，`staging-verified` 与 `/nightwatch/staging/release` 的唯一写者回到 backend 的 apply。
- [x] **prod 前端镜像抢标签**（2026-12-21 收口）：口径定为"release 解析本环境的镜像 tag（`prod` / `staging`），再用镜像的 tag 集合证明它是期望 commit"——staging 构建打 `<sha>`+`staging`，prod 构建打 `<main sha>`+`<PR head>`+`prod`；backend `38da5f8f` 两条流水线都改为按环境 tag 解析并校验 tag 集合，构建未跑完就发 release 会 fail-closed 并点名镜像实际的构建来源。镜像 tag 用短词、环境身份与 SSM 参数仍用 `production`。
- [x] **引擎镜像注入进 bundle** — **done（2026-12-22 审计）**：`ReleaseFacts.runtimeImages`（`packages/deploy-stack/src/environment.ts`）由 `assembleRelease` 校验 pin，渲染层写 `runtime-images.json`（`render-environment.ts`），`resolveRuntimeImage` 从 bundle 取值；nightwatch-backend 的六条 `runtimeImages:` 与 runner 挂载已在 2026-12-21 落地并经 staging 实测。
- [ ] **平台阶段（ADR-094 B 案，按 ADR-098 口径）**：飞书卡片按钮 → 网关 → `workflow_dispatch`，输入收窄为 `environment` / `releaseId`（`planId`、`sha` 随 ADR-098 退役）。
- [x] **`@devbie/deploy-stack` 1.2.0 与 `@devbie/newbie-cli` 1.30.1 已发版**（2026-12-21）：bundle 契约与 `newbie deploy-stack release` 上架，`latest` 与 tarball 均验证可下载；`newbie-starter` 已锁 1.30.1 + deploy-stack 1.2.0。宿主流水线切换仍待下面的实例侧条目与 nightwatch 条目。
- [x] **实例侧按 ADR-098 待办 3 收窄**（2026-12-21 完成）：`newbie-starter` 的 `deploy.sh` 只剩 `--observe` / `--apply <releaseId>`（取回 bundle 为 apply 第一步），`deployed.json` 加 `container` / `secretDigest` 去掉 `artifacts`，`events.jsonl` 记 `kind`（`apply` / `replay` / `rollback`，R114-08）；桶名走 secret 的 `RELEASE_BUCKET`，实例 `env.config.json` 增必填 `approvalRequired`。契约细节见 ADR-098 更新记录。
- [x] **nightwatch-backend 的 CLI 已升到 `^1.30.1` 并重生成锁**（2026-12-21，`9b2f6e7a`）：随待办 4 的流水线改写一并完成，模板同步带走 `deploy/scripts/*.sh` 的新两动词面。
- [x] **`@devbie/deploy-stack` 1.4.0 与 `@devbie/newbie-cli` 1.31.0 已发版（ADR-100 框架侧）**（2026-12-22）：新增 `imageReferenceFromIndex` / `parseImagePlatform` / `isImageReference` 与 `newbie deploy-stack image-reference`（索引 JSON 走 stdin，参数 `--repository` / `--platform`），渲染层与 `assembleRelease` 拒绝非 `<repository>@sha256:<64 hex>` 的引用；两包 49 + 274 测试全绿，`latest` 与两个 tarball 均验证可下载；`newbie-starter` dev 已锁 CLI 1.31.0 + deploy-stack 1.4.0。**宿主侧（ADR-100 阶段 2–5）同日完成**：nightwatch-backend `6ef68bf7`（两条流水线取索引换算、`Dockerfile` 白名单、`.dockerignore` 兜底），A2/A3/A4 三次实测已取证（文档-only 提交得同一 `releaseId`、apply 判 replay；真实代码改动换摘要并重建）。

## 表化阶段 1 的实例侧落地（2026-12-21 入账，ADR-096 D5/D11）

- [x] **`@devbie/newbie-cli` 模板登记收缩已是既成事实** — **done（2026-12-22）**：原判断「已发布的 1.30.1 / 1.31.0 仍是 41 条」经 1.31.0 tarball 复核不成立（`dist/core/template-update.js` 为 35 条），收缩提交 `954015df` 早于发版提交 `57dc6e19`，因此不需要为清理另发一版。
- [x] **`requires.resources` 的行校验已落地、随下次发版生效** — **done（2026-12-22）**：已发布的 1.31.0 就带新口径（`newbie-starter` 实装 `dist/core/datastore-rows.js`，源码里 `requires.resources is not supported` 的旧告警已不存在）；nightwatch-backend 重装到 1.31.0 后 `npx newbie doctor` 0 error、启动日志零条该告警。
- [x] **`backup.sh` 的 clickhouse 工具容器**（2026-12-21 修复）：改为一律 `docker run --rm --network <clickhouse 所在网络> --env-file <0600 临时文件> altinity/clickhouse-backup:2.8.1`，凭据不进 argv。staging 实测 `clickhouse: success 41.4 MB`，四引擎全绿。
- [x] **prod 主机脚本已刷新**（2026-12-21）：`refresh_host_scripts` 不能自救——旧 `deploy.sh` 里没有它，所以第一台老主机只能靠 `bootstrap.sh` 从 `:<env>` 镜像解包。prod 上直接跑一次 `bootstrap.sh` 后脚本变为新版（`backup.sh` 13094 / `lib.sh` 42020 / `deploy.sh` 9379），随后 `./scripts/backup.sh` 四引擎全绿（`clickhouse 17.7 MB`）。之后每次 apply 自更新。
- [ ] **待查的观测**：prod 上第一次重放 user-data（01:35Z）产出的仍是旧脚本，紧接着手动跑 `bootstrap.sh` 却拿到新版；同一个 tag、同一份 `docker cp` 逻辑。怀疑 ECR tag 传播或 retag 时序，未复现，记录下来以备后续再遇到时对比。
- [x] **僵尸 run `50708836133` 已自行消解**：`Deploy (apply)` prod 派发后长期 `queued` 且没有 job，`cancel` 与 `force-cancel` 都返回 409。后补的 `50710732017` 正常跑完，并发组未被阻塞。2026-12-21 复核该 run 已是 `completed / success`（01:38Z），按原预期以同一 `releaseId` 走成一次幂等 replay（记录为 `kind: replay`），未产生额外变更，无需干预。
- [x] **飞书消息格式**（2026-12-21）：正文改 `printf` 逐行（消除 YAML 缩进串进正文），影响面固定三行、标点统一，发布后用「执行结果」而非复用「影响面」；随 PR #89 进 main，两个环境都生效。
- [x] **nightwatch 发布面迁移（ADR-098 待办 4）后端三条流水线**（2026-12-21，`9b2f6e7a`）：`deploy.yml` / `deploy-staging.yml` / `deploy-apply.yml` 改为 build → `release-facts.mjs` → `newbie deploy-stack release` → 归档 `releases/<releaseId>/` + `source.json` → 预览通知；apply 输入收窄为 `environment` + `releaseId`，成功后写 `/nightwatch/<identity>/release-id` 与 staging 记录（`releaseId` + 两个 sha）。
- [x] **nightwatch 前端两条流水线并入同一次发布**（2026-12-21 完成，见上一条）：两条流水线只剩构建与打标签，生产前端只随 backend 的 prod bundle 上线。
- [x] **栈批次（前置，必须在第一次 apply 之前）文件侧完成**（2026-12-21，nightwatch-backend `09f08ace`）：`deploy/aws/environment.yml` 加 `ReleasesBucket`（90 天生命周期、版本化、输出 `ReleasesBucketName`）+ 实例角色 `s3:ListBucket`/`GetObject` on 该桶 + `ssm:GetParameter` on `/nightwatch/<identity>/release-id`；新增 `Mappings.EnvironmentIdentity`（`prod → production`），`BackupFailureAlarm` 的 Environment 维度改走映射；UserData 的 `env.config.json` 换成脚本要求的五键形态（`appName`/`environment`/`approvalRequired: true`，去掉 `siteDomain`/`acmeEmail`——Caddyfile 已随 bundle 下发），`bootstrap.sh` 去掉 `start.sh`，改为「`deployed.json.releaseId` → 回落 SSM 参数 → 都没有则 exit 0」，apply 失败只告警不失败（否则 create-stack 回滚）。`deploy/aws/shared.yml` 两个 deployer 各加 `release-bundle` 策略（桶 `ListBucket`/`GetObject`/`PutObject` + `ssm:PutParameter` on `release-id`）。`validate-template` 两份均通过，`newbie deploy-stack render --dry-run`（staging）通过。
- [x] **`db-seed` 行的 reporter token 与 §9.4 口径修正** — **done（2026-12-22 审计）**：设计文档已补 §9.6（五个 token 的读者是 `db-seed` 的 `convergeReporter`，三个 `*_ENDPOINT` 在本仓无读者、不补行），`deploy/stack.yml` 的 `db-seed` 行已声明五个 token 并在行内注明理由。
- [x] **栈更新已执行并实测出替换口径**（2026-12-21）：三个栈 `UPDATE_COMPLETE`；`NightwatchInstance` 是**原地更新**（staging `i-056eaa2ebfd32f8d1`、prod `i-04efc5d5a3bcd2fe1` 前后一致），所以 `environment.yml` 注释与设计文档 §9.1"UserData 变更替换实例"的说法已更正。两个发布桶已建（`nightwatch-{staging,prod}-release-067174804713-us-east-1`），两个 deployer 角色的 `release-bundle` 策略已验证。
- [x] **staging user-data 已重放**（2026-12-21，`63debc21` 之后）：首次重放在 `provision.sh` 处失败——`bootstrap.sh` 是独立进程，user-data 外层的 `APP_NAME` 没 export，`provision.sh ""` 直接用法报错；改为从 `deploy.config.json` 读 `appName` 并加缺失校验。二次重放 `Success`，实测盘上 `env.config.json` 已是五键、`scripts/deploy.sh` 为新版（含 `--observe`），旧栈容器全部 healthy。
- [x] **发布面两处真实缺口（首轮 release/apply 暴露）**：
  - 两个 deployer 角色都没有 `ecr:DescribeImages`，`Resolve the frontend image` 的 tag→digest 查询被拒后被 `2>/dev/null || true` 吞成"tag 不存在"（nightwatch-backend `aa9d45c0` + `nightwatch-shared` 栈更新）。
  - caddy 的健康检查 `http://127.0.0.1/healthz` 永远不可能通过：Caddy 对 80 上的 `/healthz` 返回 308 到 `https://127.0.0.1`，容器内没有该地址的证书，于是容器停在 `starting`，`wait_for_services_ready` 必然超时（staging apply 实测）。改为探 admin 端点 `http://127.0.0.1:2019/config/`（证明进程在跑且配置已加载，站点是否可服务由 apply 流水线的公开检查兜底），宿主与模板同改：nightwatch-backend `77e55062`、newbie-starter `adfe1c5`。
- [x] **首轮 release + apply 已在 staging 与 prod 全绿**（2026-12-21）：
  - staging：release `5832fadb…`（backend `77e55062`、frontend `ae31e91`）→ apply 成功，写 `/nightwatch/staging/release-id` 与 `release`，`staging-verified` 置 success；站点 200、`/healthz` ok、`/api/health/live` 200。
  - prod：dev→main PR #88  squash 成 `9b30a962` → `Deploy (prod release)` `releaseId=15ca6b5c…` → SSM 重放 prod user-data → apply 成功；`/nightwatch/production/release-id` 已写，主机 `deployed.json` 记 10 个服务的 digest，`events.jsonl` 一条 `apply`（含 from→to 与批准人 `worldzhy`），8 个容器全 healthy。
  - 顺序教训（已写进 PR 与设计文档）：镜像推到环境 tag → 重放 user-data → apply，反过来会拿五键 `env.config.json` 撞旧 `deploy.sh`。
- [x] **prod secret 曾与 staging 漂移**（2026-12-21 发现并已补）：`newbie secrets check -e production` 报 `PENETRATION_TESTING_{NUCLEI,SQLMAP,SSLYZE,ZAP}_IMAGE` 四键缺失（staging 早就有、值为空串），补成空串后 prod 102 键与 staging 持平。env 键面的核对应当两环境都跑 `secrets check`，不能只看渲染产物的 `env.keys.json`。**2026-12-21 收尾**：这两条与四个 `*_IMAGE` 键随 ADR-099 D5 一并退场，删掉 `PENETRATION_DOCKER_PROXY_IMAGE` 后两环境各 95 键、键集完全相同，`secrets check` 两环境均 64 declared 全在。
- [x] **自监控不做（2026-12-21 决定）**：`HEARTBEAT_ENDPOINT`/`HEARTBEAT_TOKEN`/`NW_BACKEND_MONITOR_*`/`NW_HEALTH_*`/`NW_HEARTBEAT_*` 八键保持空值是终态，不是待办。语义即"本环境不安装 self-observation"：`db-seed` 的 `convergeReporter` 对空 token 撤销对应行，平台侧不出现指向本环境的自监控记录。将来要开启只需给这八键写真值并重跑 `db-seed`，无需改代码。
- [x] **secret 补齐完成**（2026-12-21）：两个环境各加 10 键并写入新版本——`RELEASE_BUCKET`（本环境桶名）、`CLICKHOUSE_DEFAULT_ACCESS_MANAGEMENT=1`、`HEARTBEAT_ENDPOINT`/`HEARTBEAT_TOKEN` 与 `NW_*` 四键（后八项写空值，语义是"保持现状"：集成指引样本本来就是空、seed 对空 token 继续撤销 self-report 行，不自造凭证）。三个无人读的 `*_ENDPOINT` 孤儿键保留未删。核对结果：两环境 `declared=80`、staging `secret=102` / prod `secret=98`，`missing=none`。
- [x] **阻塞项解除：`deploy/stack.yml` 与 secret 的键面已对齐**（2026-12-21）：两环境按渲染产物 `env.keys.json` 实测 `missing=none`，首次 apply 不会再在 `verify_env_keys_complete` 处 fail-closed。
- [x] **本地开发迁出四层 compose**（2026-12-21 完成）：四层已合并为 `nightwatch-backend/deploy/compose.dev.yml`，`devbie/compose/nightwatch.yml` 的 include 只剩一行，四层删除；改动前后 `docker compose config` 逐字节相等（7 个容器不重建、卷名与项目名不变），nightwatch-backend 侧 §4.6 / §9.5 已同步。

## ADR-103 发布变化清单（2026-12-23 入账）

- [x] **框架侧第 1 步已落地**（`fc77937e`，deploy-stack 1.7.0 / newbie-cli 1.34.0）：`ReleaseFacts` 升 v2（`BuiltImage{reference,repository,commit}` / `PulledImage{reference,version}`，只读 `schemaVersion: 2`），新增 `changes.ts`（五类分类、固定顺序、`operation` 推导、`coverage` 计数、`from` 降级），`previewRelease(next, {declaration, facts, previousFacts?}, previous?)` 输出 `changes[]` / `coverage`；CLI 新增 `--built-source`（render 与 release）与 `--previous-source`（release）。deploy-stack 54 + newbie-cli 277 测试全绿。
- [x] **ADR-104 已采纳并落地（快照式清单，2026-12-23）**：`ReleaseChange` 改为 `{kind, subject, before, after}`，每类 side 自带事实（`migration{engine,services}` / `image{version,digest,services}` / `repository{commit,images[]}` / `env{readers}` / `config{field,value}`）；`operation` 退出契约、改为派生；条目判据 = `canonicalJson(before) !== canonicalJson(after)`；消失的产物以 `after: null` 进清单，仓库类摘要随 `images[].digest` 给出；`coverage` 增 `baseline`，`configFields` 改用 compose 键集合（排除 `image`/`environment`/`labels`）并按 ship 后的行统计。deploy-stack 61 + newbie-cli 277 测试全绿。
- [x] **发版与宿主整批落地（2026-12-23）**：deploy-stack 1.8.0 / newbie-cli 1.35.1 已发布（packument、`latest`、tarball 下载三项验过；1.35.0 因依赖仍写 `deploy-stack ^1.6.0` 标 deprecated，指向 1.35.1）；nightwatch-backend `dc1ecbf8` 落地 v2 事实、`--built-source` / `--previous-source`、侧挂 `facts`/`builds`/`changes`/`coverage`、apply 按编号回显、`recreated` 带 `cause`、runbook §1.8；宿主与 newbie-starter 的 pin 均为 `^1.35.1`，`check:template-deps` 无漂移。**实现中发现的契约坑**：侧挂 `facts` 必须是 CLI 归一化后的形状（built 条目带 `repository` / `commit`），归档原始 `release-facts.json` 会让下一份发布的 `before` 恒为 `null`——已在归档步做 join。

## ADR-105 全链路自证（2026-12-24，临时资源已清理）

- [x] **nightwatch 侧同步收紧 SSM target** — **done（2026-12-24，nightwatch-backend `7da331d3`）**：`deploy/aws/environment.yml` 给实例补 `App=<AppName>`（两栈 `UPDATE_COMPLETE`，实例原地更新、id 未变）、`shared.yml` 两个 deployer 角色的 `ssm:SendCommand` 条件补 `ssm:ResourceTag/App`、`release.yml` / `deploy-apply.yml` 三处 target 改双谓词。**过程中发现并修正一处真缺陷**：重复 `--targets` 不是 AND——CLI 把两次出现合并成一个 target（后者 key 覆盖前者），只剩最后一个谓词；正确写法是同一个 `--targets` 带两个 `Key=…,Values=…`（或 JSON 数组）。ADR-105 补记与证据已同步更正，模板 `deploy.yml` 同款修正（newbie-starter `88ea33e`），三仓 `format:check` 绿、run 块 `bash -n` 绿、两环境双谓词探测各命中 1 台。
- [ ] **模板缺 host 引导入口 → ADR-106（已落地，待自证）**：virgin host 上没有 `/opt/<app>/scripts/deploy.sh` 与 `env.config.json`，模板不发行任何等价入口。**已落地（2026-12-24）**：`newbie-starter` 新增 `deploy/host/install-host.sh`（零参数，身份只取实例 `App` / `Environment` tag → 读 `host-scripts` 参数 → 校验 sha256 → 落脚本与身份文件 → `exec deploy.sh --apply`，不建基础设施），`deploy.yml` 的 `no scripts/deploy.sh` 守卫换成"checkout + 投递引导脚本"，README/注释/`ci.yml` 语法门同步；`@devbie/newbie-cli` 1.37.0 登记该文件（受管文件 37 → 38），模板锁 `^1.37.0` 且 `check:template` 绿。**剩余**：D5 五条自证（virgin 实例上走一次真实批准后的 apply、预写文件不被覆盖、tag 与文件冲突时拒绝），取证后写进 ADR。
- [ ] **私有仓库的 registry 凭证路径 → ADR-107（已落地，待自证）**：`lib.sh` 的 `ecr_login` 只认 `.dkr.ecr.`，私有 GHCR 没有任何凭证入口。**已落地（2026-12-24）**：`ecr_login` → `registry_login`（ECR / `DOCKER_AUTH_CONFIG` / 静态键对 / 匿名 / 半个键 fail-closed 五条分派），`deploy.sh` 调用点与拉取失败提示同步，`install-host.sh` 增加"只给一个键即拒绝"的自检，新增 `deploy/test/registry-login.test.sh`（19 条断言）并接进 `test:deploy`，README 补「Private images」段。**剩余**：D5 四条自证（私有仓库临时环境跑一次 `--apply`，含 `docker pull` 成功与缺键报错原文），与 ADR-106 的自证合并执行。
- [ ] **GHCR 一次性产物**：`ghcr.io/worldzhy/newbie-starter/backend`（tag `0ba8acb3…`）需在有 `delete:packages` scope 的凭据下删除；现有两条 PAT 都只有 `repo`/`workflow`/`read:user`。

## ADR-108 落地尾巴（2026-12-25）

- [x] **`@devbie/newbie` 发布 1.23.0** — done（2026-12-25，devbie `d7b94b95`）：clean build + 70 测试全绿 + `npm audit --omit=dev --workspaces` 0 漏洞；`npm publish --tag latest --access public` 成功，`latest` 约 +3 分钟指向 1.23.0、`.tgz` 约 +6 分钟 200 且 `dist/newbie-factory.js` 含 `NW_*` 双读；compatibility matrix 已更新，newbie-starter / nightwatch-backend 的 pin 与 lock 已升 `^1.23.0`。
- [x] **fewbie-starter / newbie-starter 模板改动经 dev→main PR 合并** — done（2026-12-25）：fewbie-starter PR #82（`NW_HEARTBEAT_*` 双读 + 测试 + `.env.example` + `.fewbie/framework.json` 基线，合并 `edc127a9b6`）与 newbie-starter PR #112（`@devbie/newbie ^1.23.0` + `.env.example`，合并 `3d00168563`）已合并；nightwatch-frontend 与 nightwatch-backend 已跑 `template update` 承接，`check:template-deps -w @devbie/newbie-cli` 输出 `No drift`。
- [ ] **ADR-108 D1 部署期拉取注入与 `newbie secrets export-env` 回退命令**：等被监控应用部署链（ADR-038 一键部署）启动时实现。

## backend-monitor 采集补齐后续（2026-12-26，ADR-097 之外）

- [ ] **SDK 异常覆盖补到守卫/中间件阶段**：Nest 拦截器只看到守卫之后的异常，401/403/429、body 解析失败、未匹配路由的 404 会绕过 `tap({ error })`（只有请求行、没有错误行）。可换全局异常过滤器并只上报非 4xx 异常，避免鉴权噪声刷屏。
- [ ] **未匹配路由的 `route` 归一化**：404 请求行 `route` 为空，聚合只能落回带具体 id 的 `path`；可对未匹配路径做 UUID/数字段掩码后再入 `route`。
