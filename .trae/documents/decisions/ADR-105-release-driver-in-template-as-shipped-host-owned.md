# ADR-105：发布驱动进模板，但只发薄驱动

状态：提议中
日期：2026-12-23
关联：ADR-009（模板文件归属四类）、ADR-096（`deploy/stack.yml` 是唯一发布来源）、ADR-102（一份实现 + 薄壳）、ADR-103 / ADR-104（变化清单的形状归契约、文案归宿主）

## 背景

框架已经有了发布模型，但缺调用它的人。

- `@devbie/deploy-stack` 提供 `renderEnvironment` / `validateDeclaration` / `release` / `changes`（ADR-096 / 097 / 103 / 104）。
- `newbie-cli` 提供 `deploy-stack release` / `render` / `image-reference`，以及 `--built-source` / `--previous-source`。
- 而"从 CI 触发一次发布"这一层——构建矩阵、推镜像、组装 bundle、归档、观察主机、发通知、两阶段审批、`apply`——只存在于 `nightwatch-backend`：`release.yml` 745 行 + `deploy-apply.yml` 519 行。

结果是每个新宿主都要从零写这 1264 行才能拿到框架已经定义好的发布语义，而这些行里有相当比例是 nightwatch 的供应链选择：`release.yml` 有 131 行（18%）写到 ECR / SSM / 飞书 / staging / production / 具体镜像名，`deploy-apply.yml` 是 73 行（14%）。

2026-12-23 一天内通知文案被连续调整三次（动作行写法、批准人与合计、环境变量取值的呈现），这三次都只改宿主，零跨仓成本——这既是"文案属宿主"（ADR-103 D8）的证明，也暴露了另一面：没有可复用骨架，任何宿主想要同一形态都得自己重写。

模板清单现状（ADR-009 的四类归属，35 个受管文件）在真实仓库里的分叉量：

| 文件 | 归属 | 模板 → nightwatch | 分叉 |
| --- | --- | --- | --- |
| `deploy/scripts/lib.sh` | `framework-whole-file` | 一致 | 0 |
| `.github/workflows/ci.yml` | `template-shipped-host-owned` | 88 → 143 行 | 189 行 |
| `deploy/stack.yml` | `template-shipped-host-owned` | 210 → 438 行 | 444 行 |

## 决策

### D1 发布驱动进模板，归属 `template-shipped-host-owned`

不进 `framework-whole-file`。两条硬理由：

- **装不下宿主差异**。18% 的内容是 nightwatch 的云资源决策（账户、仓库前缀、密钥路径、通知通道、环境名），byte-identical 无法承载。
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

目标体量 ≤300 行（对照 nightwatch 的 1264 行）。nightwatch 的 `penetration-runner` gate、`readiness` 行集合、`bundle` 归档到 S3 等专属段落不进模板。

### D3 模板版本必须自证可跑

模板里的驱动要能在 `newbie-starter` 自身跑通一次（它的 `deploy/stack.yml` 与 `deploy/scripts/*` 已经齐全），并把"跑通需要配哪些 secrets / vars"写进模板文件的头部注释。没有自证可跑的驱动不发放——否则新宿主 `newbie create` 拿到的是一份需要重构才能用的半成品。

### D4 默认镜像仓库用 GHCR

模板默认推 GitHub Container Registry：无云依赖、`GITHUB_TOKEN` 即可，`newbie create` 后按 D3 配好就能跑。ECR / 私有仓库是宿主的替换项，写进驱动头部注释，不给多套分支实现——模板不是多后端适配层。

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

## 边界（不是缺陷，是范围）

- **不保证各宿主通知形态一致**。模板给出的是"一条能跑的"，不是"唯一的形态"。
- **不抽象云厂商**。模板默认 GHCR；ECR、私有 registry、S3 归档都是宿主替换项。
- **不承载宿主的部署前置检查**。penetration gate、业务 readiness、前端指针校验属宿主。
- **不覆盖回滚**。回滚沿用各宿主的镜像 tag 机制（ADR-012），模板只发前进方向。
- **`nightwatch-backend` 本次不动**：它已在 `shipped-host-owned` 的语义之外自行演化，收敛与否是独立决定。

## Cross-host check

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

## 取证

待落地后补：在 `newbie-starter` 上按模板驱动跑一次完整发布（GHCR + Actions secrets），并记录 `newbie create` 出来的新项目首次发布是否需要改驱动才能跑。

## 更新记录

- 2026-12-23 — 起草。承接 2026-12-23 通知文案三次微调的观察：文案确属宿主，但驱动没有任何可复用骨架；据此在 ADR-009 的四类归属里选 `shipped-host-owned`，并把"只发薄驱动"写成硬约束。
- 2026-12-23 — 两处边界按"怎么简洁干净怎么选"拍板：审批走 `environment` 保护 + 同一次 run 内先出清单再等批准（D7，取代 nightwatch 的两次手动 dispatch），模板只发实现与一个入口两个文件（D8）。