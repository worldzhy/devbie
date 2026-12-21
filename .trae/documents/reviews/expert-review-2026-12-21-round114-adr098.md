# Expert Review Round 114 — devbie ADR-098（发布契约是身份）

- 日期：2026-12-21
- scope：`plan: devbie/.trae/documents/decisions/ADR-098-release-contract-is-an-identity.md`
- 结论口径：逐主张判定 成立 / 部分成立 / 不成立 / 证据不足；方案外新发现按 P1/P2/P3 定级

## 1. 锚点

评审开始 2026-12-21T04:52:20+0800，结束 2026-12-21T05:40+0800（Asia/Shanghai）。

| 仓 | branch | HEAD | 工作树 | 说明 |
| --- | --- | --- | --- | --- |
| devbie | dev | `f270517c` | clean（dirty=0） | 被审文档所在仓；ADR-098 已提交，评审对象即 HEAD 版本 |
| newbie-starter | dev | `e5b2f8d` | clean（dirty=0） | 框架侧脚本/声明实现面 |
| nightwatch-backend | dev | `40d395bd` | clean（dirty=0） | 线上宿主实现面（deploy 脚本、workflow、CloudFormation） |
| nightwatch-frontend | dev | `ae31e910` | clean（dirty=0） | 前端发布流水线（ADR-098 影响章节未点名，但同一台主机） |

四仓均无并行会话改动，本轮结论为 **defined**（非 provisional）。未连接 staging / production 实例，运行态一律标 `static`。

## 2. 范围与方法

- 主张清单：从 ADR-098 全文拆出 30 条可检主张（C1–C30），每条映射依赖的 `file:line` 或命令。
- 取证：主会话逐主张读码；所有计数均附产出命令（见 §9）。执行面只到「读脚本 + 读 workflow + 读 ADR」，未连接实例、未跑 compose、未跑测试。
- 反驳轮：一个无共享上下文的独立代理，只接收「结论 + file:line」，不接收主会话推理。与主会话同一基础模型，独立性为部分独立（§5 已声明）。
- 裁决：反驳意见由主会话读原文裁决，撤销项写入 §7。

## 3. 结论摘要

ADR-098 对 ADR-094 契约的诊断**可复现且成立**：三条背景缺陷（过程测量进事实表、未批准产物先落地、预测词汇混轴）逐条能在实现里读到，其中「停着的长驻行被 `up -d` 启动而 plan 一句没有」也成立。把批准宾语从「预测」换成「内容身份」在方向上消灭了整类问题，D6（记容器身份）与 D7（secret 独立于 bundle）分别修掉了现状两个真实缺陷。

但作为**待执行的决策**，它有一类系统性缺口：**它把「实例只有两个动词」当成已经成立的现状，而线上是三个动词 + 一条绕过审批的无参收敛**，且影响/待办没有安排收口。由此派生 4 条 P1（另有 1 条候选经反驳轮降为 P2）：

| P1 | 一句话 |
| --- | --- |
| R114-02 | `approvalRequired` 进 bundle = 门禁由被批准内容自声明；而两仓现状取值来源已分裂（模板读 plan 内字段、宿主读 `env.config.json` 默认 true），谁优先未定义 |
| R114-03 | bundle 不含源码提交号且 `.sha` 配对消失 → `staging-verified` 与「哪个提交在跑」的绑定丢失，镜像也没有 OCI revision 标签可回落 |
| R114-04 | 「实例只有两个动词」不成立：线上仍有 无参收敛 / `--plan` / `start.sh`；影响章节把 `start.sh` 写成「已删除」 |
| R114-05 | 判据 D10.1/D10.2 与流程自相矛盾：bundle 必须在 apply 读它之前落到安装根，输入来源漏 `env.config.json`/S3/ECR，首次自举与实例重建无路径 |

另有 R114-01（`releaseId` 摘要算法欠定）：缺口真实，但仓库里已有逐文件 `{path, sha256}` 的规范化先例（反驳轮据此降为 P2，见 §7）。

维度评分（仅评 ADR 文本，不评实现）：

| 维度 | 分 | 依据 |
| --- | --- | --- |
| 架构 | 78 | 身份化方向正确，D6/D7 的设计取舍精确；但把「实例两动词」当既成事实 |
| 契约 | 55 | 核心标识 `releaseId` 无逐文件编码；bundle 无 `schemaVersion`；输入来源清单不封闭 |
| 测试 | 50 | 全文无一条可执行验收（现有 3 个库测试 + 2 个脚本测试均围绕被取代的 plan 契约） |
| 门禁 | 45 | 删除三种拒绝后，唯一门禁是自声明字段；`staging-verified` 与提交绑定被删而无替代 |
| 治理 | 58 | 取代链只列 4 处，实际推翻 ADR-095 D4/D5/D7 与 ADR-096 D6/D9 阶段 3；迁移从两套宿主形态起算，影响章节只描述一套 |

## 4. 主张判定表

| # | 主张 | 判定 | 依据 |
| --- | --- | --- | --- |
| C1 | 背景行 1：`expectedConfigHashes` 量的是已暂存渲染产物，只能在实例安装根量 | 成立 | `deploy-stack/src/plan-release.ts:25-26` 定义、`:111,:163` 计算；`newbie-starter/deploy/scripts/lib.sh:583` 用 `config --hash '*'` 在安装根量 |
| C2 | 背景行 2：为让 `--observe` 测得出来，产物必须在批准前落地；`backup.sh` 与手工 compose 跑在未批准模型上 | 部分成立 | 模板侧成立：`newbie-starter/deploy/scripts/deploy.sh:84-85` 要求 `compose.yml` 先落地；`backup.sh:120,147,203` 复用同一 `$COMPOSE`。宿主侧不成立：nightwatch 无「已暂存渲染产物」形态（见 C26/R114-04） |
| C3 | 背景行 3：`action` 四值混两根轴，`isOneShot` 在哈希比较前短路，改过 `command` 的 migrator 只报 `run` | 成立 | `plan-release.ts:34`（四值）、`:85`（`if (isOneShot(row)) return "run"` 先于 `:87` 的哈希比较） |
| C4 | 背景行 3：停着的长驻行 `up -d` 会启动它，`action()` 却返回 undefined，plan 一句没有 | 成立（static） | `lib.sh:585` 用 `ps -a` 取容器（含已停），`:590` 取 config-hash；`plan-release.ts:83-88` 哈希相等即返回 `undefined`；compose 对已存在的停止容器执行 `up -d` 会启动 |
| C5 | 结论：契约宾语是预测，就必须为动作另造词汇并读执行方过程测量 | 成立 | C1+C3 的合并结论；`ReleaseAction` 与 `StackRow` 两套词汇并存 |
| C6 | D1：一次发布是 4 成员 bundle（compose.yml/Caddyfile/env.keys.json/release.json） | 成立 | 四成员可枚举；`deploy-stack/src/render-environment.ts:40-44` 已固定三份产物路径 |
| C7 | D1：`releaseId = sha256(按路径排序后的 bundle 文件集)` | 证据不足 | ADR-098:33 未规定逐文件编码（路径分隔、内容长度、mode 是否参与）。仓库已有现成形式：`plan-release.ts:111,163` 的 `canonicalJson([{path, sha256}])`，与 `lib.sh:639-643,676` 的 jq 重算已跨工具跑通——缺的是把这一句写进契约（见 R114-01，反驳轮降为 P2） |
| C8 | D1 判据：批准后到 apply 之前发布内容一个字节不变 | 部分成立 | 只有当 apply 重新对落地文件求摘要时才成立；ADR 未写谁把 bundle 放到安装根、以及放置是否在 apply 内（见 R114-05） |
| C9 | D2：预览由「上一版 bundle」与新 bundle 生成；上一版从 S3 取，可粗可不全 | 部分成立 | `deploy.sh:100-121` 的 observe 输出面（`lib.sh:609-623`）不含 `releaseId`，CI 无从知道「上一版」是哪个 id；S3 留存期未定义（见 R114-06） |
| C10 | D3：`--observe` 只读、`--apply` 只写 `deployed.json`/`events.jsonl` | 部分成立 | 目标态自洽；但 `--observe` 面缺 `releaseId`（同 C9），`--apply` 还须读 secret 与 env 身份 |
| C11 | D3：实例只有两个动词 | 不成立 | 线上三动词：`nightwatch-backend/deploy/scripts/deploy.sh:49-67`（`MODE=deploy` 无参整栈收敛）、`:179-198`（`--plan`）、`:200+`（`--apply`）；另有 `start.sh:41-70` 首启收敛；`nightwatch-frontend/.github/workflows/deploy.yml:180` 直接调无参 `deploy.sh`（见 R114-04） |
| C12 | D4：拒绝只剩身份类，删除「方案过期/重放/状态不符」 | 部分成立 | 与 ADR-096 D6「`apply` 必须拒绝：过期、重放、状态不符、批准缺失」直接冲突，而关系表写「D1–D10 继续生效」（见 R114-07） |
| C13 | D4/D7：重放同一 `releaseId` 是 secret 轮换手段 | 成立 | 机制由 compose 自身 config-hash 提供：渲染模型把值写成 `${KEY}`（`render-environment.ts:64-66`），`.env` 变了只有声明该键的行被重建 |
| C14 | D5：apply 的第一步是 `compose pull`，失败干净 | 成立 | 与现状 `deploy.sh:147-148` 的 pull 位置一致；差异只是「批准前不 pull」 |
| C15 | D5：ECR 生命周期必须覆盖回滚窗口 | 成立（判据正确） | bundle 只含文本与 digest，回滚要重新 pull 旧 digest；S3 侧留存期同样需要，但未写（见 R114-06） |
| C16 | D6：`deployed.json` 记 `container`，使「换过容器但镜像没变」可见 | 成立（且修现状缺陷） | `lib.sh:855-890` 现状只按镜像是否变化决定 `deployedAt`，secret 变化导致的重建被记成旧时间 |
| C17 | D7：只改 secret 值不产生新 `releaseId`、不出现在预览 | 成立 | 渲染产物只含 `${KEY}` 占位（`render-environment.ts:65`），值与 bundle 无关 |
| C18 | D7：`secretDigest` 比对作为告警而非拒绝 | 成立（机制） | 宿主可在 apply 后写、observe 时算；阈值、告警落地位置未定义（R114-14） |
| C19 | D8：迁移清单由 CI 产出，`--observe` 不再 pull 镜像 | 部分成立 | `release.json` 只列迁移名（ADR-098:31），而「checksum 不一致仍失败」需要迁移文件内容（现状 `lib.sh:468-485` 从镜像读文件算 sha256）；「从 build context 读」与原实现的镜像同源前提不一致（见 R114-09） |
| C20 | D9：一次性行不需要 `run`/`jobs`，随 `up -d` 执行、退出码进 report | 成立 | 现状已有等价能力：`lib.sh:293-336` 的 readiness gate 判 exited(0)；但「哪一行是一次性」的判定标记未写（见 R114-10） |
| C21 | D10.1：apply 输入只有 bundle / observe / Secrets Manager 三种 | 不成立 | 还必须有实例 `env.config.json`（`deploy.sh:64-77` 读 environment/appName/region）、S3（取 bundle）、ECR 凭证（pull） |
| C22 | D10.2：批准到 apply 之间实例上不出现该发布的文件或镜像层 | 不成立 | ADR 自身流程「批准 → 下发 bundle → apply」（ADR-098:139）就把 4 个 bundle 文件放进安装根；D5 还允许「批准后预拉镜像」（ADR-098:68）（见 R114-05） |
| C23 | D10.3：同一 `(releaseId, secret)` 重复 apply 得到同一状态 | 成立 | 由 compose 收敛提供；一次性行在重放时会再跑一次（`db-seed` 会重播种），未在判据中说明 |
| C24 | D10.4：任意两次历史发布都能用两个 bundle 精确 diff | 成立（有条件） | 条件是两个 bundle 都在 S3；留存期未定义即判据不可执行 |
| C25 | D10.5：契约与实例脚本里不出现 `config-hash` | 成立（目标态） | 目标态可达成；现状 `lib.sh` 有 17 处 ADR-094 引用（命令见 §9），退役范围未列入影响 |
| C26 | 影响/newbie-starter：`deploy.sh` 收窄、删 `desired_service_hashes`/`drift_fields`、observe 不 pull、`plans/` 取消 | 成立 | `lib.sh:26`（`PLANS_DIR`）、`:209`、`:744`、`deploy.sh:117-118` 均存在；遗漏 `is_one_shot`（`lib.sh:251-258`）与 `write_deployed_state` 的 `artifacts` 字段（见 R114-11） |
| C27 | 影响/nightwatch：「三个 workflow 改为 …」「user-data 不再调用已删除的 `start.sh`」 | 不成立 | `nightwatch-backend/deploy/scripts/start.sh` 存在且是收敛动作（`:41-70`）；UserData 调它（`deploy/aws/environment.yml:283-331`，第 327 行 `"$INSTALL_DIR/scripts/start.sh"`）；workflow 数是 3（backend）+2（frontend） |
| C28 | Supersedes/关系表：ADR-094 全文、096 D11、092 D2 plan、095 批准对象；096 D1–D10 继续生效 | 不成立 | 实际还推翻 ADR-095 D4（`.sha` 绑定）、D5（6 小时有效期）、D7（无参破窗收敛），以及 ADR-096 D6（四种拒绝）、D9 阶段 3（无参收敛落盘）；均未列入（见 R114-07） |
| C29 | 影响/devbie：`ObservedState` 去 `configHashes`、`ReleasePlan` 去 `services[]`、CLI `plan` 改 `release` | 成立 | `plan-release.ts:20-49`、`newbie-cli/src/commands/deploy-stack/plan.ts:60-74`（写 `deploy/plans/<planId>.json`）；README 与 golden 未列入（P3） |
| C30 | 待办四步（翻状态 → devbie → newbie-starter → nightwatch） | 不完整 | 漏：无参收敛的退役、前端两条流水线、宿主侧渲染/`--plan` 退役、`deploy.config.json` 写回、UserData 自举（见 R114-04/R114-11） |

## 5. P1（open）

### R114-02 `approvalRequired` 进 bundle：审批门禁由被批准内容自己声明

- 暴露面：docs / source；可达性：能改 CI 编排的特定权限者；影响：关键门禁失效；可利用性：需链条
- 证据：`ADR-098:31` 把 `approvalRequired` 放进 `release.json`；`ADR-098:120` 把「批准」划给宿主，但字段来源是 bundle。
  - 两仓现状的取值来源**已经分裂**：模板读被批准文档的自述（`newbie-starter/deploy/scripts/lib.sh:701`，该字段由 `plan-release.ts:158-162` 计算）；线上宿主读自己的 `env.config.json`，缺省 `true`（`nightwatch-backend/deploy/scripts/lib.sh:1015`）。
  - ADR-094 D3 明文：「是否审批由 `env.config.json` 的 `approvalRequired` 决定」。ADR-098 的 Supersedes 写「ADR-094 全文」，等于把这条宿主侧策略一并删掉，却没有给出新家，也没有规定「bundle 说 false、宿主要求 true」时谁优先。
- 复现：一次把 `release.json` 的 `approvalRequired` 写成 `false` 的渲染改动合入后，模板侧后续发布的 apply 都不再要求 `DEPLOY_APPROVED_BY/REF`，且没有任何环节会报错——门禁的开关变成被审对象的一部分；nightwatch 侧则会出现「bundle 说不需要、主机说要」的无判据状态。
- 修复方向：要求实例侧用自己的 `env.config.json` 判定「该有批准」，bundle 字段降级为断言（bundle 说 false 而宿主要求 true 时按 true 执行或直接拒绝）。

### R114-03 bundle 不含源码提交号，`.sha` 配对消失后提交与发布的绑定丢失

- 暴露面：docs / live（宿主编排）；可达性：发布操作者 / 审计者；影响：正确性（发布记录失真）
- 证据：`ADR-098:139` 写「`plans/` 与 `.sha` 配对消失」；`ADR-098:26-33` 的 bundle 四成员无提交号。
  - 现状 `.sha` 是唯一的提交绑定：`nightwatch-backend/.github/workflows/deploy.yml:245` 写 `release-notes/<planId>.sha`；`deploy-apply.yml` 的 `sha` 输入（第 28 行）→ 校验该文件（第 106-115 行）→ apply 后 `gh api … statuses/<sha> -f context=staging-verified`（第 286 行）。
  - 镜像侧没有可回落的标签：全仓无 `org.opencontainers.image.revision`（反驳轮 grep 结果 0 命中），`release.json` 只带 digest。
  - ADR-095 D4 的立论就是这条绑定（防止「标在一个从未在 staging 跑过的提交上」）。
- 复现：按 ADR-098 落地后，apply 的输入只剩 `releaseId`；`staging-verified` 要标的提交号没有来源，只能回落到「操作员手填」或「从镜像 digest 反推」，前者正是 ADR-095 D4 要消灭的形态。
- 修复方向：bundle 增加 `commit`（或把 `{releaseId → commit}` 记进 `events.jsonl` 与 S3 旁挂对象），并在影响章节写明 `staging-verified` 的新绑定路径。

### R114-04 「实例只有两个动词」不成立：线上仍有第三条收敛路径，影响章节把 `start.sh` 写成「已删除」

- 暴露面：live / docs；可达性：任一仓库的发布流水线；影响：破坏性写（绕过审批收敛整栈）
- 证据：
  - `nightwatch-backend/deploy/scripts/deploy.sh:49-67`：无参 → `MODE=deploy`，`:42` 自述「converge the whole stack to deploy.config.json」；`--plan` 仍在（`:55-57`），且 `nightwatch-backend/.github/workflows/deploy.yml:229` 确实调 `/opt/nightwatch/scripts/deploy.sh --plan`。
  - `nightwatch-frontend/.github/workflows/deploy.yml:180`：`FRONTEND_IMAGE_TAG=$FRONTEND_IMAGE /opt/nightwatch/scripts/deploy.sh`（无参）。
  - `nightwatch-backend/deploy/scripts/start.sh:41-70`：`render-env.sh` + `$COMPOSE pull` + `$COMPOSE up -d`；`deploy/aws/environment.yml:327` 的 UserData 调用它。
  - `ADR-098:139` 却写「user-data 不再调用已删除的 `start.sh`」——文件既未删除，也确实被 UserData 调用。
  - ADR-095 D7 仍明文保留无参收敛作破窗路径，ADR-098 未在 Supersedes 列表处理它。
- 复现：`ls nightwatch-backend/deploy/scripts/start.sh` → 存在；`grep -n start.sh deploy/aws/environment.yml` → 第 327 行；`grep -n "deploy.sh" nightwatch-frontend/.github/workflows/deploy.yml` → 第 180 行。
- 修复方向：D3 增加「第三条路径的退役」决策（无参收敛、`start.sh`、前端流水线各自改为 bundle → apply），或明确保留破窗并把它的产物也纳入身份记录；影响章节改为按「从 ADR-092/094 现状迁移」起算。

### R114-05 判据 D10.1/D10.2 与 ADR 自己的流程矛盾，bundle 的来源与首个/重建实例的路径缺失

- 暴露面：docs；可达性：实施者；影响：契约破坏（判据不可执行）
- 证据：
  - `ADR-098:97`（D10.1）声明输入只有 bundle / observe / Secrets Manager 三种；但 `deploy.sh:64-77` 必读实例 `env.config.json`（environment/appName/region），apply 还要 S3 取 bundle、ECR 取凭证。
  - `ADR-098:98`（D10.2）声明「批准到 apply 之间不出现该发布的文件或镜像层」；而同文 `:139` 的流程是「批准 → 下发 bundle → apply」，bundle 的 4 个文件本身就是该发布的文件；`:68`（D5）还允许「批准后预拉」镜像。
  - 模板把这条写死在**任何动词之前**：`newbie-starter/deploy/scripts/deploy.sh:10-12`（「the release stages `compose.yml`, `Caddyfile`, `env.keys.json` and `plans/<planId>.json` at the install root」）与 `:84-85`（`[ -f compose.yml ] || die`）。
  - 全文无「首启 / 实例重建 / 灾难恢复 / 破窗」路径：`grep -cE "自举|首启|破窗|灾难恢复|实例重建" ADR-098` → `0`（`重建` 的 2 处命中分别是 `:80`「只重建声明了该键的行」与 `:146`「发布产物可重建」，与实例自举无关）；而 ADR-096 D9 阶段 2 的首次全量收敛与线上 UserData 都依赖一条不经审批的收敛。
- 复现：把 D10.2 当验收项，则「下发 bundle」这一步必然判红；把 D10.1 当验收项，则读取 `env.config.json` 的实现必然判红。
- 修复方向：把「取回 bundle」写成 apply 的自身步骤（`--apply <releaseId>` 从 S3 拉 bundle → 校验摘要 → pull → up），并在 D10.1 的输入清单里加入 `env.config.json`、S3 与 ECR 凭证；把 D10.2 改成「批准前不落地该发布的任何字节」。这样实例重建 = 对当前 `releaseId` 执行一次 apply，无需 `start.sh`。

## 6. P2 / P3

### R114-01 `releaseId` 的逐文件编码没有写进契约（反驳轮降级：P1 → P2）

- 暴露面：docs；可达性：实施本 ADR 的开发者；影响：契约完整性
- 证据：`ADR-098:33` 只写 `releaseId = sha256(按路径排序后的 bundle 文件集)`，未规定路径是否入摘要、分隔符、内容长度、mode 是否参与。
  - 降级依据（反驳轮）：仓库已有可照抄的规范形式——`deploy-stack/src/plan-release.ts:111,163` 的 `{ files: [{path, sha256}] }` + `canonicalJson`，且 `lib.sh:639-643,676` 已用 `jq -S -c` 跨工具重算并在每次 apply 强制比对。也就是说「不同工具算同一摘要」本身已经跑通，缺的只是把这一句写进 D1。
  - 残余风险：`canonicalJson` 的键排序用 `localeCompare`（`plan-release.ts:73`），非字节序；bundle 成员名当前是 ASCII（`render-environment.ts:40-44`），暂不触发，但把排序口径写成字节序才可免后续踩坑。
- 修复方向：D1 直接引用上述形式（`sha256(canonicalJson([{path, sha256}]))`，路径按字节序排序），并说明实例侧如何用 jq 复算。

### R114-06 预览缺基线：observe 不报当前 `releaseId`，S3 留存期未定义（P2）

- 证据：`lib.sh:609-623` 的 observe 面只有 images/configHashes/expectedConfigHashes/migrations/secretKeys；`ADR-098:39` 要求「上一版 bundle 从 S3 归档取」，`:122` 只说归档不写留存期。
- 影响：D10.4（任意两次历史发布可 diff）与回滚都依赖留存期，而回滚窗口只对 ECR 提出了要求（C15）。
- 修复方向：observe 增加 `releaseId`（或 CI 读 `deployed.json`）；S3 生命周期与 ECR 保持同一窗口。

### R114-07 取代链不完整，两处关系表自相矛盾（P2）

- 证据：`ADR-098:132` 写「ADR-096 D1–D10 继续生效」，但 D4 删掉了 D6 的三种拒绝；`ADR-098:131` 只把 ADR-095 的「批准对象」列入变更，实际还推翻 D4（`.sha`）、D5（6 小时有效期）、D7（无参破窗）；ADR-096 D9 阶段 3「无参收敛落盘并写事件」同样被推翻。
- 修复方向：逐条列出被取代的决策号（而不是「全文」+「D1–D10 继续」），并给每个被删规则指定新家或明确作废。

### R114-08 允许重放引入「重试即回退」（P2）

- 证据：`ADR-098:59` 把「重放已执行」从拒绝里删除，`:80` 用重放做 secret 轮换；但 apply 不再比较当前状态（`:60`），因此对一个**已被更新发布覆盖**的旧 `releaseId` 重放 = 静默降级。CI 的 job 重试是常见操作。
- 修复方向：让 observe 报当前 `releaseId`，apply 对「非当前 id」要求显式 rollback 意图（或至少写进 report 与告警）；D10.3 的幂等表述限定为「与当前 id 相同」。

### R114-09 D8 的 checksum 判据缺输入（P2）

- 证据：`ADR-098:31` 的 `release.json` 只有「迁移清单」，`:89` 却要求「checksum 不一致（已应用但被改过）仍按失败处理，判据与现在一致」；现状靠从镜像读 `migration.sql` 算 sha256（`lib.sh:468-485`）。同句「从 build context（或镜像）读」——两者对模块化装配的宿主不等价（镜像里的 `src/modules/**/clickhouse/migrations` 由构建期装配，`nightwatch-backend/Dockerfile:66`）。
- 修复方向：`release.json` 的迁移项写成 `{name, checksum}`；并统一为「从构建出的镜像读」，与今天的实例口径同源。

### R114-10 一次性行的判定标记来源未写，线上实现与 ADR-096 D8 冲突（P2）

- 证据：`ADR-098:93` 只说 `restart: "no"` 是行的一部分；而实例判「这一次性行该 exited(0)」用的是**名字约定**：`lib.sh:251-258`（`*-migrate | db-seed`）。一个 `restart: "no"` 但名字不合约定的行会被当成长驻行判定，反之亦然。声明侧只有 `restart` 是标记（`deploy-stack/src/declaration.ts:86-90`），长驻行可以省略 `restart`（`render-environment.ts:62` 仅 `if (row.restart)` 才渲染），因此「读渲染模型的 `restart` 是否为 `no`」也不完备。
- 修复方向：D9 写明判定来源（建议 `restart: "no"` 必须显式出现在渲染模型里，并由渲染器为长驻行补默认值），影响章节把 `is_one_shot` 列为待删项。

### R114-11 影响与待办漏项（P2）

- 证据：`ADR-098:138` 列了 `plans/`、`desired_service_hashes`、`drift_fields`、`deployed.json` 与 observe 的 pull；未列：`lib.sh:251-258 is_one_shot`、`lib.sh:855-890 write_deployed_state` 的 `artifacts` 字段、`newbie-cli/src/commands/deploy-stack/plan.ts:68-74` 的 `deploy/plans` 输出目录、`deploy-stack/README.md` 与 `test/fixtures/rendered/**`。宿主侧（`:139`）未列 `deploy/scripts/render-env.sh`、`deploy/compose.*.yml` 分层、`deploy.config.json` 的镜像写回（`nightwatch-backend/deploy/scripts/lib.sh:1000-1006 plan_image_writes`）。
- 修复方向：按「模板态」与「宿主现状态」两张清单分别列，避免实施时只改模板。

### R114-12 「ADR-094 全文被取代」留下 17 处活引用（P2）

- 证据：`newbie-starter/deploy/scripts` 内 `ADR-094` 引用 17 处（命令见 §9），其中 `.env` 是 secret 渲染缓存（`lib.sh:134-178`）、fail-closed 方案生成（`:208`）、迁移事实从镜像读（`:431-437`）、「拒绝不写事件」（`:664-691`）等规则在新契约里仍需生效，但 ADR-098 没有重述也没指定新家。
- 修复方向：在 D 段把仍然有效的规则吸收进来（或明确「ADR-094 D5 的迁移事实口径由 D8 承接」），再翻状态行。

### R114-13 `release.json` 规格不足（P3）

- 缺 `schemaVersion`（现状 plan 有 `:39`），实例无法拒未知版本；`environment`/`approvalRequired` 是每行还是顶层在 `ADR-098:31` 里有歧义；**镜像 digest 同时出现在 compose.yml 与 release.json**，两份来源不一致时的判据未写。
- 修复方向：给出字段表（含层级与版本号），明确 compose.yml 为镜像真源、release.json 只做可读投影。

### R114-14 `secretDigest` 告警没有阈值与落点（P3）

- 证据：`ADR-098:81` 只说「出告警」。与 ADR-033 的「无运行时兜底」纪律相比，这里缺「谁判、多久判一次、告警进哪里」。

## 7. 误报剔除

反驳轮（无共享上下文的独立代理，只给「结论 + file:line」）逐条尝试推翻 5 条候选 P1，结果如下，裁决由主会话读码作出：

| 候选 | 反驳代理裁决 | 主会话裁决 |
| --- | --- | --- |
| R114-01（`releaseId` 算法欠定导致双端无法复算） | 部分推翻：规范缺口真实，但「无法保证」不实——`plan-release.ts:111,163` + `lib.sh:639-643,676` 已证明跨工具重算可行，缺的只是把序列化形式写进契约 | 采纳：**降为 P2**。原措辞「必须得出 3 个不同 id」改为「缺一句规范」；同时保留 `localeCompare` 非字节序的残余风险 |
| R114-02（门禁自声明） | 部分推翻：「两处实现都不依赖该字段」不实，模板恰是读 plan 内字段（`lib.sh:701`） | 部分采纳：**证据表述撤回并重写**为「两仓取值来源已分裂（模板读自述、宿主读 `env.config.json`）」，finding 本身维持 **P1**——bundle 化后「谁优先」无定义，门禁仍由内容自述 |
| R114-03（提交绑定丢失） | 未推翻，且补强：`deploy.yml:245` 写 `.sha`、`deploy-apply.yml:106-115,286` 读回并标状态；镜像无 OCI revision 可回落 | 维持 **P1**，证据已并入 |
| R114-04（实例三动词） | 未推翻，且补强：`deploy.yml:229` 实际调 `--plan`，`start.sh:39-69` 会 pull + up | 维持 **P1**，证据已并入 |
| R114-05（D10.1/D10.2 自相矛盾） | 未推翻，且补强：`deploy.sh:84-85` 在**任何动词之前**就要求产物在安装根，文件头 `:10-12` 写明「stages … at the install root」 | 维持 **P1**，证据已并入 |

本轮无整条撤销的 finding；撤销的只是 R114-01 的严重度与 R114-02 的一句证据表述。其余 3 条经第二向量检验后保留原级。

## 8. 已核验通过的不变量（正面结论）

| # | 不变量 | 结论 | 证据 |
| --- | --- | --- | --- |
| V1 | 被批准的产物 ≠ 被执行的产物这一风险，在「身份化」下确实消失 | 成立 | bundle 摘要覆盖全部成员；`--apply <releaseId>` 的第一条校验即摘要 |
| V2 | 现状按镜像判 `deployedAt` 会漏掉「容器换了镜像没换」 | 成立 | `lib.sh:879-883` 只在镜像变化时更新 `deployedAt`；D6 的 `container` 字段修掉它 |
| V3 | 只改 secret 值只会重建声明该键的行 | 成立 | `render-environment.ts:64-66` 渲染 `${KEY}`；compose 的 config-hash 包含解析后的值 |
| V4 | 一次性行的失败会在 apply 内被发现（不是「静默成功」） | 成立 | `lib.sh:293-336` readiness gate 对 exited(0) 与 running 分别判定 |
| V5 | `--observe` 不写安装根 | 成立 | `deploy.sh:100-121` 用 `mktemp` 的 env 文件 + 临时清理 |
| V6 | 请求级失败语义（拒绝不写事件）在现状实现里成立 | 成立 | `lib.sh:664-691` 先校验后执行；`record_deploy_event` 只在收敛之后（`deploy.sh:210`） |

## 9. 覆盖率清单

审了什么（`static` 读码 + 命令计数）：

| 对象 | 方式 |
| --- | --- |
| `devbie/packages/deploy-stack/src/**`（7 个 ts） | 全读（`declaration.ts`、`environment.ts`、`plan-release.ts`、`render-environment.ts`、`validate-declaration.ts`、`index.ts`、`image.ts` 抽样） |
| `devbie/packages/deploy-stack/test/**`（3 个测试，525 行） | 抽样读；确认为 plan 契约测试，绑定被取代的词汇 |
| `devbie/packages/newbie-cli/src/commands/deploy-stack/plan.ts` | 全读 |
| `newbie-starter/deploy/scripts/{deploy,lib}.sh`（1504 行） | 全读 |
| `newbie-starter/deploy/stack.yml`、`deploy/test/*.sh` | 抽样（列清单、restart 用法） |
| `nightwatch-backend/deploy/scripts/*.sh`（1958 行） | `deploy.sh`、`start.sh`、`lib.sh` 关键段全读 |
| `nightwatch-backend/deploy/aws/environment.yml` | UserData 段（283-331） |
| `nightwatch-backend/.github/workflows/deploy*.yml`（3 条） | 关键段读 |
| `nightwatch-frontend/.github/workflows/deploy.yml`（2 条 deploy 流水线） | 关键段读 |
| ADR-092 / 094 / 095 / 096 / 097 | 决策段读 |

计数与产出命令：

```
ls nightwatch-backend/.github/workflows/*.yml | wc -l                          → 7
ls nightwatch-backend/.github/workflows/deploy*.yml | wc -l                    → 3
ls nightwatch-frontend/.github/workflows/deploy*.yml | wc -l                   → 2
ls devbie/packages/deploy-stack/src/*.ts | wc -l                               → 7
ls devbie/packages/deploy-stack/test/*.test.ts | wc -l                         → 3
cat devbie/packages/deploy-stack/test/*.test.ts | wc -l                        → 525
ls newbie-starter/deploy/test/*.sh | wc -l                                     → 2
cat newbie-starter/deploy/scripts/*.sh | wc -l                                 → 1504
cat nightwatch-backend/deploy/scripts/*.sh | wc -l                             → 1958
grep -rn 'ADR-094' newbie-starter/deploy/scripts | wc -l                        → 17
grep -rn 'ADR-096' newbie-starter/deploy/scripts | wc -l                        → 21
```

明确没审：staging/production 实例运行态（未连接 SSM）、`nightwatch-frontend` 的 `deploy-staging.yml` 全文、`deploy/aws/shared.yml` 的 IAM（S3 归档所需授权是否已存在）、`deploy-stack/src/image.ts` 的解析细节、`newbie-cli` 其余命令面、ADR-098 之外的 ADR-080/082 现状。

## 10. 修复优先级

1. R114-04（收口第三条收敛路径 + 修正 `start.sh` 的事实描述）——不先定这条，其余章节都建立在错的现状上。
2. R114-05（bundle 由 apply 自取；输入清单封闭；自举/重建路径）——决定 D10 判据能否执行。
3. R114-02（审批要求回归宿主策略）。
4. R114-03（提交绑定）。
5. P2 批次：R114-01（把逐文件编码写进 D1）/ R114-06 / 07 / 08 / 09 / 10 / 11 / 12。
6. P3 批次：R114-13 / 14。

## 11. 台账指针

`devbie/.trae/documents/findings.md` 的 Round 114 段（R114-01…R114-14）。

## 12. 追记（2026-12-21，交付后复核，用户指出）

**R114-04 的判定层错了，P1 → P2。** 本节为报告快照的更正记录，正文不改写。

| 项 | 原判定 | 更正后 |
| --- | --- | --- |
| C11「D3：实例只有两个动词」 | 不成立 | **不适用**——D3 位于「决策」段，是目标态规定，不是现状断言；证伪它属范畴错误 |
| `ADR-098:139`「user-data 不再调用已删除的 `start.sh`」 | 事实错误 | **成立（读作目标态）**——模板侧 `start.sh` 确已删除（`newbie-starter/deploy/scripts/` 只剩 `backup/deploy/lib/provision`）；nightwatch 仓内仍在、UserData 仍调（`deploy/aws/environment.yml:327`、`production-runbook.md:258`）属「迁移起点」事实，不是 ADR 的错误 |
| 严重度 | P1 | **P2**：剩余问题只是**影响清单完整性**，不是事实/契约错误 |

修订后的 R114-04（P2，台账已改判）：

- 影响章节写「nightwatch：**三个** workflow」，实际有 5 条 deploy 流水线（backend `deploy*.yml` 3 条 + frontend 2 条，命令见 §9）；其中 `nightwatch-frontend/.github/workflows/deploy.yml:180` 直接调**无参** `deploy.sh`，会绕开 `releaseId` 收敛整栈。
- backend `deploy.sh:49-67` 的无参分支是 ADR-095 D7 明文保留的破窗路径；D3 收窄为两动词后，它「保留还是退役」未表态，保留时「是否也须进身份记录/进 D10 判据」也未写。
- 修复方向：影响与待办按「从 ADR-092/094 现状迁移」列全（含前端两条流水线）；D3 增一句破窗处置——退役，或保留并在 D10 增加与之并列的例外条款。

连带影响：§3 的 P1 表以本条为准（4 条 → 3 条：R114-02 / R114-03 / R114-05）；§10 修复优先级第 1 项随之调整为 R114-05。

## 13. 追记 2（2026-12-21，交付后复核，用户指出）

**R114-02 的「门禁自声明/关键门禁失效」不成立，P1 → P2。** 本节为同一快照的第二条更正记录，正文不改写。

撤回的论证：

| 原论证 | 为什么不成立 |
| --- | --- |
| `approvalRequired` 在 bundle 里 = 审批门禁由被审内容自声明，可被一次性改掉 | 它是**推导值**：ADR-096 D7 规定 `migration != none` 的行恒需审批，现实现由声明与身份计算（`deploy-stack/src/plan-release.ts:158-162`），不是可自由翻转的策略开关 |
| 改成 `false` 后「没有任何环节会报错」 | 改字段会改变 `release.json` → 改变 `releaseId`，成为**另一个发布身份**，必须重新批准；漂移在身份层面可见 |
| 这构成「关键门禁失效」 | 批准动作本身是人触发 dispatch 并留下 `DEPLOY_APPROVED_BY/REF`（ADR-095 D3）；布尔值只决定「是否要求携带凭据」，不是门禁本体 |

修订后的 R114-02（P2，台账已改判）：

- 缺口只到「**审批要求的权威源与取值时刻**未写」：D4 写「该有批准而没有」由实例判，但 ADR 未规定是以本机 `env.config.json` 为准，还是以 bundle 携带的投影为准（跨主机表把 `env.config.json` 归宿主「身份取值」，可读作投影在前者、判定在后者）。
- 该缺口在现状里已经可见：模板读被批准文档的自述（`newbie-starter/deploy/scripts/lib.sh:701`），宿主读本机 `env.config.json` 且缺省 `true`（`nightwatch-backend/deploy/scripts/lib.sh:1015`）；ADR-098 取代 ADR-094 D3 后，两者谁对失去判据。
- 修复方向：写明「实例以本机 `env.config.json` 为下界（bundle 说 false 而本机要求 true 时按 true）」，或明确 bundle 为唯一来源并把 `env.config.json` 的该键标为废弃。

连带影响：P1 收敛为 2 条（R114-03 / R114-05）；§10 优先级中 R114-02 移入 P2 批次。

## 14. 追记 3（2026-12-21，交付后复核，用户指出）

**R114-03 的「提交与发布的绑定丢失」不成立，P1 → P2。** 同一快照的第三条更正记录，正文不改写。

撤回的论证：

| 原论证 | 为什么不成立 |
| --- | --- |
| `.sha` 消失 ⇒ 「哪个提交在跑」的绑定丢失 | `.sha` 守的是**操作员手填的 `sha` 输入**（ADR-095 D4 原文：「apply 只收 `planId + sha` 两个自由输入」）。输入收成只有 `releaseId` 后，该错法不可能发生，守卫失去对象，而非能力丢失 |
| bundle 不含提交号是疏漏 | 是既有决策的延续：ADR-094 D4 明文「方案不含代码变更，提交列表属于 CI 的 run summary」 |
| 没有别的回落来源 | 造 bundle 的那次 CI run 自身持有 `github.sha`，`{releaseId → commit}` 可记在 run summary / S3 旁挂对象，无需上主机 |
| 镜像无 OCI revision 标签 | 属实，但在「流水线侧记账」成立后与结论无关 |

修订后的 R114-03（P2，台账已改判）：

- 缺口是**落点**而非能力：影响章节没说 `{releaseId → commit}` 记在哪，而 nightwatch 的 apply 必须拿到发布提交才能打 `staging-verified`——apply 自己的 `github.sha` 是默认分支 HEAD，不是被发布的提交，这正是当初引入 `.sha` 的原因。
- 修复方向：在 bundle 生成段把 `{releaseId → commit}` 落到一处（S3 旁挂对象 / SSM / `events.jsonl` 事件），或把 `commit` 加进 `release.json` 并同步修订 ADR-094 D4 的口径。

连带影响：P1 收敛为 1 条（R114-05）；§3 的 P1 表与 §10 优先级以 §12–§14 的三条追记为准。

## 15. 追记 4（2026-12-21，交付后复核，用户指出）

**R114-05 的「判据与流程自相矛盾」不成立，P1 → P2。** 同一快照的第四条更正记录，正文不改写。

撤回的论证：

| 原论证 | 为什么不成立 |
| --- | --- |
| 「批准 → 下发 bundle → apply」把 4 个文件放进安装根，违反 D10.2 | D10.2 的意图是「**批准前**不落地」（对应背景缺陷 #2「未批准的产物先上机器」）；bundle 是被批准的内容，其落地不违反意图 |
| 两句互斥 | 「下发 bundle → apply」可读成**一次调用的两个逻辑步骤**（bundle 随 apply 调用到达：S3 取回或随命令携带），窗口内无「该发布的文件」；D3 的 `校验 → pull → up` 是动词契约摘要，不排除取回 IO。两种读法都通，属边界未写死，非矛盾 |
| 输入清单漏项 = 判据被推翻 | 是完备性问题：D10.1 的「只有三种、不存在第四种」需要穷尽口径，而不是与自身冲突 |

修订后的 R114-05（P2，台账已改判）——「未写清，两种读法都通」：

- **bundle 取回的归属未写**：是 apply 自身的第一步（S3 取回 / 随 SSM 命令携带），还是 apply 之前的一次下发？这决定实例要不要 S3 权限、apply 是否自洽、以及 D10.2 的窗口边界。
- **D10.1 的输入清单需穷尽**：实例还要读 `env.config.json`（`newbie-starter/deploy/scripts/deploy.sh:64-77`）、S3（bundle）、ECR 凭证（pull）。
- 修复方向：D3 表里加一行「取回 bundle（S3，按 `releaseId`）」，D10.2 改成「批准**前**实例上不出现该发布的任何字节或镜像层」，D10.1 的三种来源补成穷尽清单。

连带影响：本轮 **P1 归零**。§3 的 P1 表与 §10 优先级以 §12–§15 的四条追记为准；当前未闭合项共 10 条 P2（R114-01…12 中除已撤项）+ 2 条 P3（R114-13/14）。

### 本轮方法教训（写入下轮前置）

四条被撤回的 P1 有同一根因：**把「决策 / 目标态 / 意图」当成「现状陈述或字面断言」去证伪**。plan scope 评审在拆主张时，必须先给每条主张标注类型——`现状陈述` / `目标态决策` / `判据（验收条件）`——只有第一类可用「线上事实」证伪；第二类只能判「可达性与影响清单是否覆盖」；第三类只能判「可执行性与互斥性」。下一轮在 §4 的主张表里加「类型」列。

## 16. 追记 5（2026-12-21，交付后逐条复审 P2/P3）

用户提出「其余 P2 是否也都不成立」。主会话按类型逐条重审，结果：**撤回 3 条、收窄 2 条、并入 1 条、保留 5 条 P2 + 4 条 P3**。

### 16.1 撤回（3 条）

| ID | 原论证 | 为什么撤回 |
| --- | --- | --- |
| R114-09 | D8 的 checksum 判据缺输入，`release.json` 只列迁移名 | 判据的输入是 **apply 时本地镜像里的 `migration.sql`**，与今天同源（D8 自己写明「`--apply` 是机器上唯一会拉镜像的动作」），不需要 `release.json` 带 checksum。原判定读漏了这一句 |
| R114-10 | 一次性行判定标记来源未写 | D9 已写明 `restart: "no"` 渲染进 compose（`render-environment.ts:62`）；「长驻行省略 `restart` 时不可分辨」是 ADR-096 D10 与校验器（`validate-declaration.ts:123-125` 要求长驻行有 healthcheck）的边界，不是 ADR-098 的缺口。现状 `lib.sh:251-258` 用名字约定属实，但那是代码侧 debt，另记 backlog，不进本 ADR |
| R114-14 | `secretDigest` 告警无阈值/责任方/落点 | ADR 明写「这是告警，不是拒绝」（`:81`），阈值与落点属运维策略，不在发布契约范围 |

### 16.2 收窄 / 并入（3 条）

| ID | 收窄后 |
| --- | --- |
| R114-06 | 只留 **S3 bundle 留存期未定义 → D10.4（任意两次历史发布可 diff）与回滚不可执行**；删去「observe 面不含 `releaseId`」——CI 也可直接读 `deployed.json`，不是阻断点 |
| R114-11 | 只留 **`deployed.json` 的 `artifacts` 字段去向**（D6 重定义后未写留否）；`is_one_shot`、README/fixtures、宿主渲染脚本退役由 R114-07 与 ADR-097 D7 承接 |
| R114-12 | **并入 R114-07**：同为「全文取代 + 活引用无新家」 |

### 16.3 保留（P2 五条 + P3 四条）

| ID | 保留理由（可核验事实） |
| --- | --- |
| R114-07 | ADR-096 D6 明文四种拒绝 ↔ D4 删除其中三种，而关系表写「D1–D10 继续生效」；ADR-095 D5/D7/D4 同样被推翻却不在 Supersedes。**同一份 ADR 内两张表互相打脸，任何读法都绕不过** |
| R114-04 | `nightwatch` 含 backend + frontend；前端 `deploy.yml:180` 调无参 `deploy.sh`，绕过 `releaseId` 收敛整栈，影响章节只数了 backend 的 3 条 workflow |
| R114-02 | 字段收进 bundle 后，nightwatch 读 `env.config.json` 的 `lib.sh:1013-1032` 必须删或改，影响章节未列；权威源不写，实施时两边都留 |
| R114-03 | `staging-verified` 需发布提交，apply run 的 `github.sha` 是默认分支 HEAD；`{releaseId → commit}` 落点未写 |
| R114-05 | bundle 取回归属（apply 内/前）未写；D10.1「只有三种、不存在第四种」未穷尽 |
| R114-01（P3） | D1 未钉逐文件编码；一句话可补，但双端要复算，缺了就是实现自由选择 |
| R114-08（P3） | 重放对「非当前 `releaseId`」即回滚，未要求 report 标明；属体验/误操作防护，非契约破坏 |
| R114-11（P3，收窄后） | `deployed.json.artifacts` 字段去向 |
| R114-13（P3） | `release.json` 无 `schemaVersion`；镜像 digest 与 `compose.yml` 双来源不一致时无判据 |

**修正后的本轮合计**：P0 = 0，P1 = 0，P2 = 5（R114-02/03/04/05/07），P3 = 4（R114-01/08/11/13），撤回 3（R114-09/10/14），并入 1（R114-12）。

## 17. 追记 6（2026-12-21，交付后复核，用户指出 R114-07 的依据问题）

**R114-07 的立论姿势错了，P2 → P3。** 用户指出：ADR-098 是本轮要执行的新方案，ADR-096 D6 已不是可信的约束力来源，不能拿它当「被违反的条文」。

撤回的部分：

| 原论证 | 为什么不成立 |
| --- | --- |
| ADR-096 D6 要求四种拒绝，ADR-098 D4 删了三种 ⇒ 契约被破坏 | ADR-096 已被 ADR-098 取代，其条文不是独立权威；新 ADR 的 D4 是明确、具体的列举，实施者按它执行不会有行为歧义 |
| 拿旧 ADR 条文当「对方违约」的判据 | 与 §12–§15 同一个病根：把被取代的条文当成现行规范 |

修订后的 R114-07（P3，台账已改判）——**只针对 ADR-098 自己的文案**：

- ADR-098 的关系表写「ADR-096 D1–D10 继续生效」，而同一份 ADR 的 D4 删掉了 D6 四种拒绝里的三种；问题不在 ADR-096 的权威性，而在**新 ADR 自述「保留了这些」与实际删除不自洽**。
- 连带：Supersedes 清单只列 4 处，翻状态行（待办 1）时 ADR-095 D4/D5、ADR-096 D9 阶段 3 会留下悬空条款；需要一条「部分取代」的写法（逐决策号列出，而非「全文」+「D1–D10 继续」）。
- 严重度：文档卫生，不构成行为歧义（D4 的列举足够具体，实施者不会被误导）。

**唯一有实际路由后果的交叉引用从本条剥离**：ADR-095 D7（无参破窗收敛）仍被 runbook 引用，而 ADR-098 D3 的两动词把它隐含删除且未表态 —— 该点并入 **R114-04**（影响清单与破窗处置），不计在 R114-07 名下。

**再修正后的合计**：P0 = 0，P1 = 0，**P2 = 4（R114-02/03/04/05）**，**P3 = 5（R114-01/07/08/11/13）**，撤回 3（R114-09/10/14），并入 1（R114-12 → R114-07）。

## 18. 决策记录（2026-12-21，用户拍板「破窗退役」后已写入 ADR 正文）

按 ADR-098 的主旨（**身份在 CI、实例不判断内容、一次发布一个 bundle**），四条 P2 的决策与落点：

| 条目 | 决策 | ADR-098 正文落点 |
| --- | --- | --- |
| R114-02 审批要求 | 策略归宿主 `env.config.json`；bundle 字段只能加严，apply 判「本机 **或** bundle」 | D4 首段 |
| R114-03 提交落点 | 提交不进 bundle；CI 归档时写旁挂 `releases/<releaseId>/source.json`，`staging-verified` 由流水线反查 | D1 第三段、关系表 ADR-095 行、Cross-host「留存与回滚」 |
| R114-04 前端与破窗 | 前端两条流水线并入同一次 bundle 发布；**破窗退役**（无参 `deploy.sh` / `start.sh` / `--plan` 一并下线），恢复 = 对当前 `releaseId` 再 `--apply` | D3 第三段、「不做」新增一条、影响 nightwatch 段、待办 4 |
| R114-05 bundle 取回 | 取回是 `apply` 第一步（S3，按 `releaseId`）；D10.2 改「批准**之前**」；D10.1 改穷尽清单 | D3 动词表、D5 首段、D10 第 1/2 条 |

顺带闭合的 P3：R114-01（D1 写明 `canonicalJson([{path, sha256}])` 与字节序）、R114-07（Supersedes 与关系表改为逐决策号）、R114-11（影响写明 `deployed.json` 去掉 `artifacts`）、R114-13 的 `schemaVersion`（已加）。

仍未闭合：**R114-08**（重放对「非当前 `releaseId`」即回滚，未要求 report 标明）、**R114-13 的镜像 digest 双来源**（`compose.yml` 与 `release.json` 不一致时无判据）。

边界声明：本轮只改 ADR 正文（该 ADR 仍为「提议中」，按既有约定可自由重写），未改任何代码、未翻转 ADR-092/094/095/096 的状态行；`.trae` 属 prettier 忽略路径，无格式门禁影响。

## 19. 文档处置（2026-12-21，用户拍板「以 ADR-098 为定论，能删则删、不能删则整理」）

**删除 0 份。** 被取代的 ADR 一律不删（adr-routing「绝对禁止」条款：删掉后查当前契约的读者会找不到演进），设计稿与评审报告分别是论证素材与时点快照，也都不可删。处置全部落在「状态行改写 + 顶部标注」：

| 文档 | 处置 |
| --- | --- |
| ADR-098 | 状态 → **已采纳**（2026-12-21 拍板），末尾新增「更新记录」三行 |
| ADR-094 | 状态 → **被 ADR-098 取代（全文）** + 正文开头 `Superseded by:` 行 |
| ADR-095 | 状态行补「批准对象与 D4/D5/D7 由 ADR-098 取代」，两段式形态继续生效 |
| ADR-096 | 状态行补「D6 三种拒绝、D9 阶段 3、D11 由 ADR-098 取代」，D1–D4/D7/D8/D10 继续生效 |
| ADR-092 | 状态行补「D2 的 plan 输出由 ADR-098 取代」，D1 的整栈收敛唯一动词继续生效 |
| ADR-097 | 状态行补「`planRelease` 产出面由 ADR-098 取代」，包边界与校验链继续生效 |
| `designs/deploy-release-target-form-design.md` | 状态改「历史论证」，明示凡与 ADR-098 不一致处以 ADR-098 为准 |
| `environment-runbook.md` 两节 | 顶部加「现行实现 / 已取代」标注，代码迁移前仍可照做，迁移后整体失效 |
| `packages/deploy-stack/README.md` | 加 Contract transition 注：1.x 仍出 plan，勿在 plan 面上建新集成 |
| `newbie-starter/README.md` | 同一注：`plans/` / `planId` / `.sha` 属 1.x 实现，待模板迁移 |
| `nightwatch-backend` 的 `production-runbook.md` §1.7 | 顶部加同一「现行实现」标注 |
| `backlog.md` | 三条计划口径条目改写为 ADR-098 口径（前端并入同一次发布、注入进 `release.json`、平台阶段输入收窄为 `environment`/`releaseId`）；已完成的历史条目删除；「nightwatch 阶段 5」改写为「发布面迁移」并废除 `plans/` 措辞 |

判定原则：**能删 = 没有任何被采纳文档或运维路径引用它**。本次没有满足该条件的文档——ADR 被 ADR-096/097 互引，设计稿被 ADR-096/097 引用，runbook 描述的是仍在跑的代码。因此全部按「整理」处理。