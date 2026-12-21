# ADR-095: 发布审批由两段式 workflow_dispatch 承担

状态：已采纳（2026-12-20 用户拍板：不升级 GitHub 付费计划，用 plan / apply 两段 dispatch 当"确认"）；批准对象（`planId` → `releaseId`）、D4 的 `.sha` 配对、D5 的 6 小时方案有效期、D7 的破窗无参收敛由 ADR-098 取代（2026-12-21），两段式派发形态继续生效
日期：2026-12-20

## 背景

2026-12-20 用户问："刚刚发布 staging 为什么没有提前向飞书发送部署计划等我确认？"这不是漏发通知，而是链路里根本没有"事前方案"这一环：

- 两条流水线都只调**无参** `deploy.sh`（整栈收敛，ADR-092 D1）。`deploy-staging.yml` 与 `deploy.yml` 的 SSM 步骤都把三个 digest 注入后直接跑收敛，`--plan` / `--apply` 只被手工 SSM 用过。
- 飞书那步是 `if: always()` 的**事后结果通知**，取的是 `=== deploy summary ===`（收敛跑完才打印）。它回答"已经发生了什么"，不回答"将要发生什么"。
- 审批门 `release_plan_approval` 只在 `--apply` 分支被调用（`deploy.sh:203-205`），无参收敛不校验 `approvalRequired`。staging 的 `env.config.json` 于是被写成 `approvalRequired: false`，prod 是 `true` 但同样不被收敛路径校验——两个环境的审批都是空转。

ADR-094 定好了方案契约（内容寻址的 `planId`、单次执行、过期/漂移/重放校验、`approval:{by,at,ref}`），缺的是**谁把方案送到人眼前、谁的动作用作批准凭据**。本 ADR 只定这一层编排。

## 候选方案

- **A. GitHub Environments 的 required reviewers（原生审批）**：让 GitHub 自己拦住 job、等人点 Approve。
- **B. 自建卡片回调网关（ADR-094 的平台阶段）**：飞书卡片按钮 → 网关 → `workflow_dispatch`。
- **C. 两段式 `workflow_dispatch`**：plan 段自动算并通知，apply 段由人在 Actions 页面手动触发并填入 `planId`。

## 取证：A 不可用（2026-12-20）

- `worldzhy/nightwatch-backend` 是私仓，账号计划为 `free`；`production` / `staging` 两个环境的 `protection_rules` 均为空。
- `PUT /repos/{repo}/environments/production` 携带 `reviewers` 规则返回 422：
  `Failed to create the environment protection rule. Please ensure the billing plan supports the required reviewers protection rule.`
- 为此建的探针环境 `protection-probe` 已 DELETE，环境数回到 2。
- 结论：原生审批要升级计划；B 属于平台阶段（需凭证、需网关、当前不存在）。选 C。

## 决策

### 1. 三段流水线，plan 与 apply 分离

| Workflow | 触发 | 职责 |
| --- | --- | --- |
| `Deploy (staging plan)` | `workflow_dispatch`（输入 `sha`） | 构建推送镜像 → 主机 `deploy.sh --plan` → 主机记 `release-notes/<planId>.sha` → 飞书发方案摘要 |
| `Deploy`（prod plan） | `push` 到 `main` | 同上，另加 provenance 与 staging 门 |
| `Deploy (apply)` | `workflow_dispatch`（输入 `environment` / `planId` / `sha`） | 主机 `deploy.sh --apply <planId>` → 健康检查 → staging 记录与 Verified 状态 → 飞书发结果 |

plan 段**不再收敛**：不创建/重建容器、不写 `/nightwatch/<env>/release`、不置 `staging-verified`。它唯一的写副作用是主机上的 `release-notes/<planId>.json` 与其 `.sha` 记录、重渲染的 `.env`，以及拉下来的 backend 镜像。

### 2. 为什么 plan 段仍然要构建并推送镜像

方案里的 `images[].to` 是完整 digest 引用（ADR-094 D1/D5），digest 必须先在 ECR 里存在，否则 `--plan` 无法引用它、`--apply` 也无从拉取。因此"构建推送"属于 plan 段；审批决定的是**是否让这些镜像上主机**，而不是是否构建。

### 3. apply 的批准凭据来自 GitHub 自己

`--apply` 的注入固定为：

- `DEPLOY_APPROVED_BY=${{ github.actor }}`——触发 apply run 的人；
- `DEPLOY_APPROVAL_REF=<run url>`——这次 run 的地址。

两者由 GitHub 生成、写进 `deploy-events.jsonl` 的 `approval:{by,at,ref}`。脚本侧仍逐项校验方案文件哈希、过期、重放、以及"批准的与现在的部署状态是否一致"（ADR-094 D2），批准不是绕过校验的口令。

### 4. 提交记录与方案绑在主机上

ADR-094 D4 规定方案不含代码变更，方案文件里没有提交号。若 apply 只收 `planId + sha` 两个自由输入，操作员填错 sha 就会让 `staging-verified` 标在一个从未在 staging 跑过的提交上——正好放走这道门要拦的东西。

因此 plan 在写完 `release-notes/<planId>.json` 之后，紧邻写一个 `release-notes/<planId>.sha`（一行 40 位提交号）。apply 的远程脚本在调用 `--apply` 之前校验：该文件存在，且内容等于输入里的 `sha`，否则拒绝执行。

放在主机而不是 runner 侧参数（初版曾用 SSM 参数 `/nightwatch/<env>/release-plan`）有两个理由：

- **权限最小**：staging / prod 部署角色的 IAM 只授权了 `parameter/<app>/<env>/release` 这一条（ADR-082 的发布记录），新增参数要改 CloudFormation 栈。记录写在主机上不需要任何新授权。
- **校验点与执行点同侧**：绑定由真正执行 `--apply` 的脚本检查，runner 只能决定"提交哪个 planId"和"声称哪个提交"，不能让它俩不一致。

副作用：任意未过期的方案都可被 apply（不再"只有最近一次"），边界仍由 6 小时有效期、单次执行（事件日志）与漂移校验共同承担。

### 5. 方案有效期 6 小时

plan 段传 `DEPLOY_PLAN_TTL_SECONDS=21600`。ADR-094 的默认 1 小时对"人读通知再决定"的链路偏短；放宽有效期不会放宽安全性，因为 `--apply` 的漂移校验比较的是**批准时的方案体与执行时的现场**，过期与否只影响"多久之后必须重新算"。过期、漂移、重放三种拒绝都是 fail closed。

### 6. 门的位置：provenance 与 staging 门留在 plan 段

- prod plan 段保留现有两道门：`main` 提交必须是 `dev` / `hotfix/*` 合并结果且该 PR head 的 CI 成功；PR head 必须有 `staging-verified` 且 `/nightwatch/staging/release` 仍指向它。
- apply 段**不重复**跑这两道门。理由：apply 执行的是已批准的内容，重复跑会让"staging 后来被另一个提交替换"阻塞一个已经被人批准的发布；而"批准"本身就是一次有意的判断。apply 段保留的是与执行正确性直接相关的校验（输入形态、主机侧 planId↔提交配对、脚本侧哈希/过期/重放/漂移、健康检查）。

### 7. staging 也要审批

`env.config.json` 的 `approvalRequired` 在 staging 由 `false` 改为 `true`。README/runbook 里"staging 免审批"的口径随之作废。无参 `deploy.sh` 仍是**破窗收敛**路径（主机上没有脚本入口之外的审批门），runbook 明确写"应急才用、用完补记录"。

### 8. 飞书只发摘要，且必须带"怎么批准"

消息体沿用 ADR-094 补记 B 的口径（全量方案约 90 行，会埋掉要判断的三类事实）：

- 标题区分"待确认"与"已执行"；
- 正文：提交、planId（**全量**，apply 要输入）、镜像变更数、将重建/将运行的服务、待应用迁移、env 键数、方案过期时间、plan run 链接；
- 最后一行写清批准动作：`Actions → Deploy (apply) → Run workflow`，`environment` 选当前环境、`planId` 填上面那串、`sha` 填提交。
- 全量方案同时作为 run artifact 上传，并在主机 `release-notes/<planId>.json` 与 SSM 输出里留存。

### 9. 与 ADR-094 的关系

本 ADR 不新增脚本能力，也不改方案 schema：`deploy.sh --plan` / `--apply` 的行为、`planId` 内容寻址、`deploy-events.jsonl` 的写入者都保持 ADR-094 原样。模板（`newbie-starter`）无改动；改的只是宿主自己的编排。

## 跨宿主 / 演进检验

- plan 的 `.sha` 记录与消息文案属于宿主编排，允许带环境名（`staging` / `prod`），因为环境概念本来就由宿主的 SSM 目标标签承担；方案 schema 里仍然没有环境词汇。
- 换一个宿主：照抄三个 workflow、把 SSM 目标标签与站点域名换掉即可；批准凭据仍是 `github.actor` + run url，脚本侧无需改动。
- 平台阶段（ADR-094 的 B 案）落地时，网关只需替人调 `workflow_dispatch` 并带上同一组输入，`.sha` 配对与校验链不变。

## 影响

- `nightwatch-backend`：`deploy-staging.yml` 改 plan 段；`deploy.yml` 改 plan 段；新增 `deploy-apply.yml`。
- 主机：staging `env.config.json:approvalRequired=true`（SSM 落盘）。
- runbook：新增"看方案 / 批准执行 / 过期与漂移 / 破窗收敛"四节。
- **前置**：`workflow_dispatch` 的输入框只在 workflow 文件位于默认分支（`main`）时出现，因此 apply 必须先合并到 `main` 才能用；在此之前 plan 段可以跑，但批准只能靠手工 SSM `--apply`（带 `DEPLOY_APPROVED_BY` / `DEPLOY_APPROVAL_REF`）。
- 未覆盖：`nightwatch-frontend` 的发布流水线仍是一条 run 收敛到底，后续按同一形态改造。
- 未覆盖：引擎镜像（`PENETRATION_TESTING_{NUCLEI,ZAP,SSLYZE,SQLMAP}_IMAGE`）的部署期注入（nightwatch-backend ADR-094）落地时，注入点必须**同时**进 plan 与 apply——方案的 `env` 面与 `services` 哈希都从注入值计算，只在 apply 注入会让方案漏报由此引起的重建，并会被 `--apply` 的漂移校验拒绝。

## 落地记录（2026-12-20）

- `nightwatch-backend`：`deploy-staging.yml` 改为 plan 段（三段构建后 SSM `deploy.sh --plan`，解析 planId 与方案文件，主机写 `release-notes/<planId>.sha`，飞书发"待确认"消息并把全量方案写进 run summary）；`deploy.yml` 同样改为 plan 段；新增 `deploy-apply.yml`（`environment` / `planId` / `sha` 三个输入，主机侧配对校验，SSM `--apply`，双环境健康检查，staging 侧记录与 Verified）。
- staging `env.config.json` 改为 `approvalRequired: true` 后，`--apply` 必须带 `DEPLOY_APPROVED_BY` / `DEPLOY_APPROVAL_REF`，apply workflow 已固定注入。
- 同一环境内 plan 与 apply 共用 concurrency group `<env>-deploy-backend`，避免"方案正在 apply"时又算一份新方案。
## 取证（2026-12-20，staging `i-056eaa2ebfd32f8d1`）

| 步骤 | 结果 |
| --- | --- |
| plan run 50592167074（sha `4debb16e`） | 失败在"读回方案"：`Wait` 步骤写了 `instance_id` 却没给步骤 `id`，下一步读到空串，AWS 拒绝 `--instance-id ''`。方案已在主机算好（`release-notes/0fff0ef4….json`），容器未动。 |
| plan run 50592632352 | 读回修好后失败在"落 plan 指针"：`ssm:PutParameter` 被拒，IAM 只授权 `parameter/<app>/<env>/release`。改为把 `planId ↔ 提交` 记录写在主机 `release-notes/<planId>.sha`（见 D4）。 |
| plan run 50593115063（sha `4debb16e`） | 成功：planId `509dacef…`，飞书收到"待确认"消息（`code:0`）；主机 `.sha` = `4debb16e…`；5 个服务 `recreate`、无迁移、92 env 键。 |
| apply run 50594072716（`--ref main`） | 失败在旧的 `Verify the plan was issued…`：`--ref main` 运行的是 main 上的版本，那时仍是 PR #87 的编排。修复只在 dev 时必须 `--ref dev`。 |
| apply run 50594130857（`--ref dev`） | 失败：`--apply` 写 compose override 时 `failed to parse … .release-plan-509dacef….yml: yaml: line 1: mapping values are not allowed in this context`。模板 bug：`write_plan_override` 把 `services:` 与首个服务拼成一行。`newbie-starter` #92 修复并合并，宿主同步 `deploy/scripts/lib.sh`（dev `4d98e122`），主机上那份脚本再从其镜像 `/deploy/scripts/lib.sh` 现场刷新（`09c1a041…` → `ea004906…`）——`--apply` 执行的是主机上的脚本，镜像里的修复不会自己生效。 |
| plan run 50595718863（sha `4d98e122`） | 成功：planId `0a709b44…`，backend `sha256:4355c524b…`、5 个服务 `recreate`、无迁移、92 env 键、有效期 +6h。 |
| apply run 50596179836（批准人 `worldzhy`） | 成功：`deploy-events.jsonl` 末行 `planId=0a709b44…`、`approval{by: worldzhy, ref: …/runs/50596179836}`、`report` 恰好是方案列出的 5 个服务；`/nightwatch/staging/release.backend = 4d98e122…`（frontend 保持不变）；`staging-verified` success；`/api/health/live` 200；主机 `scripts/lib.sh` 已由镜像刷新为 `ea004906…`。 |

发现与处置：

1. **输出必须写在自己步骤的 id 上**（已修）：`Wait` 步骤写 `instance_id` 却没 `id`，读取方引用 `steps.ssm.outputs.instance_id` 恒为空；这类"写了没人读、读了没人写"的错在 YAML 里没有静态检查。
2. **部署角色没有新增参数的写权限**（已改设计）：`release-record` 策略只覆盖 `parameter/<app>/<env>/release`；为一条簿记改 CloudFormation 不划算，改为主机侧 `.sha` 记录（D4）。
3. **模板 override 生成器少一个换行**（已修，`newbie-starter` #92）：只在"方案真的换了镜像"时暴露——ADR-094 的取证全是"无镜像变化"，`write_plan_override` 从未被真正执行过。测试改为断言首行是 `services:` 且逐服务有 `image:` 行。
4. **失败消息曾归错环节**（已修）：读回方案失败被报成"构建、推送、前置校验或 SSM 下发"；现在按"SSM 是否已下发"区分，指向主机侧。
5. **`workflow_dispatch` 的 `ref` 决定运行哪份编排**：修复只在 dev 时用 `--ref dev`，否则运行 main 上的旧版本（上表 apply 第一次失败的成因）。这也说明"合并到 main 才能 dispatch"只是注册要求，版本仍取自 `ref`。
