# ADR-094: 发布变更方案契约与 plan / approve / apply 三个动作

状态：被 ADR-098 取代（2026-12-21，发布方案契约整体废弃）
Superseded by: ADR-098（2026-12-21，全文被取代：方案不再是执行依据，批准对象改为 `releaseId`；本文件保留为历史与取证记录，正文不删）
日期：2026-12-19

## 背景

发布的影响面现在算得出来，但只写进执行后的日志：`deploy-events.jsonl` 的 `plan` / `report` 是"已经发生了什么"，没有任何东西在发布动作**之前**说明"这次会换哪些引用、会重建哪些容器、会跑哪些迁移、哪些服务会拿到新 env 键"。ADR-092 给了无参整栈收敛，ADR-093 把 env 面收窄到每个服务，但两者都没有产出人可读的变更方案。

要决定的是：这份方案以什么形态存在、由谁生成、批准是什么、执行如何被约束。必须先定契约，因为 nightwatch 之后还会有其他宿主（crewbie、knowbie），若先做某个仓库或某个服务的私有实现，契约会被第一个宿主的特例污染。

## 候选方案

- **A. 什么都不做**：继续靠 `deploy-events.jsonl` 事后判断，发布过程零可见性。
- **B. 新建独立发布平台，由平台持凭证并执行部署**：平台向各项目下发命令，项目侧退化为被调度者。
- **C. 契约与三个动作进 `newbie-starter` 的 deploy assets，平台将来只消费契约**。

决定性理由不是改动规模，而是**平台故障时谁还能发布**：B 把可用性、凭证、审计三面耦合进一个尚未定稿的服务，平台宕机即所有项目失去发布能力，且平台凭证天然拥有改动全部项目的能力；C 让执行永远留在项目自身的 `deploy.sh` 与 CI 里，平台退化为观察者与信号源——平台挂了只是"看不到、批不了"，不会让任何已发布项目失去收敛能力。

## 决策

### 1. 方案即契约：内容寻址、不可变

`planId = sha256(canonical plan JSON)`，规范化为键排序、无多余空白、UTF-8。方案落在安装根：`release-notes/<planId>.json`。任何一方都能重算 `planId` 校验内容，因此"批准的"与"执行的"不可能是两份不同的东西。

字段（`schemaVersion: 1`）：

| 字段 | 含义 |
| --- | --- |
| `createdAt` / `expiresAt` | 方案有效期；过期即作废 |
| `images[]` | `{service, from, to}`，只记完整镜像引用（digest），不记提交 |
| `services[]` | `{service, action}`，compose 模型比较的结果 |
| `migrations` | `{postgres: ["<迁移名>"], clickhouse: ["<版本>"]}` |
| `env[]` | `{key, services: []}`，键名与它将进入的服务，不含值 |

### 2. 三个动作

- **`deploy.sh --plan`**：只算不执行，成功则写方案文件并输出 `planId`。任何解析或查询失败即失败——不允许降级成"空计划"，因为方案会被当作判断依据。
- **批准是一个外部信号，不是一条命令**。契约只规定：`--apply` 必须携带 `planId` 与可验证的批准凭据，不规定批准通道由谁提供。今天的通道是受控调用者触发 GitHub `workflow_dispatch`，卡片与 dispatch 之间的桥接属于平台阶段，不进模板。
- **`deploy.sh --apply <planId>`**：执行前逐项校验，任一不满足即拒绝并返回非零退出码，不写事件日志（拒绝不是一次发布）：
  1. 方案文件存在；
  2. `now < expiresAt`；
  3. 该 `planId` 从未执行过（`deploy-events.jsonl` 中无对应记录）；
  4. 当前 `deploy.config.json` 与各服务 compose 模型仍与方案生成时一致——防止"批的是 A，执行时已变成 B"。

### 3. 唯一执行者与审计

只有 `deploy.sh` 写 `deploy-events.jsonl`（ADR-092 D2 不变）。`--apply` 的记录增加 `approval: {by, at, ref}`；无 `approval` 表示该环境不需要审批。是否审批由 `env.config.json` 的 `approvalRequired` 决定（staging `false`、prod `true`），代码里没有环境分支。

### 4. 方案不含代码变更

发布者要判断的是"这次会动到什么"，不是"合了哪些提交"。镜像 digest 已是可追溯的技术锚点；提交列表属于 CI 的 run summary，不进方案。

### 5. 三类事实的来源必须准确

- **迁移待应用**：新镜像内的 `prisma/migrations/` 与 `clickhouse-migrations/V*.sql`，对比库内 `_prisma_migrations` 与 `_clickhouse_schema_migrations`。不是比较两个仓库的目录——实例上跑的是镜像内容，仓库可能领先或落后；PG 的 checksum 还能发现"已应用但内容变了"。
- **env 键 × 服务**：Secrets Manager 的键集 × 各服务在 compose 里的声明映射。只比较 `.env` 的键集合会失真，因为 ADR-093 之后每个服务只拿自己的子集。
- **容器重建范围**：compose 模型比较。不再从 `compose --dry-run` 的人类可读输出里抓 action（该实现会把解析失败吞成空数组）。

## 跨宿主 / 演进检验

- 契约允许出现的名词只有四类：镜像引用、服务、迁移、env 键。宿主私有服务（如 `web-scanner`、`penetration-runner`）只作为 `services[]` 的一个值出现，不进入 schema，也不得让 schema 出现宿主词汇。
- 换一个宿主消费：只要其 deploy assets 来自同一模板，方案文件与 `--apply` 校验无需改动即可成立。
- 与 ADR-092 / ADR-093 的关系：`--apply` 是"带方案的收敛"，复用两者的收敛逻辑与 env 面模型，不推翻任一决策；无参 `deploy.sh` 保持可用，方案模式是新增而非替换。
- 平台阶段：平台只读 `release-notes/` 与 `deploy-events.jsonl`，产出批准信号；不持云凭证、不下发 SSM。届时它消费的正是本 ADR 定义的契约，项目侧无需重写。

## 影响

- `newbie-starter`：`deploy.sh` 增 `--plan` / `--apply`；方案计算从 dry-run 文本解析改为 compose 模型比较且失败即失败；新增 `release-notes/` 与 schema 说明；`deploy/test` 增三条行为测试（计划生成、拒绝过期、拒绝状态漂移）。
- 宿主：`env.config.json` 增 `approvalRequired`；runbook 增"如何看方案、如何执行 apply"一节。
- 未定/待落地：卡片回调网关（平台阶段）；服务账号调用 `workflow_dispatch` 的权限需实测；staging 是否也出方案（建议出、不阻塞）需拍板；`approvalRequired` 的默认值需拍板。

## 落地记录（2026-12-19）

- `newbie-starter`：`deploy/scripts/lib.sh` 新增方案计算（compose 模型哈希比较、镜像内迁移 vs 库内历史、secret 键 × 各服务 env 面）、`planId` 内容寻址、过期/重放/状态漂移/审批校验；`deploy.sh` 新增 `--plan` / `--apply <planId>`，无参整栈收敛保持；`deploy/test/release-plan.test.sh` 覆盖计划生成、过期拒绝、状态漂移、重放与审批。
- 拍板项：`env.config.json:approvalRequired` 缺省 `true`（fail closed，未声明即要求审批；无需审批的宿主必须显式写 `false`，staging 如此，prod 保持 `true`）；方案有效期默认 1 小时，`DEPLOY_PLAN_TTL_SECONDS` 可调；staging 与 prod 走同一命令，是否由流水线调用属宿主编排。
- 平台阶段未启动：卡片回调网关与 `workflow_dispatch` 的桥接不在模板内；服务账号调用 `workflow_dispatch` 的权限仍待实测。
- 无参收敛仍可自愈：它的 plan 只写事件日志，数据库未运行时迁移事实记为空并告警，不让"读不到"阻塞恢复；`--plan` / `--apply` 保持严格失败，因为那份方案会被当作批准依据。

## 取证（2026-12-19，staging `i-056eaa2ebfd32f8d1`）

链路：`newbie-starter` dev → main（PR #89，main `1a4f3bb`）→ `nightwatch-backend` dev 同步模板脚本 `8f22df79` + framework 块空行修正 `40d00fcd`（CI `verify` 绿）→ `Deploy (staging)` run 50512612703（sha `40d00fcd`）成功，主机 `scripts/` 由镜像 `extract_deploy_assets` 刷新为 `deploy.sh` sha256 `b5499e8e…`（含 `--plan` / `--apply`）。

前置修正（staging 侧，均与 ADR-094 实现无关）：secret 补 chat-binding 声明却缺失的 `SLACK_API_URL`（空值）与 `CHAT_ACCOUNT_CREDENTIAL_KEY`（随机 hex 48 位）；再从 secret 删除孤儿键 `APP_NAME`、`AWS_REGION`（见下"发现 1"）。

| 步骤 | 触发 | 结果 |
| --- | --- | --- |
| 方案 | `scripts/deploy.sh --plan` | `planId 0b64d98a…`（expires +1h）；文件字节 sha256 == `planId` == `jq -S -c` 复算值；`images` 空、`services` 仅 3 个 one-shot `run`、`migrations` 空、`env` 91 键且无"无服务读取"的键 |
| 缺省审批 | `--apply 0b64d98a…`（`env.config.json` 未声明 `approvalRequired`，未带凭据） | rc=1，`ERROR: this environment requires approval: set DEPLOY_APPROVED_BY and DEPLOY_APPROVAL_REF for --apply`；`deploy-events.jsonl` 无该 `planId`；容器 `CreatedAt` 不变 |
| 规范化边界 | 同文件尾追加空格后再 apply | 仍视为同一方案（`planId` 哈希的是规范化内容），落到审批门；说明"内容寻址"防的是内容改动，不是字节改动 |
| 篡改 | `jq '.env[0].services = []'` 改写后 apply | rc=1，`does not match id …; the file was modified after approval`；0 条事件 |
| 过期 | `DEPLOY_PLAN_TTL_SECONDS=1` 生成 `ddba5643…`（+1s），3 秒后 apply | rc=1，`expired at 2026-12-19T16:53:30Z`；0 条事件 |
| 审批通过 | `DEPLOY_APPROVED_BY=worldzhy DEPLOY_APPROVAL_REF=<run 50512612703>` 执行 `503340f8…` | rc=0；事件 `planId=503340f8…`、`approval:{by:"worldzhy",at:"2026-12-19T17:00:04Z",ref:…}`、`report` 5 项（backend / clickhouse-migrate / db-seed / postgres / postgres-migrate 重建，来源是 secret 清理后的 `.env` 变化），就绪门通过 |
| 免审批环境 | `env.config.json` 写 `"approvalRequired": false` 后执行 `1113be48…` | rc=0；事件无 `approval` 字段，`report` 为空（`no service changes`） |
| 重放 | 再次 apply `1113be48…` | rc=1，`was already executed; generate a new plan with --plan`；事件数不变 |
| 状态漂移 | 生成 `052eba42…` 后 `docker stop nightwatch-web-scanner-1` 再 apply | rc=1，`no longer matches the current deploy state (changed: "services" )`；0 条事件 |
| 漂移恢复 | `docker start` 后同一 `052eba42…` | rc=0，`no service changes`——拒绝只针对"批的不是现在"，恢复静态后方案仍有效 |
| 收口 | — | `https://staging.nw.inceptionpad.com/api/health/live` 200；`deploy-events.jsonl` 12 行；`release-notes/` 5 份方案；`env.config.json:approvalRequired=false` 落盘 |

发现与处置：

1. **部署管道键从 secret 漏进容器（阻塞级，已修 staging）**：第一次带审批的 apply 在就绪门失败——`deployment plumbing reached the container env (ADR-093 D4): backend:APP_NAME backend:AWS_REGION … postgres:APP_NAME …`。成因不是 `--apply`：`render-env.sh` 只把 **secret 的键**写进 `.env`，而 staging secret 里长期带着孤儿键 `APP_NAME`、`AWS_REGION`，`env_file: ./.env` 的服务（backend、postgres、三个 one-shot）随即把它们带进容器。删掉这两个键（91 → 89 键）后同一方案链通过。**prod `nightwatch/prod/env` 同样带这两个键（89 键）**：新脚本就位后第一次 prod 发布会卡在同一道门，属发布前置而非本契约缺陷。
2. **方案的服务面以实例当前 `.env` 为模型**：`503340f8…` 生成时 `.env` 还是上一代渲染（91 键），故 `services` 未预告 env 引起的重建；apply 内重新渲染 `.env` 后实际重建 5 个服务并写进 `report`。方案对 secret 键集是准的（89 键），"重新渲染会改哪些容器"要到 `report` 才可见——这是 D5「容器重建范围 = compose 模型比较」的既有边界，未改契约。
3. **失败陷阱的恢复提示与失败原因无关（2026-12-20 已修）**：审批拒绝、方案过期、篡改、漂移都会打印 Prisma 迁移恢复四步，并因 ERR 陷阱在命令替换的子 shell 与其父 shell 各触发一次而重复整屏，排障时误导。改为：报告按运行期标记文件（`$TMPDIR/deploy-failure-$$`，子 shell 与父 shell 共享 pid）只打印一次，Prisma 恢复四步只在 `postgres-migrate` one-shot 真正失败时打印。回归测试 `deploy/test/failure-report.test.sh` 覆盖"命令替换内失败只报一次"与"非迁移失败不打恢复步骤"。
4. **漂移错误里的字段名带引号（2026-12-20 已修）**：`changed: "services"` 应为 `changed: services`，原因是 jq 未加 `-r`；改为 `plan_changed_fields`（lib.sh，纯 jq 拼接），由 `deploy/test/release-plan.test.sh` 断言无引号。

## 补记 B（2026-12-19）：通知只发摘要，方案全量落盘

- **问题**：宿主通知步把 SSM 输出里 `=== deploy plan ===` 到 `=== deploy end ===` 整块转发到飞书。方案里 `env` 组是"一个键一行 × 读取它的服务"，staging 实测 89 行，成功消息近百行、约 8–10 KB，把真正要判读的镜像、重建服务、待应用迁移三类事实埋掉；失败时还挤占失败环节与诊断尾部。
- **决定**：`deploy.sh` 在 `=== deploy report ===` 之后输出 `=== deploy summary ===` 加**一行** JSON：`{planId, images, recreated[], migrations{postgres,clickhouse}, envKeys}`。宿主通知只转发这一行（拼成一句中文摘要），完整 plan/report 仍在 SSM 输出与 `deploy-events.jsonl`，方案文件仍在 `release-notes/<planId>.json`。
- **边界**：这是通知格式化，不改方案契约与批准语义；旧脚本（无该行）或通知取不到该行时，消息自动省略"影响面"，不报错。
- **宿主实现**：`nightwatch-backend` / `nightwatch-frontend` 各自的 `deploy.yml`、`deploy-staging.yml` 用 `sed -n '/^=== deploy summary ===$/,$p' | sed -n '2p'` 取行后由 jq 渲染，不再取 plan 区间。

## 补记 C（2026-12-20）：方案的模型按重渲染后的 `.env` 计算

- **问题**：D5 把"容器重建范围"定义为 compose 模型比较，而模型当时以实例上**上一代**渲染的 `.env` 为输入。`--apply` 自己会先从 secret 重渲染 `.env`，于是"批准时 `services` 为空、执行时重建 5 个容器"这种偏差只能到 `report` 才看见（发现 2）。批准依据与执行内容因此可以不一致。
- **决定**：`.env` 是 secret 的渲染缓存，不是事实来源。`--plan` 与 `--apply` 在计算模型前都先按 secret 重渲染 `.env`（`lib.sh:render_env_file`，与 `render-env.sh` 共用同一处 transform，secret 每次运行只读一次），再比较服务哈希。由此：
  - 计划与执行看到的是同一份模型，`--plan` 与 `--apply` 不再各自用不同代际的 `.env`；
  - 方案里的 `services[]` 与 `report` 对齐（机理见下面的更正）。
- **边界**：`--plan` 因此会重写 `.env` 这一个派生文件（权限 600，内容只来自 secret，`mktemp` + `mv` 原子替换，渲染失败时旧文件不变），但仍不拉取新镜像之外不改动任何容器、镜像、数据库或事件日志；被拒绝的 `--apply`（过期、篡改、重放、无审批）在渲染之前退出，不触碰 `.env`。无参收敛不变：它本就在重渲染之后计算方案。
- **更正（2026-12-20，评审 R113-02/R113-04）**：本补记初版声称"渲染后 `compose config --hash` 就会反映 env 变化"，实测不成立——`config --hash` 哈希的是 **env_file 解析之前**的定义，而容器 label `com.docker.compose.config-hash` 携带解析后的值，二者对 `env_file: ./.env` 的服务恒不相等（compose 2.40 实测：`model=2ff46bcd…` vs `label=b9a1de…`）。初版的后果是方案对这类服务**恒报 `recreate`**（与 secret 内容无关），而"仅 secret 值变化"仍检测不到。更正后的口径：哈希在**内联了解析后 `environment` 的模型**上计算（`lib.sh:env_normalized_overlay`：`env_file: !reset []` + 显式 `environment`，`!reset` 需 compose ≥ 2.24，与 profile 门同底），使模型哈希与容器 label 成为同一个事实。实测：未变时两者相等；只改 `.env` 值时，读该文件的服务哈希变化、不读的服务不变。因此 env 键/值变化都会落入 `services[]`，批准后发生变化也会以漂移被拒。
- **取证**：`deploy/test/release-plan.test.sh` 断言 render 的形态（KEY=VALUE、换行转义、600、umask 还原）、overlay 的形态（每个服务 `env_file: !reset []`、只对有 env 的服务内联、值经 `@json` 做 YAML 安全引用），以及"secret 读取失败即中止、`.env` 字节不变"；`env_normalized_overlay` 的等价性由 2026-12-20 的 compose 2.40 对拍（模型哈希 vs 容器 label）取证，`compose-env.test.sh` 覆盖"只改 backend 读的 app key 只让 backend 的解析模型变化"这一前提。
- **staging 验收（2026-12-20，实例 `i-056eaa2ebfd32f8d1`，compose v5.8.1）**：`deploy.sh --plan` 输出的 `services` 只含 `clickhouse-migrate` / `db-seed` / `postgres-migrate` 三个 one-shot 的 `run`，不再恒列 `backend` / `postgres` 的 `recreate`（新脚本经 `Deploy (staging)` run 落到主机后取证）。同一主机用一个临时 compose 项目对拍更正后的口径：`env_file` 服务的模型哈希与容器 label 相等（`4a2cfdc4…`），把 `.env` 的值改掉后该服务哈希变为 `357c9da4…`、不读 `env_file` 的服务哈希不变；临时项目已销毁。未为取证改动 staging secret。