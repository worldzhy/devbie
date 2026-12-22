# ADR-102：发布链只有一份实现，镜像身份从可变 tag 换成 OCI label

状态：已采纳（2026-12-23 用户拍板：按工程画像自行定形态）
日期：2026-12-23
关联：ADR-082（双环境重建与发布门禁 A1）、ADR-098（发布契约是身份）、ADR-099（运行期镜像也随发布）、ADR-100（发布引用镜像本身）、ADR-101（空白主机到可服务）
Supersedes：ADR-082 中"两个环境各要一份发布工作流文件"的隐含做法（决策内容不变，承载方式改变）

## 背景

### 现象：一次生产发布连续失败三次，全部卡在同一个判据

2026-12-22 生产发布的实际时间线（run 编号来自 nightwatch-backend / nightwatch-frontend）：

| 时间 (UTC) | 动作 | 前端镜像 tag 状态 |
| --- | --- | --- |
| 11:16 | prod 构建（main `38369689`） | `[prod, 38369689, 7537f951]` |
| 15:25 | staging 构建（`7537f951`） | `7537f951` 被挪到 staging 镜像 |
| 17:06 | 生产 release `51117354637` | 失败：prod 镜像只剩 `[prod, 38369689]`，staging 记录要 `7537f951` |
| 17:16 | 重建 staging（`38369689`） | `38369689` 被挪到 staging 镜像 |
| 17:24 | 生产 release `51121981416` | 失败：prod 镜像只剩 `[prod]` |
| 17:25 | 前端 prod 构建 `51122514600` | 被自己的门禁拒绝：staging 记录 `38369689` ≠ PR head `7537f951` |
| 17:31 / 17:34 | staging 重建 `7537f951` + apply | 记录回到 `7537f951` |
| 17:36 | 前端 prod 构建 `51124640098` | `[prod, 7537f951, 38369689]` |
| 17:37 | 生产 release `51124899402` | 成功，`releaseId 8195e92a…` |

三次失败没有一次是构建真的坏了：镜像内容每次都对，坏的是**判据的载体**。一个 `<sha>` tag 在同一 ECR 仓库里被两个环境交替写，而门禁把"这个 tag 在不在"当成"这个镜像是不是那个提交"的证据。谁最后构建，谁的 tag 就赢，验签结论随之翻转。

同一个 commit 必须构建两次是刻意的（ADR-098 D1/D3）：`NEXT_PUBLIC_*` 在构建时内联，staging 与 prod 的地址与 token 不同，产物 digest 必然不同。**必须不同的是构建输入，不该不同的是命名与判据。**

### 现象二：同一套逻辑抄了两份

| 仓 | prod 文件 | staging 文件 | 步骤数 | 不同处 |
| --- | --- | --- | --- | --- |
| nightwatch-backend | `deploy.yml` 648 行 | `deploy-staging.yml` 641 行 | 各 21 步 | 只有头 2 步（门禁） |
| nightwatch-frontend | `deploy.yml` 176 行 | `deploy-staging.yml` 142 行 | 各 9 步 | 只有头 2 步（门禁） |

后端从"配置 AWS"到"发飞书通知"的 19 步逐字重复。代价已经发生：给 `deploy.yml` 的 CI 门禁加 `id: gate` 时，staging 里同名步骤根本没有 `id`，只能事后补一次（`a41aee4a`）。两份文件的漂移不是理论风险，是已经在发生的事。

当时的拆分动机是 ADR-082 B1 用 GitHub Environment 承载 OIDC 信任边界，误以为环境隔离需要文件隔离。本仓已经反证过：`deploy-apply.yml` 一个文件承载两个环境（`environment: ${{ inputs.environment == 'prod' && 'production' || 'staging' }}`）。Environment 是可参数化的，不需要第二个文件。

## 候选方案

| 方案 | 内容 | 结论 |
| --- | --- | --- |
| A 保持两份文件，写清发布顺序 | 把今天的成功顺序写进 runbook，靠纪律避免乱序 | 不采纳：顺序不是机制。任何一次单独的 staging 重建都会把 tag 抢走 |
| B 合并成单个文件，全部用 `inputs.environment` 分支 | 文件数最少，同 `deploy-apply.yml` | 部分采纳：实现层合并，但 `push`（prod）与带 `sha` 的 `dispatch`（staging）两种触发混在一个 job 的 `if` 里，可读性差 |
| C 薄触发壳 + `workflow_call` 实现文件，身份改用 OCI label | 每个仓一份实现，两个壳只声明触发与环境门禁 | 采纳 |
| D 身份改用 buildx attestation（provenance 里的 `vcs:revision`） | 不依赖 tag，读 provenance | 不采纳：`vcs:revision` 属 BuildKit 的 provenance 格式而非 OCI 标准字段，取法随 builder 版本变；label 是 OCI 标准，`grep` 得到 |

## 决策

### D1 每个仓只有一份发布实现

- `nightwatch-backend/.github/workflows/release.yml`（`workflow_call`）承载：7 个镜像构建、解析前端镜像、组装 bundle、观察主机、归档 bundle、归档主机脚本、发通知。
- `nightwatch-frontend/.github/workflows/image.yml`（`workflow_call`）承载：ECR/ECR Public 登录、构建参数解析、buildx 构建与推送。
- `deploy.yml`（prod）与 `deploy-staging.yml`（staging）退化为薄壳：只声明 `on`、`environment`、`concurrency` 与环境专属门禁，然后 `uses: ./.github/workflows/<impl>.yml`。
- 判据：薄壳里不允许出现构建、归档、通知步骤。允许出现的只有"这个环境凭什么发"。

### D2 tag 不再承担身份，身份写进 label

- 构建时写入 OCI 标准 label：`org.opencontainers.image.revision=<完整 commit>`，另加 `org.opencontainers.image.source=<仓库 URL>`。
- tag 只保留两类人类指针：环境指针 `staging` / `prod`，以及带环境前缀的提交指针 `staging-<sha>` / `prod-<sha>`。**同一个键永不被两个环境写**——这是今天三次失败的直接原因。
- 门禁与解析一律读 label：谁是"staging 验证过的那个前端提交"，由 `prod` 指针指向的镜像自己回答，与"谁最后构建"无关。
- 后续可观察性：`prod` 指针被重新指向（回滚）不会改变 label 的答案，因为 label 是构建产物的一部分。

### D3 门禁方向不变，只是判据换载体

- ADR-082 A1 保持：staging 是门禁，`/nightwatch/staging/release` 仍是唯一事实源；生产 release 要求 staging 记录与 PR head 一致。
- 变更的只有一处：生产 release 校验前端镜像时，从"`prod` 镜像的 tag 集合里有没有记录中的 sha"改为"`prod` 镜像的 `org.opencontainers.image.revision` 是否等于记录中的 `frontendSha`"。
- fail-closed 性质不变：label 缺失或不等即拒绝，且报错要说明读到的是什么。

### D4 构建参数显式化，Dockerfile 默认值不再承担环境语义

`nightwatch-frontend` 的 `Dockerfile` 里 `NEXT_PUBLIC_BASE_URL` / `NEXT_PUBLIC_BACKEND_ORIGIN` / `NEXT_PUBLIC_FRONTEND_MONITOR_ENDPOINT` 的默认值是生产值，staging 靠覆盖、prod 靠默认——这条隐式契约让"两个环境到底传了什么"必须读 Dockerfile 才能回答。`image.yml` 改为四个值全部显式传入，两个环境各自声明自己的值。

### D5 不动的部分

ADR-098 的两段式（release 与 apply 分离）、bundle 身份（`members.json` + 逐文件 sha256）、ADR-099 的扫描期镜像、ADR-100 的平台 digest pin、ADR-101 的 `boot.json` / `host-scripts` 接力，全部保持。本决策只改"谁写 workflow"和"身份写在哪"，不改发布契约。

## Cross-host check

| 维度 | 框架层（devbie + newbie-starter） | 宿主层（nightwatch-backend / nightwatch-frontend） |
| --- | --- | --- |
| bundle 身份 | 不变（`members.json`，ADR-101 D3） | 不变 |
| 镜像身份 | 不涉及；`newbie deploy-stack image-reference` 只把 index 收窄到平台 digest | 新增 label 写入与读取，归两个宿主的 workflow |
| 门禁 | 不涉及 | 判据从 tag 改 label，写在各仓薄壳 |
| 实现复用 | 不涉及 | `workflow_call` 是 GitHub 机制，不进框架模板 |

## 影响

- **nightwatch-frontend**：新增 `image.yml`；`deploy.yml` / `deploy-staging.yml` 退化为薄壳；Dockerfile 默认值保留但不再被 prod 依赖。
- **nightwatch-backend**：新增 `release.yml`；`deploy.yml` / `deploy-staging.yml` 退化为薄壳；`deploy.yml` 的前端校验改读 label。
- **迁移**：`prod` / `staging` 指针不变，所以重建实例的引导路径（ADR-098 D4 从环境 tag 解包脚本）不受影响。历史镜像没有 `revision` label，故生产 release 必须在其后重新构建一次前端镜像才能通过新判据——一次性的，不是常规步骤。

## 待办（按序）

1. ~~写实现文件与薄壳（两仓）。~~ 完成（frontend `image.yml`、backend `release.yml`，两仓薄壳各约 90 行）。
2. ~~`actionlint` 校验全部 workflow。~~ 完成（仅剩既有文件的 shellcheck 提示）。
3. ~~staging 实跑一轮。~~ 完成：release `51134219891` / `51137367824`，apply 成功，记录 `frontendSha ac5eb784`。
4. ~~生产实跑一轮。~~ 完成：release `51138775690`（`releaseId 7028f7c0…`）、apply `51139529442`，`/healthz`、`/api/health/live`、首页均 200。
5. ~~runbook 的发布顺序段落改为"顺序不再是约束"。~~ 完成（§6 第 3 条）。

遗留一项（不阻塞）：薄壳里的环境门禁失败目前只走 GitHub 的 `::error::` 与 run 页面，不再经飞书——按 D1，通知不进薄壳。若需要，抽一个公共 notify action，而不是在两个壳里各写一份。

## 更新记录

- 2026-12-23 — 起草并采纳。依据是 2026-12-22 一次生产发布的三次失败：镜像内容始终正确，失败全部来自 `<sha>` tag 被两个环境交替写，以及两份 workflow 各写一套 tag 契约。
- 2026-12-23 — 落地并验证。实现中发现一处必须写明：生产镜像 checkout 的是 merge commit，但身份要标**被 staging 验证过的 PR head**（dev → main 的合并携带同一棵树），因此 `image.yml` 把 `revision` 与 `sha` 分成两个输入；否则新判据会把"合并提交 ≠ PR head"读成不匹配。