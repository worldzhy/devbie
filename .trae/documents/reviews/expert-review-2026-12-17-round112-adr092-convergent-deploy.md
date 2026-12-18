# Expert Review Round 112 — devbie ADR-092（收敛式部署）

- 日期：2026-12-17
- scope：`plan: devbie/.trae/documents/decisions/ADR-092-convergent-deploy-on-single-host-compose.md`
- 结论口径：逐主张判定 成立 / 不成立 / 部分成立 / 证据不足；方案外新发现按 P0/P1/P2 定级

## 1. 锚点

评审开始 2026-12-17T20:39:59+0800，结束 2026-12-17T20:58+0800（Asia/Shanghai）。

| 仓 | branch | HEAD | 工作树 | 说明 |
| --- | --- | --- | --- | --- |
| devbie | dev | `4dc842a0` | dirty 2：`.trae/documents/backlog.md`、`.trae/documents/decisions/ADR-092-*.md` | 被审文档本身即为 dirty 版本 |
| nightwatch-backend | dev | `a45fe698` | clean | 被审实现面 |
| nightwatch-frontend | dev | `2fe08b63` | clean | 被审实现面 |
| newbie-starter | dev | `8dffeae` | clean | 框架真源（deploy 脚本与 compose） |

被审文档 dirty 的影响：`git diff --stat` 显示本轮脏改动 37 行，全部落在「落地步骤」（第 68–74 行）与「取证」新增小节；D1–D3、不做、后果、迁移触发条款与 HEAD 版本逐字相同。因此**决策正文结论对 HEAD 成立**，涉及落地步骤与核查表的结论标记 **provisional（工作树版本）**。

## 2. 范围与方法

- 主张清单：从 ADR 全文拆出 18 条可检主张（C1–C18），每条映射依赖路径或命令。
- 取证：主会话逐主张读码并执行计数命令；所有数字均附产出命令。
- 反驳轮：一个无共享上下文的独立代理（general-purpose），只接收「结论 + file:line」，不接收主会话推理；另一检索代理只回证据片段。两者与主会话同一基础模型，独立性为部分独立。
- 裁决：反驳意见由主会话读原文裁决，依据写入 §7。

## 3. 结论摘要

ADR-092 对**现状**的描述基本准确（背景三条、计数、现状判定均可复现），但作为**待执行的决策**有 4 条 P1，全部集中在「落地步骤是否自洽」与「跨仓状态归属」：引用不可解析、D3 的写入方不存在、`--only` 使 D1 的目标不可达、无参整栈收敛在双仓拓扑下缺少 pin 前提。落地步骤第 3 条还重新打开了 devbie ADR-080 已明确否决的方案。

维度评分（仅针对本 ADR 文本，不评实现）：

| 维度 | 分 | 依据 |
| --- | --- | --- |
| 架构 | 62 | 问题诊断准确、迁移触发条款到位；状态归属（镜像 pin 写在哪）未定义 |
| 契约 | 45 | 引用 2/5 不可解析；D3 依赖不存在的写入行为；与 ADR-080 的方案否决冲突 |
| 测试 | 50 | 落地步骤只提模板侧 `image-tags.test.sh`，未定义 plan/report 的可验证断言 |
| 门禁 | 70 | 现状判定（哪条已成立、哪条未实现）准确，可直接当验收清单 |
| 治理 | 55 | 「提议中」却用定论式正文，且已进 backlog 待办，存在被当作已采纳直接实施的风险 |

## 4. 主张判定表

| # | 主张 | 判定 | 依据 |
| --- | --- | --- | --- |
| C1 | 生产形态 = 单 EC2 + Caddy + 三层 compose（ADR-008、ADR-012） | 部分成立 | devbie ADR-008 = 三层归属（正确）；devbie ADR-012 = fewbie 并仓（无关），单 EC2 拓扑实为 nightwatch-backend ADR-012 |
| C2 | 发布通道 = 镜像 push → SSM send-command → 主机 `start.sh`/`deploy.sh`（ADR-082） | 部分成立 | 通道描述与 `deploy.yml:189-210` 一致；但 devbie ADR-082 是 EmptyState/TableShell，部署门禁实为 nightwatch-backend ADR-082 |
| C3 | 这套形态本身是声明式的，`up -d` 幂等收敛 | 部分成立 | compose 服务定义是声明式；但部署链含五处命令式步骤（见 R112-07） |
| C4 | 背景 1：流水线局部发布，caddy 与 backend 分处两网 | 成立 | `grep -c "deploy.sh"` 四文件各 1 处，命令均带服务列表 |
| C5 | 背景 2：发布只刷新 `@@newbie-framework` 块，私有区手写 | 机制成立 | `newbie-starter/deploy/scripts/lib.sh` 的 `install_compose_application` 只拼接标记块；`compose.application.yml` 标记边界 19/57，全文 `wc -l` = 171 |
| C6 | 背景 3：整栈重建会重启另一仓发布的容器且无记录 | 成立 | backend 无参分支整栈 `up -d`（`deploy.sh:81-90`）；两侧通知步骤只覆盖各自仓 |
| C7 | D1：整栈收敛是唯一发布动词 | 不成立（自相矛盾） | 同一条 D1 保留 `--only` 局部发布；落地步骤 1 只加 `--only`，未删位置参数（见 R112-03） |
| C8 | D1：无参 = 三层 `up -d` | 已成立（现状） | `deploy.sh:81-90` |
| C9 | D2：plan 用 `docker compose --dry-run up -d` | 机制可行，方法未定义 | `docker compose version` = v2.40.0-desktop.1，`up --help` 含 `--dry-run`；输出为人类可读文本，ADR 未定义如何提取"将重建的服务"（见 R112-08） |
| C10 | D2：report 用 `ps --format json` 前后快照 | 方法不完整 | 未使用 `-a`，已退出的 one-shot 迁移容器不在普通 `ps` 内（见 R112-09） |
| C11 | D2：跨仓可观察，直接消除第 3 类缺口 | 不成立 | 通知仍由各仓流水线发各自飞书，未定义共享读面（见 R112-10） |
| C12 | D3：`deploy.config.json` 存 `<sha>@sha256:…` | 前提不存在 | 无任何写入方：`deploy/scripts` 内无写 `deploy.config.json` 的代码路径（见 R112-02） |
| C13 | D3：可变标签不得进入部署路径 | 现状相反 | config 存 `prod` / staging 存 `staging`；`deploy-staging.yml` 每次构建推 `:staging`；`resolve_image_tags` 接受任意字符串 |
| C14 | D3：`render-env.sh` 对非 digest 值告警（称"审批"） | 证据不足 | 未定义谁来审、告警后是否阻断；"审批"与"告警"是两种机制 |
| C15 | 不做 k8s：单实例下控制面成为新故障域，compose 服务 / Caddy / env 已覆盖抽象 | 论证性主张 | 不可证伪，属架构取舍；迁移触发条款已给出退出条件，可接受 |
| C16 | 不引入 umbrella chart：与 ADR-080 per-service tag 冲突 | 成立 | devbie ADR-080 明确按服务键钉版；但本 ADR 的整栈收敛在无 pin 时同样造成跨仓绑死（见 R112-04） |
| C17 | 后果：整栈收敛在网络/卷/拓扑变化时重建全部容器 | 成立（static） | compose 不原地改网络归属；与背景 2 的现场经历一致 |
| C18 | 迁移触发第 4 条：第二次"手工修改实例状态导致的事故"即重估 | 证据不足 | 无可操作定义（谁判定、是否含 SSM 手工命令、涉及哪些文件）（见 R112-06） |

## 5. P1（open）

### R112-01 跨仓 ADR 引用不可解析（2/5）

- 暴露面：docs；可达性：按本 ADR 实施的开发者与 agent；影响：正确性
- 证据：`ADR-092:8` 裸引 `ADR-008、ADR-012` 与 `ADR-082`；`ADR-092:40` 裸引 `ADR-080`。
  - devbie `ADR-012` 标题为 *fewbie merges into newbie monorepo*；`ADR-082` 标题为 *fewbie empty-state surface and table shell*。
  - 正确目标在 nightwatch-backend：`ADR-012-production-aws-topology.md`、`ADR-082-dual-environment-rebuild-and-deploy-gates.md`。
  - devbie `ADR-008`（三层归属）、`ADR-032`（compose framework block）、`ADR-080`（按服务钉版）、`ADR-091`（部署身份）解析正确。
- 复现：打开 `ADR-092:8` → 在 devbie `.trae/documents/decisions/` 下按编号打开 ADR-012 / ADR-082 → 内容与部署无关。
- 依据：`user_profile.md` 规定跨仓引用一律写 `<repo> ADR-<n>`。
- 修复方向：改为 `nightwatch-backend ADR-012`、`nightwatch-backend ADR-082`，其余引用补仓名或明确"本仓"。

### R112-02 D3 的写入方不存在

- 暴露面：source / docs；可达性：实施者；影响：契约破坏
- 证据：`ADR-092:32-35` 规定"`deploy.config.json` 的 `backendImageTag` / `frontendImageTag` 存 `<sha>@sha256:...`"。
  - devbie `ADR-080:44` 写「`deploy.sh backend` 只读写 `backendImageTag`」，但同 ADR 的具体契约表（第 62–70 行）只规定键名、优先级与缺省行为，没有写回语义。
  - 实现侧只读：`newbie-starter/deploy/scripts/lib.sh:57-64` 的 `resolve_image_tags` 仅从环境变量或配置取值并导出；`deploy/scripts/*.sh` 中不存在写 `deploy.config.json` 的代码路径。
  - 实例侧的初始值只在首启写入：nightwatch-backend `deploy/aws/environment.yml:255-266`，栈参数说明为 "the very first boot"（第 40–47 行，默认 `prod`）。
- 复现：`grep -rn "deploy.config.json" newbie-starter/deploy/scripts` 全部为读；`grep -n "resolve_image_tags" -A8 lib.sh` 无 `jq ... >` 写入。
- 修复方向：D3 必须先规定写入方（谁写、何时写、原子性、与局部发布的交互），或在正文中把"config 存 digest"改为"流水线注入 digest 环境变量"，两者不能同时成立。

### R112-03 D1 的"唯一动词"与 `--only` 自相矛盾，且落地步骤无法收敛到唯一动词

- 暴露面：docs / template；可达性：实施者；影响：契约破坏
- 证据：`ADR-092:20-24` 同段既称"整栈收敛是唯一发布动词"，又规定"局部发布必须显式 `--only <service>`"；`ADR-092:70` 落地步骤只写"新增 `--only`"，未要求删除现有位置参数形式（`newbie-starter/deploy/scripts/deploy.sh:5` 的 `Usage: deploy.sh [service ...]`，以及第 91–119 行的有参分支）。
- 复现：按落地步骤 1 实施后，`deploy.sh backend` 仍可执行局部发布，`--only` 只是新增的同义词。
- 修复方向：D1 二选一——保留 `--only` 并删除位置参数（同时承认存在例外），或删除 `--only` 并把局部影响面交给期望状态差异决定；落地步骤必须写明删除项。

### R112-04 无参整栈收敛在双仓拓扑下缺少 pin 前提，会跨仓静默升级并重跑迁移

- 暴露面：live（一旦实施）；可达性：任一仓的发布流水线；影响：可用性 + 正确性（含数据库迁移）
- 证据：
  - 配置镜像标签只在首启写入，之后不更新：`environment.yml:255-266` + 参数默认 `prod`（第 40–47 行）。
  - 流水线只注入自己所在一侧的镜像引用：backend `deploy.yml:199`（`BACKEND_IMAGE_TAG=${DEPLOY_SHA}`，服务列表 `backend web-scanner`）、frontend `deploy.yml:174`（`FRONTEND_IMAGE_TAG`，服务列表 `frontend`）。
  - 无参分支会拉取并重建整栈：`deploy.sh:81-90`；共享 backend 镜像的 `postgres-migrate` 等 one-shot 也在整栈内（`compose.framework.yml:53/68`、`compose.modules.yml:49`）。
- 复现路径：把 D1 的"流水线默认无参"落地后，由前端仓触发一次发布 → 后端侧解析到配置里的 `prod` 而非当前运行的 sha → 整栈 `up -d` 重建后端容器并用该镜像跑迁移。
- 与 D3 的关系：D3 若成立（配置里存 digest 且由发布方写回），本缺陷自动消失；因此 R112-02 是本条的先行条件。
- 修复方向：D1 与 D3 必须同时生效，或在 D1 中显式写出"另一侧引用取自配置，且配置由发布方回写"的前提。

### R112-05 落地步骤 3 重新打开 devbie ADR-080 已否决的方案

- 暴露面：docs；可达性：实施者；影响：契约破坏（治理）
- 证据：`ADR-092:72` 写"四条引用的存放位置（留在宿主 `deploy.config.json`，或独立成期望状态文件）待拍板"；devbie `ADR-080:50-54` 的方案 C（`release.json` 发布清单）被明确否决，理由为"引入第二份状态"与"谁在什么时候写它"的并发问题，决策为方案 B。
- 复现：读 `ADR-080:50-60` → 读 `ADR-092:72`。
- 修复方向：要么在 ADR-092 中直接采用 ADR-080 的按服务键结论（把"独立成期望状态文件"从选项里删掉），要么另起 ADR 标 `supersedes ADR-080`；在同一 ADR 里把已决点重新列为待拍板不可接受。

## 6. P2

| ID | 标题 | 证据 |
| --- | --- | --- |
| R112-06 | 迁移触发第 4 条无可操作定义（谁判定、何谓"手工修改实例状态"、是否含 SSM 手工命令） | `ADR-092:62-64` |
| R112-07 | "这套形态本身是声明式的"过度陈述：资产抽取、`render-env.sh` 重写 `.env`/Caddyfile、caddy reload、实例私有区块手维护、镜像引用经环境变量逐次传入 | `deploy.sh:57-79`、`lib.sh:89-*`、`environment.yml:255-266` |
| R112-08 | D2 的 plan 输出为人类可读文本，ADR 未定义如何提取"将重建的服务"进入日志与飞书 | `ADR-092:26-30`；`docker compose up --help` 的 `--dry-run` 无结构化输出选项 |
| R112-09 | D2 的 report 用 `ps --format json` 未加 `-a`，已退出的 one-shot 迁移容器不可见，而这正是整栈收敛会重跑的对象 | `deploy.sh:88` 自己用 `-a`；ADR 未写 |
| R112-10 | "跨仓可观察"未定义共享读面：report 只进本仓通知步骤，另一仓仍不可见 | backend `deploy.yml:311`、frontend `deploy.yml:231` |
| R112-11 | 状态「提议中」但正文用定论式「决策」，且已登记 backlog 待办，存在被当作已采纳直接实施的风险（本轮即出现"现在应该执行么"的提问） | `ADR-092:3`、devbie `backlog.md` ADR-092 节 |
| R112-12 | 落地步骤 2 未写明 plan/report 落在主机侧（SSM 命令内）还是 runner 步骤；按 D2 正文只能是主机侧 | `ADR-092:71`、`deploy.yml:189-210` |

## 7. 误报剔除

- **"D2 的 plan/report 被写到 runner 上，实施必然失败"（曾列 P1）**：反驳轮指出 `deploy.yml` 有 `actions/checkout`，且 ADR 的 SSM 命令本身可承载主机侧步骤；读原文后判定"落地步骤 2 的位置未写明"是表述问题（R112-12），不是位置错误。P1 撤销。
- **"ADR-006 与 ADR-080 对 `deploy.config.json` 的写权限互相矛盾"（曾列 P1）**：反驳轮指出 ADR-006 第 30 行的"永不被覆盖"写在「同步」列，约束的是模板同步通道，不是部署脚本。P1 撤销，仅保留"ADR-080 的写回翼从未实现"（R112-02）。
- 未撤销：R112-01、R112-03、R112-04、R112-05 均经反驳轮尝试后无法推翻。

## 8. 已核验通过的不变量

1. 现状判定准确：D1 无参整栈已存在（`deploy.sh:81-90`），`--only` 与 plan/report 确实未实现，runbook 确实未指向本 ADR（`environment-runbook.md:105`）。
2. 计数均可复算：SSM 调用点 4 处（`grep -c "deploy.sh"` 四文件各 1）；后端一次发布 3 个镜像（`grep -c "docker/build-push-action"` backend `deploy.yml` = 3）；被钉镜像集合 4 条（`grep -rhoE '\$\{ECR_REPOSITORY_PREFIX\}/\$\{APP_NAME\}-[a-z-]+'` 三份 compose → backend 4 次出现、frontend / web-scanner / penetration-runner 各 1 次，去重 4 条）。
3. 私有区边界描述正确：`compose.application.yml` 标记 19/57，`wc -l` = 171。
4. `docker compose --dry-run` 在当前版本可用（v2.40.0-desktop.1），D2 的 plan 机制本身不存在工具性障碍。
5. digest 前置判断成立：两仓 `docker/build-push-action` 步骤均无 `id`，`grep -n "digest\|imagetools"` 在两条 production/ staging 工作流中无命中。

## 9. 覆盖率清单

- 审了：ADR-092 全文（工作树版本）、devbie ADR-006 / ADR-080 / ADR-012 / ADR-032 / ADR-082 / ADR-091 的标题与关键条款、nightwatch-backend ADR-012 / ADR-082 头部、两仓 `deploy.yml` 与 `deploy-staging.yml`、`newbie-starter/deploy/scripts/*.sh` 与三份 compose、`nightwatch-backend/deploy/aws/environment.yml`。
- 明确没审：crewbie-control（不在工作区）；实例 `/opt/<app>` 上的私有区块与容器运行态（无凭证，未连 SSM）；ADR-039 / ADR-047 / ADR-048 全文；`penetration-egress` 的运行时生命周期；`deploy/penetration-runner/**` 代码。

## 10. 修复优先级

1. R112-05 → R112-02 → R112-04：三者是同一因果链（存放位置 → 写入方 → 整栈安全前提），先收敛契约，再谈 D1 落地。
2. R112-03：与 D1 的取舍一起拍板，不能只加 `--only`。
3. R112-01：纯引用修正，随时可做，但必须与 D1/D3 的修订一并提交，避免文档再次分叉。
4. P2 全部可在 D1/D3 定稿时顺带写清（R112-08/09/10/12 属同一段落的补充）。

## 11. 台账指针

`.trae/documents/findings.md` 的 Round 112 节（R112-01 … R112-12，状态 open）。本报告为时点快照，后续状态变化由台账与 ADR 修订承载。