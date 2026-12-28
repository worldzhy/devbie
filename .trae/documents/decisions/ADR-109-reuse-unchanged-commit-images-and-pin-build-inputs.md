# ADR-109: 发布构建——未变提交复用镜像、构建输入钉死、同提交摘要漂移显式告警

状态：已采纳
日期：2026-12-29
更新：2026-12-29 — 拍板于「落地」；nightwatch-backend 已实施，newbie-starter 仅 Dockerfile 钉死，模板流水线的跳过/断言待模板具备上一份基线后承接（见未定项）
关联：ADR-100（发布引用镜像本身，内层摘要可复现）、ADR-102（镜像身份写进 OCI label）、ADR-103 / ADR-104（发布变化清单）、ADR-105（release driver 随模板交付、宿主拥有）
Amends：无（不改 ADR-103 / ADR-104 的两侧快照契约；约束宿主 / 模板的构建与通知渲染）
Supersedes：无

## 背景

2026-12-29 staging 发布通知出现：

```
变化2（代码）: nightwatch-backend 2926315 → 2926315
动作2：重建镜像 backend、nuclei、penetration-runner、sqlmap、sslyze、web-scanner
```

- **两侧提交相同却成条**：`changes.ts` 的 `repository` 判据是 `commit` + `images[].digest` 的两侧快照（ADR-104 D1/D2）。提交没动，动的是摘要——同一提交 `2926315` 的 6 个镜像被重新构建，产出了新 digest。
- **为什么重复构建**：`release.yml` 每次发布无条件构建该仓库的 6 个镜像，不与上一份发布比较提交。
- **为什么同提交摘要会变**：构建输入未钉死——`nightwatch-backend/Dockerfile` 的 `apt-get update && apt-get install` 不钉版本、基础镜像只用浮动 tag（`node:24.13.0-bookworm-slim`、`golang:1.24-alpine`；`services/web-scanner` 与 `deploy/penetration-runner/*` 的 `python:3.12-slim`、`python:3.12-alpine`、`node:24-alpine`、`nuclei:v3.4.10` 同理），缓存未命中或上游 tag 移动即产出新摘要。ADR-100 只证明了 web-scanner 内层镜像可复现，未覆盖后端镜像。
- **为什么读不懂**：渲染层 `repository` 分支只打 `commit → commit`，不消费契约里已有的 `images[].digest`，同提交重建表现为 `A → A`，与"什么都没变"无法区分（ADR-104 背景第 2 条已点名）。
- **后果**：只改前端或 env 的发布会多出一条"代码变化"、重建并替换 6 个镜像的容器；同提交重建这一异常没有程序信号，只能靠人眼觉得怪（本次即由 `A → A` 触发排查）。

要定的是：正常发布是否重建未变提交的镜像、构建输入如何钉死、同提交摘要漂移如何被发现与表达。

## 候选方案

| 方案 | 做法 | 判定 |
| --- | --- | --- |
| A | 只修渲染层：同提交重建显示摘要差 | 否决为唯一措施：通知诚实了，但重复构建、容器重建与摘要漂移仍在 |
| B | 只钉构建输入：基础镜像 digest、apt 版本 | 不充分：每次发布仍构建 6 个镜像；新增任一未钉死步骤即静默退化 |
| C | 只跳过未变提交重建 | 不充分：强制重建、旧侧挂过渡期仍可能同提交漂移；构建本身仍不可复现 |
| D | 三层组合：未变提交复用 + 输入钉死 + 漂移显式告警 | **采纳** |

## 决策

### D1 正常发布不重建未变提交的镜像

- release 流水线在**构建前**取上一份已部署 release 的 `source.json`（当前在 bundle 组装步才取），按仓库比较 commit：某仓库 commit 与上一份 `builds[]` 相同 → 跳过该仓库全部镜像的构建，复用上一份 `facts.images.built` 的 `{reference, repository, commit}` 填入本次 release-facts。
- frontend 不在 built 仓库组内（按环境 pointer 解析，ADR-102），不受影响。
- 无上一份 sidecar、缺 `facts`、仓库首次出现 → fail-open 到构建，并打 warning 说明未复用原因。
- 显式 `force_rebuild` dispatch 入口保留；强制重建必须满足 D2（同提交产出同摘要）。
- 跳过时环境指针 tag（`$RELEASE_TAG`）与复用 digest 保持一致（回滚后再发同一提交的场景）。
- 复用不改变 `releaseId` 计算与 bundle 身份：`source.json` 的 `facts` 记录的是实际 ship 的摘要，作为下一份发布的比较基准。

### D2 构建输入钉死（可复现构建）

- 6 个镜像的基础镜像全部钉 digest：`nightwatch-backend/Dockerfile`（node、golang）、`services/web-scanner/Dockerfile`（python）、`deploy/penetration-runner/{Dockerfile,sslyze/sqlmap/nuclei 各自 Dockerfile}`。
- apt / apk 包钉版本，并清掉 `/var/log/apt`、`/var/log/dpkg.log`、`/var/cache/ldconfig/aux-cache` 等带时间戳的文件；pip / npm / go 依赖按 lock / sum 钉死，pip 加 `--no-compile`（`.pyc` 头内嵌构建时间）并在同一 RUN 里 `rm -rf /root/.cache/pip`（`--no-cache-dir` 仍会写 http-v2 缓存）；`useradd` 写入 `/etc/shadow` 的日期字段清零；geoip mmdb 固定 `BuildEpoch`（默认取当前时间）；nuclei 模板改为下载固定 release 并校验 sha256，不再 `-update-templates` 取最新。
- 构建步骤设 `SOURCE_DATE_EPOCH=0`（env + build-arg，Docker 可复现构建），导出时 `rewrite-timestamp=true` 统一镜像内文件/目录时间戳；没有它，`WORKDIR`/`COPY` 创建的目录 mtime 随构建时刻变化，层摘要仍会漂移（本地实测）。
- 验收：同 commit 以 `--no-cache` 连跑两次，平台镜像 digest 逐字节相等。
- 升级基础镜像或系统包 = 改 Dockerfile = commit 变化，发布身份自动表达，不需要同提交重建；任何新增构建步骤必须保持确定性。

### D3 同提交摘要漂移是异常，必须显式可见

- **契约不变**：ADR-104 的 `repository` 快照仍带 `images[].digest`，同提交摘要不同仍成条（事实要能表达）。
- **流水线断言**：bundle 组装后比较本次与上一份 built：同 commit 且任一 digest 变化、且非 `force_rebuild` → `::warning::`（稳定后可收紧为 fail）；`force_rebuild` 时通知保留异常标记。
- **渲染层**：`release.yml` 的 `repository` 身份行分两支：commit 不同 → 保持现行 `<subject> <before> → <after>`，不附摘要；commit 相同而摘要变 → `<subject> <commit>（同提交重建，摘要 old → new）`（多镜像时列出发生变化的镜像名）。`deploy-apply.yml` 回显同措辞。
- 不再以 `A → A` 作为金丝雀：歧义不是检测机制，检测由流水线断言承担。
- `production-runbook.md` §1.8 补读法与告警处置。

### D4 不改变的部分

- 变化清单契约（ADR-103 / ADR-104）、`releaseId` 计算、审批语义与两阶段 dispatch、apply 逐项校验、`facts` 形状。
- 一次性任务每次重跑、env 值变化单列、数据卷保留等既有语义。

## 跨宿主 / 演进检验

| 维度 | 框架层（deploy-stack / newbie-cli / 模板） | 宿主层（nightwatch 等） |
| --- | --- | --- |
| 复用判定 | 宿主流水线按 D1 实现（nightwatch 已落地：构建前 observe + fetch 上一份 sidecar、比较仓库 commit、复用 built 事实）；模板流水线待具备上一份基线后承接 | 自建流水线按 D1 实现 |
| 构建确定性 | 模板 Dockerfile 钉 digest / 版本（newbie-starter 已钉）；验收标准通用 | 宿主 Dockerfile 同标准（nightwatch 6 个镜像已钉） |
| 契约形状 | 不改：`facts.images.built` 仍带 `reference` / `repository` / `commit`，changes 仍两侧快照 | 宿主事实脚本按原形状填写复用条目 |
| 告警 | 断言在流水线（`::warning::`），可跨宿主复用（nightwatch 已落地） | 宿主渲染文案（ADR-103 D8 文案不进契约） |
| 渲染 | 不规定文案 | `repository` 同提交显示摘要差；apply 回显同措辞（nightwatch 已落地） |

## 影响

- **devbie**：本 ADR；`packages/deploy-stack` / `packages/newbie-cli` 无契约改动（若复用校验需要入口再评估）。
- **newbie-starter**：模板 Dockerfile 与 `release.yml` 构建时间戳（`SOURCE_DATE_EPOCH` / `rewrite-timestamp`）已按 D2 钉死（PR patch）；`.github/workflows/release.yml` 的跳过判定、`force_rebuild`、断言与渲染待模板 release 流水线具备上一份 `source.json` / host observe 基线后承接（ADR-105，记入模板 backlog）。
- **nightwatch-backend**：`.github/workflows/release.yml`（D1 复用、指针复原、`force_rebuild`、D3 断言与渲染）、`deploy-apply.yml` 回显、`deploy.yml` / `deploy-staging.yml` 的 `force_rebuild` 输入、6 个 Dockerfile 与 `requirements.txt`、`.trae/documents/production-runbook.md` §1.8。
- **不改变**：D4 所列。

## 未定项

- 复用基准取"已部署（observed）release 的 `source.json`"还是"最近一次归档 release"？提案：已部署，与变化清单同一基准（ADR-103 D4c），未 apply 的失败发布不成为基准。
- 断言级别：先 `::warning::`，观察一个周期后评估是否收紧为 fail。
- `force_rebuild` 入口形态：已落为 `workflow_dispatch` boolean（staging / production 的 dispatch 输入 + `release.yml` 的 `workflow_call` 输入）。
- apply 回显列全部镜像摘要差还是只列变化的（提案：只列变化的）。
- newbie-starter 模板的 `release.yml` 目前没有上一份 `source.json` / host observe 基线（release job 不触达 S3/SSM），D1 的跳过与 D3 的流水线断言待模板具备该基线后以 PR patch 承接；模板 Dockerfile 已按 D2 钉死。

## 取证

- **2026-12-29 staging 事故实证**：部署中 release 的 `source.json` 显示 `nightwatch-backend` 提交两侧均为 `2926315…`，6 个镜像中只有 `backend` 摘要移动（`53787d37891c…` → `ee7da0ebff96…`），其余 5 个未变——通知却把整组 6 个镜像都列为"重建镜像"。新渲染器对该份 `source.json` 输出 `nightwatch-backend 2926315（同提交重建，摘要 backend 53787d37891c → ee7da0ebff96）`，apply 回显为 `同提交重建，重建镜像 …（摘要 backend …）`。
- **D1 未变提交复用（staging run 52386592307）**：sha=2926315（与已部署一致）发布，6 个构建步骤全部 skipped，reuse 输出 `build_backend=false (backend commit 2926315 unchanged; reusing pinned digests)`，指针 tag 复原 6 个仓库，releaseId 仍为 `00b2f818…`，`changes: []`、`previousIdentity: true`、`baseline: previous-release`；apply replay（run 52387082400）`kind: replay`、`recreated: []`、`no service changes`，staging healthy。前端单变场景未单独造提交，等价路径（后端提交不变→不重建）由此覆盖。
- **D2 可复现与 D3 漂移（staging）**：新提交 2f1c42f 发布（run 52393546127）正常渲染 `nightwatch-backend 2926315 → 2f1c42f`；同提交 force_rebuild 首跑（run 52389200179）变化 0 项、releaseId 不变；清空 dev buildx 缓存后 fresh 构建（run 52390528586 / 52395794167）暴露三处残余漂移并修复（b56a1fa3）：geoip mmdb 的 `BuildEpoch` 默认取当前时间、pip 即使 `--no-cache-dir` 仍写 `/root/.cache/pip/http-v2`、apt 留下 `/var/cache/ldconfig/aux-cache`。修复提交 b56a1fa3 发布（run 52399759361，releaseId `2d158337…`）后再清缓存 force_rebuild（run 52401576530）：6 镜像摘要全部不变、变化清单 0 项、releaseId 仍为 `2d158337…`、无 drift 告警。过渡期漂移通知实测渲染为 `nightwatch-backend 2f1c42f（同提交重建，摘要 backend … → …、sslyze … → …、web-scanner … → …）`，日志输出 `force_rebuild rebuilt an unchanged commit; digests moved: …`。
- **D3 非 force 告警**：断言 jq 对真实侧挂/伪造同提交不同摘要输入验证输出 `backend ee7da0ebff96 → aaaaaaaaaaaa`；非 force 的 `::warning::` 实际触发留待自然发生（本次漂移均经 force_rebuild 路径）。

## 更新记录

- 2026-12-29 — 起草（提议中）。由 2026-12-29 staging 通知 `变化2（代码）: nightwatch-backend 2926315 → 2926315` 暴露，承接 ADR-103 / ADR-104 的宿主渲染与发布流水线；不改两侧快照契约。
- 2026-12-29 — 已采纳并落地：nightwatch-backend 改 `release.yml`（构建前 observe + fetch 上一份 sidecar、未变提交跳过 6 个构建并复用摘要、指针 tag 复原、`force_rebuild`、同提交漂移 `::warning::`、渲染摘要差）、`deploy-apply.yml` 同措辞、`deploy.yml` / `deploy-staging.yml` 的 `force_rebuild` 输入、6 个 Dockerfile 与 `requirements.txt` 钉死、runbook §1.8；newbie-starter 只改 Dockerfile（模板流水线无上一份基线，跳过/断言记入未定项）。
- 2026-12-29 — staging 取证暴露并修复三处残余非确定性（nightwatch-backend `b56a1fa3`）：geoip mmdb `BuildEpoch` 固定、pip 安装层清 `/root/.cache/pip`、apt 层清 `/var/cache/ldconfig/aux-cache`；清缓存 fresh 重建与已发布镜像 6 个摘要全等。
- 2026-12-29 — 通知措辞微调（渲染层，不动契约）：同提交摘要差只进待确认通知，apply 回显只写 `同提交重建，重建镜像 …`；去掉固定尾注（env 取值规则留在 runbook）；0 项时待确认写「相对上一份发布无变化」、apply 写「无变化」。
