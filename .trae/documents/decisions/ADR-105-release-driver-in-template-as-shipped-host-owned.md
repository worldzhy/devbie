# ADR-105：发布驱动进模板，但只发薄驱动

状态：已采纳
日期：2026-12-23
关联：ADR-009（模板文件归属四类）、ADR-096（`deploy/stack.yml` 是唯一发布来源）、ADR-102（一份实现 + 薄壳）、ADR-103 / ADR-104（变化清单的形状归契约、文案归宿主）、ADR-106 / ADR-107（本文自证暴露的两个缺口，均已采纳）

## 背景

框架已经有了发布模型，但缺调用它的人。

- `@devbie/deploy-stack` 提供 `renderEnvironment` / `validateDeclaration` / `release` / `changes`（ADR-096 / 097 / 103 / 104）。
- `newbie-cli` 提供 `deploy-stack release` / `render` / `image-reference`，以及 `--built-source` / `--previous-source`。
- 而"从 CI 触发一次发布"这一层——构建矩阵、推镜像、组装 bundle、归档、观察主机、发通知、两阶段审批、`apply`——只存在于 `nightwatch-backend`：`release.yml` 754 行 + `deploy-apply.yml` 522 行（2026-12-24 实测；本文所有行数均按同日实测口径）。

结果是每个新宿主都要从零写这 1276 行才能拿到框架已经定义好的发布语义，而这些行里有相当比例是 nightwatch 的供应链选择：按 `grep -ciE 'ecr|ssm|feishu|飞书|lark|staging|production|ghcr|nightwatch'` 计，`release.yml` 91 行（12%）、`deploy-apply.yml` 74 行（14%）。口径写成命令是因为它是可复算的：换一批词就换一个数。

2026-12-23 一天内通知文案被连续调整三次（动作行写法、批准人与合计、环境变量取值的呈现），这三次都只改宿主，零跨仓成本——这既是"文案属宿主"（ADR-103 D8）的证明，也暴露了另一面：没有可复用骨架，任何宿主想要同一形态都得自己重写。

模板清单（ADR-009 的四类归属，起草时 35 个受管文件，本文落地后 37 个）在真实仓库里的分叉量，2026-12-24 实测：

| 文件 | 归属 | 模板 → nightwatch | 分叉（`diff` 输出行数） |
| --- | --- | --- | --- |
| `deploy/scripts/lib.sh` | `framework-whole-file` | 一致 | 0 |
| `.github/workflows/ci.yml` | `template-shipped-host-owned` | 131 → 143 行 | 244 行 |
| `deploy/stack.yml` | `template-shipped-host-owned` | 187 → 438 行 | 486 行 |

## 决策

### D1 发布驱动进模板，归属 `template-shipped-host-owned`

不进 `framework-whole-file`。两条硬理由：

- **装不下宿主差异**。12% 的内容是 nightwatch 的云资源决策（账户、仓库前缀、密钥路径、通知通道、环境名），byte-identical 无法承载。
- **与文案归属冲突**。ADR-103 D8 定"措辞属宿主"；一旦进 byte-identical 清单，一次文案微调就等于 starter PR + 每个宿主 `template update` + 提交，2026-12-23 的三次微调会变成三轮跨仓动作。

进 `template-shipped-host-owned`：`newbie create` 发一次，之后宿主拥有，`template update --check` 不比较——与 `ci.yml`、`deploy/stack.yml`、`Dockerfile`、`.githooks/*` 同一机制（ADR-009）。

### D2 模板只发薄驱动，不复制 nightwatch 的实现

薄驱动的判据是"只做框架已有能力之间的接线"：

| 事 | 谁做 |
| --- | --- |
| 镜像矩阵、compose 行、env 键集合 | 从 `deploy/stack.yml` 推导（ADR-096 D1/D5），模板不另写一份 |
| bundle 组装、身份计算、清单与盘点 | 调 `@devbie/deploy-stack` / `newbie-cli deploy-stack`，模板不重算 |
| 通知的渲染与排版 | 留在驱动的 jq / printf 里，宿主可改 |
| 镜像仓库（ECR / GHCR）、密钥来源（SSM / Secrets Manager / Actions secrets）、通知通道（飞书 / Slack / PR 评论）、审批模型（两阶段 dispatch / environment 保护） | 宿主决定 |

上表就是判据：凡左列已归框架的事，模板不得重算；凡归"宿主决定"的事，模板不得代替。体量是结果不是约束——实测 539 行（代码 417、注释与空行 122），对比 nightwatch 的 1276 行是 -58%；超出起草时写的 300 行参考值的部分集中在 apply 半段的框架通道必需步骤（宿主脚本归档与提升约 40 行、SSM 下发与等待约 45 行、身份由变量生成约 20 行）。nightwatch 的 `penetration-runner` gate、`readiness` 行集合、`bundle` 归档到 S3 等专属段落不进模板。

### D3 模板版本必须自证可跑

模板里的驱动要能在 `newbie-starter` 自身跑通一次（它的 `deploy/stack.yml` 与 `deploy/scripts/*` 已经齐全），并把"跑通需要配哪些 secrets / vars"写进模板文件的头部注释。没有自证可跑的驱动不发放——否则新宿主 `newbie create` 拿到的是一份需要重构才能用的半成品。

### D4 镜像默认 GHCR；bundle 与 apply 沿用框架已有的通道

镜像层面：模板默认推 GitHub Container Registry，`GITHUB_TOKEN` 即可，`newbie create` 后按 D3 配好就能跑。ECR / 私有仓库是宿主的替换项，写进驱动头部注释，不给多套分支实现——模板不是多后端适配层。

镜像仓库是这条流水线上唯一可自由选择的一层。宿主脚本（`deploy/scripts/lib.sh`、`deploy/scripts/deploy.sh`，归属 `framework-whole-file`）已经把发布通道写死成 AWS：环境密钥读 Secrets Manager、bundle 从 `s3://<RELEASE_BUCKET>/releases/<releaseId>/` 取、宿主脚本经 `/<app>/<env>/host-scripts` 的 SSM 参数下发、apply 由 `ssm send-command` 触发、应用记录写回 `/<app>/<env>/release-id`。模板驱动沿用这条通道，不另造一条：第二条通道只会成为脚本之外的半套实现，且违反 D2「只做框架已有能力之间的接线」。

由此，模板的 apply 半段需要一份 AWS 角色（`aws-actions/configure-aws-credentials` 的 OIDC 假定），这是框架脚本的既有前提，不是本次新增的多后端适配。

### D5 分叉没有检测，这是接受的代价

`shipped-host-owned` 不参与 `template update --check`，所以"模板改进了驱动"不会自动到达宿主，只能以 PR patch 形式人工送达（同 ADR-096 D2 对 `stack.yml` 的做法）。这与 D1 是同一枚硬币：宿主拥有文案与供应链的自由，代价是没有强一致。

可接受的理由：驱动出错的代价（发布失败）在 CI 里立刻可见，不需要靠模板比对发现；而强一致会让宿主为了改一句文案就要走跨仓流程。

### D6 不做：把渲染下沉进 deploy-stack

一个自然的替代是把 `changes` → 通知行数组的渲染放进 `@devbie/deploy-stack`，宿主只打印。否决理由：那会把"改一句文案"升级成 npm 发版 + 三仓 pin 更新，比 starter PR 更重，且与 ADR-103 D8 的归属相反。

### D7 审批用 `environment` 保护，清单在批准前可见

不用 nightwatch 那套"两次手动 dispatch"（先 `Deploy (staging release)` 再 `Deploy (apply)`）。模板给一条流水线、一次触发：

```
release job（无 environment）→ 构建、组装、打印变化清单到 job summary 与通知
apply job（environment: 输入值，需 required reviewers）→ 等待批准后执行
```

审批人先看到清单，再批准第二个 job——语义与两阶段 dispatch 等价，但少一次人工触发、少一份"待确认"状态需要人记得回来点。`environment` 名（`staging` / `production`）由宿主创建，模板只按输入引用。

### D8 模板共两个文件

`.github/workflows/release.yml`（`workflow_call` 实现）+ `.github/workflows/deploy.yml`（唯一入口，`environment` 作输入）。不发明 `deploy-staging.yml` / `deploy-production.yml` 两个薄壳（ADR-102 在 nightwatch 里那样做是因为它有两个各自带 gate 的触发入口，模板没有这些 gate）。

### D9 `apply` 的目标必须同时带环境与应用身份

`apply` 半段用 `--targets Key=tag:Environment,Values=<env>` 选机器。这个谓词是 region 级、且不认识应用：同区第二个应用只要也打 `Environment=staging`，一次 `send-command` 就同时下发到两台。命中本身不写盘（对方机器上 `INSTALL_ROOT/scripts/deploy.sh` 不存在，脚本首行守卫即退出），但判定会坏——`list-command-invocations` 的 `CommandInvocations[0]` 没有排序保证，绿 run 可能取自别人的机器。

目标改成两个谓词的 AND —— `Environment=<env>` 与 `App=<APP_NAME>`，写在**同一个** `--targets` 后面（`--targets "Key=tag:Environment,Values=<env>" "Key=tag:App,Values=<APP_NAME>"`）；宿主的实例必须同时带这两个 tag。这是 D4「沿用框架通道」的收紧，没有新增通道。

- **重复 flag 不是 AND**：`--targets A --targets B` 会被 CLI 合并成**一个** target，同一 key 后者覆盖前者，命令只按最后一个谓词下发——一次 staging apply 会命中所有 `App=<APP_NAME>` 的机器（含生产）。只有单 flag 双值或 JSON 数组才是服务端的 AND。本文 2026-12-23 版按重复 flag 写、并据此得出过"AND 成立"的结论，两者都已作废（实测见「取证」）。
- **为什么不用现成的 `Name` / `Role` tag**：两者都是显示性命名（`Name=<app>-<env>`、`Role=<app>-<env>`），改一次机器名就换了一次发布目标；`App` 是专为"这台机器属于哪个应用"存在的谓词，语义与用途一致。
- **为什么不是"一个 region 只跑一个应用"**：隔离度只差这一步——写状态的地方早已带 `APP_NAME`（`/<APP_NAME>/<env>/…`、`<APP_NAME>/<env>/env`、`<APP_NAME>-<env>-release-…`），唯独"选哪台机器"没带。补上这一维后，同区多应用共存不需要额外约定。
- **影响面**：模板 `deploy.yml` 头部把"宿主侧两个 tag"写进首跑配置清单；部署角色的 `ssm:SendCommand` 条件应同步收窄到 `ssm:resourceTag/App`，否则 IAM 仍允许跨应用下发（模板不发 IAM，这条写在驱动注释里作为宿主要求）。`nightwatch` 自持驱动已同步收紧——`deploy/aws/environment.yml` 补 `App` tag、`shared.yml` 两个 deployer 角色的 `ssm:SendCommand` 条件补 `ssm:ResourceTag/App`、`release.yml` / `deploy-apply.yml` 三处 target 改双谓词——此前的残留窗口已关闭。

## 边界（不是缺陷，是范围）

- **不保证各宿主通知形态一致**。模板给出的是"一条能跑的"，不是"唯一的形态"。
- **不抽象云厂商**。模板默认 GHCR；ECR、私有 registry、S3 归档都是宿主替换项。
- **不承载宿主的部署前置检查**。penetration gate、业务 readiness、前端指针校验属宿主。
- **不覆盖回滚**。回滚沿用各宿主的镜像 tag 机制（ADR-012），模板只发前进方向。
- **`nightwatch-backend` 的驱动形态不由本文收敛**：它自持驱动、已在 `shipped-host-owned` 的语义之外自行演化，收敛与否是独立决定；本文只同步了 D9 的目标谓词（安全相关，同日落地）。

## 跨宿主 / 演进检验

| 维度 | 框架层（devbie / newbie-starter） | 宿主层（nightwatch 等） |
| --- | --- | --- |
| 清单形状 | `deploy-stack` 的 `changes[]` / `coverage`（ADR-103 / 104） | 只读，不重算 |
| 驱动归属 | 模板发一次（`shipped-host-owned`） | 拥有，可任意改 |
| 镜像矩阵 | 从 `stack.yml` 推导 | 同左，可在驱动里加过滤（如只重建变更的镜像） |
| 镜像仓库 | 默认 GHCR + `GITHUB_TOKEN` | ECR / 私有 registry，自行替换 |
| 密钥来源 | Actions secrets（默认） | SSM / Secrets Manager / 混合 |
| 通知 | 驱动内渲染，可改 | 飞书卡片 + 审批两阶段（nightwatch 专属） |
| 审批 | `environment` 保护（默认） | 两阶段 dispatch + 变化清单待确认（ADR-102 / 103） |
| 一致性 | 不检测分叉 | 以 PR patch 接收改进 |

## 影响

- **`packages/newbie-cli`**：`TEMPLATE_FILES` 增两条 `template-shipped-host-owned`（`.github/workflows/release.yml`、`.github/workflows/deploy.yml`）；`newbie create` 的分发清单随之增加，需要确认 `create` 按 ownership 全量分发而不是只发 `framework-*`。
- **`newbie-starter`**：新增两份薄驱动 + 头部注释里的配置清单（secrets / vars / environment）；`ci.yml` 里加一条"驱动可解析"的语法检查（`bash -n` / `actionlint`）。
- **`nightwatch-backend`**：不受影响（`shipped-host-owned` 不参与 update 比较）。
- **文档**：`AGENTS.md` 的 framework 块补一行"发布驱动是模板一次性发放、宿主拥有"。
- **`newbie create` 出来的新项目**：分发路径是整树复制，两个 workflow 随模板落地；首次发布只需按文件头注释配好变量与环境，不需要改驱动。
- **后续（本文自证暴露的两个缺口）**：宿主引导入口与私有仓库镜像凭证另有独立决定，分别是 ADR-106 与 ADR-107（均已于 2026-12-24 采纳）；两篇落地后 `TEMPLATE_FILES` 的条数由两条变三条。

## 取证

2026-12-23 落地验证（`newbie-starter` dev 工作树）：

- **release 半段端到端跑通**。从 `release.yml` 原样抽出「Build and push the images」「Assemble the release facts」「Assemble the bundle」三个 `run` 块，用一个只模拟 `docker buildx` 的桩（`build --push --metadata-file` 写摘要、`imagetools inspect` 回摘要）在容器里连跑：生成 `releaseId 404c5144…` 的 bundle（`Caddyfile` / `compose.yml` / `env.keys.json` / `members.json` / `release.json` / `runtime-images.json` 六件），变化清单 10 条、两行形态（`变化N（类）: 身份` + `动作：…`），`approvalRequired=true`、`coverage.baseline=none`。首跑暴露并修掉一处真实缺陷：`prisma/migrations` 不存在时 `for` 循环的退出码经 `pipefail` 毒化整个 facts 步骤（已改为 `find`/`ls` + `|| true` 的取数函数）。
- **语法门**：`ci.yml` 新增的「Deploy driver syntax」步骤抽出 23 个 `run` 块全部通过 `bash -n`（`${{ … }}` 先替换为占位）。
- **归属登记**：用工作区 `newbie-cli`（未发布）对 `newbie-starter` 跑 `template update --check --template-path .` → 「Ownership registry is complete for every template file」。仓库自带的 `npm run check:template` 当时仍红，因为已发布的 `@devbie/newbie-cli` 1.35.1 还不认识这两个文件；1.36.0 发布、模板锁到 1.36.0 后同一条命令转绿（证据见 `.trae/documents/references/dependency-compatibility.md`）。
- **声明校验**：`npx newbie doctor` 0 error。
- **模板自证过程中发现的既有缺陷**：`deploy/stack.yml` 声明了 `frontend`（`image: { build: frontend }`），而本仓库没有任何 frontend 源码，release facts 因此永远凑不齐该镜像。已删除该行——发布事实只钉「本仓库真的构建的东西」。

2026-12-24 真实全链路自证（`newbie-starter` + 同一 AWS 账号里另建的一套临时资源，跑完已清理）：

- **触发与结果**：`Deploy` dispatch（`ref=dev`、`environment=staging`）→ release job 1m54s 成功 → apply job 等批准，批准后 90s 内 `Success`。`releaseId affb93781503163710559bdc5f45890dbdb4bce7c423650a9490a1b834c73311`。
- **归档**：bundle 六件落 `s3://<RELEASE_BUCKET>/releases/<id>/`（`Caddyfile` / `compose.yml` / `env.keys.json` / `members.json` / `release.json` / `runtime-images.json`），host-scripts 的 tar.gz 与 json 落 `host-scripts/<id>.*`，`/<app>/<env>/host-scripts` 与 `/<app>/<env>/release-id` 两条参数都写入。
- **变化清单** 10 条（`caddy`、`postgres` 两个上游镜像、Newbie Starter 代码、7 个 env 键），首跑 `coverage.baseline=none`，两行形态在 job summary 里可读。
- **宿主侧**：`/opt/<app>` 落地 `compose.yml`、`Caddyfile`、`env.keys.json`、`release.json` 与 `scripts/`；`events.jsonl` 记 `kind=apply`、`approval.by=worldzhy`、`approval.ref=<run url>`；`deployed.json` 记五个服务的容器与 digest 引用；日志出现 `readiness gate passed: backend caddy db-seed postgres postgres-migrate`，三个常驻容器 `Up (healthy)`，两个 one-shot 退出 0（模板没有 `prisma/migrations`，`prisma migrate deploy` 仍成功建出 `_prisma_migrations`）。
- **SSM 目标的谓词语义（2026-12-24，同区两套 nightwatch 主机 `Environment=prod` / `staging`，都带 `App=nightwatch`）**：重复 flag 的 `staging + App=nightwatch` 命中 **2 台**（"只剩最后一个谓词"的表现）；单 flag 双值的 `staging + App=nightwatch` 命中 **1 台**，`staging + App=not-nightwatch` 命中 **0 台**，`staging + Name=nightwatch-prod`（两条件不可能同时成立）命中 **0 台**；JSON 数组与单 flag 双值一致。本文 12-23 版据以得出"AND 成立"的那次观察（临时主机是唯一带 `App` tag 的机器，双谓词只产生 1 条 invocation）与"只剩最后谓词"完全一致，不构成证据，见 D9。
- **清理**：空桶 → `delete-stack`（`DELETE_COMPLETE`）→ 删两条 SSM 参数 → `Project=bdrill-20261224` 的 tag sweep 无残余 → GitHub 仓库的 vars / secret / environment 全部归零；同区另一套应用的 prod/staging 主机全程未动（只读盘点）。一次性产物 `ghcr.io/worldzhy/newbie-starter/backend` 未删：删除需要 `delete:packages` scope，现有凭据都没有，按公开包留档。
- **仍属宿主缺口（不是驱动缺陷）**：模板不发行 host 引导入口（没有 `deploy/aws/*`、没有 UserData），virgin host 上的 `/opt/<app>/scripts/deploy.sh` 与 `env.config.json` 必须由宿主自己落地——nightwatch 用它的 `bootstrap.sh`，本次用一次性 CFN + SSM 脚本补齐，两者等价。缺口本身的决定见 ADR-106。
- **GHCR 默认通道的前提**：`GITHUB_TOKEN` 推的包从**公开仓库**继承 public 可见性，宿主的匿名 `docker compose pull` 才成立；私有仓库需要一个模板未发行的 registry 凭证路径（`lib.sh` 的 `ecr_login` 对非 ECR 引用直接跳过）。缺口本身的决定见 ADR-107。

## 更新记录

- 2026-12-23 — 起草。承接 2026-12-23 通知文案三次微调的观察：文案确属宿主，但驱动没有任何可复用骨架；据此在 ADR-009 的四类归属里选 `shipped-host-owned`，并把"只发薄驱动"写成硬约束。
- 2026-12-23 — 两处边界按"怎么简洁干净怎么选"拍板：审批走 `environment` 保护 + 同一次 run 内先出清单再等批准（D7，取代 nightwatch 的两次手动 dispatch），模板只发实现与一个入口两个文件（D8）。
- 2026-12-23 — 采纳。落地前核对了两件与本文假设相关的事实：`newbie create` 是整树复制（`runCreate` → `fs.cp`，与 ownership 类别无关），所以新增两条 `TEMPLATE_FILES` 只是登记、不改分发；`deploy/scripts/lib.sh` 的 bundle/apply 通道已是 AWS，据此把 D4 拆成"镜像可换、通道沿用"两段。
- 2026-12-24 — `apply` 的 SSM target 从单谓词 `Environment` 收紧为 `Environment` + `App` 双谓词。起因是自证方案讨论中暴露的缺陷——单谓词按 region 选机器，同区第二个应用会被隔壁应用的发布命中，而判定只读 `CommandInvocations[0]`。
- 2026-12-24 — 更正：上面这条原先写的"两个 `--targets` 谓词的 AND"是错的。实测重复 flag 会被 CLI 合并成一个 target（后者的 key 覆盖前者），命令只剩最后一个谓词；AND 必须写在同一个 `--targets` 里（双值或 JSON 数组）。据此改了模板 `deploy.yml`、nightwatch 三处 target，并把上一版"AND 语义成立的现场验证"降级为"与最后谓词覆盖一致"。
- 2026-12-24 — 整理（不改变任何决策）：补记内容提升为 D9，证据归入「取证」，同一处错误不再叙述三遍；D2 的"≤300 行"改为可判定的性质判据，原目标与实测（539 行）的出入写进正文而不是只留在记录里；nightwatch 行数、宿主词汇占比、模板分叉量按同日实测刷新（1276 行、91 + 74 行、244 + 486 行），并写明口径是可复算的命令。