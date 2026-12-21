# ADR-092: 收敛式部署——单机 compose 上的最小实现与迁移触发条款

状态：已采纳（2026-12-17 用户拍板方案 A；同日按 Round 112 评审修订 D1、D2、D3 与引用；D3 的 `<service>ImageTag` 键布局由 ADR-096 的行级 `image` 取代，2026-12-20；D2 的主机侧 plan 输出由 ADR-098 取代，2026-12-21，D1 的整栈收敛唯一动词继续生效）
日期：2026-12-17

## 背景

生产形态是单台 EC2 + Caddy + 三层 compose（devbie ADR-008、nightwatch-backend ADR-012），发布通道是"镜像 push → SSM `send-command` → 主机 `start.sh`/`deploy.sh`"（nightwatch-backend ADR-082）。三层 compose 描述期望状态，`docker compose up -d` 幂等收敛。

但"声明式"只覆盖服务定义，不覆盖发布本身：`deploy.sh` 内仍有命令式步骤（从镜像抽取 deploy 资产、渲染 `.env` 与 Caddyfile、caddy reload、实例私有区块手维护、镜像引用逐次经环境变量传入而不落盘）。2026-12-17 一次结构性变更（devbie ADR-091 的网络切换）连续暴露三处缺口，全部属于同一类——**存在绕过声明式的第二通道**：

1. **按服务的局部发布**。流水线执行 `deploy.sh backend web-scanner`，只重建这两个容器，其余容器留在旧网络 → caddy 与 backend 分处两个网络。外部表现是 `/healthz` 仍 200、`/api/*` 全部 502，极具迷惑性。
2. **实例私有的手写状态**。`/opt/<app>/compose.application.yml` 的私有区块仍写着 `networks: - nwb`，而框架层已不再定义该网络；发布只刷新 `@@newbie-framework` 标记内的部分（devbie ADR-032），于是 `service "web-scanner" refers to undefined network nwb: invalid compose project`。
3. **跨仓触碰无感知**。整栈重建会重启 `frontend` 容器，但它由另一仓的流水线发布；这次重启既无通知也无记录，前端仓无从知晓自己的容器被换过。

**根因（Round 112 评审）**：缺少"发布态"——主机上没有一处记录"此刻整个栈的期望镜像是什么、由谁写"。devbie ADR-080 的按服务键接口包含读与写两半，写的那半从未实现（代码只读），因此整栈收敛没有输入，任何以整栈收敛为前提的决策都会在同一处失血。

## 决策

### D1 整栈收敛是唯一的发布动词

- `deploy.sh` 无参 = 整栈 `docker compose -f framework -f modules -f application up -d`（由 compose 自身 diff，只重建发生变化的服务）；
- **删除位置参数形式，不保留 `--only`**：局部性的来源是期望状态的差异，不是命令参数；保留任何一种局部动词都等于保留绕过通道，只能靠纪律约束，不是技术强制；
- 部署流水线改为无参整栈（两侧宿主共四处调用点）。

### D2 发布前 plan，发布后 report，两步都在主机侧

- 两步都在 `deploy.sh` 内执行、经同一条 SSM 命令输出——runner 没有实例上的三层 compose 与容器状态，不能就地执行；
- **plan**：`up -d` 之前跑 `docker compose --dry-run up -d`，把"将重建的服务"整理成结构化行（服务名 + 旧引用 + 新引用），不是把 dry-run 的原文直接转贴；
- **report**：发布前后各取 `docker compose -a ps --format json` 快照（必须带 `-a`，one-shot 迁移容器已退出，普通 `ps` 看不到），对比容器标识与镜像引用，输出"实际重建清单"；
- 两份输出同时去两处：① 进 SSM 输出，由流水线的通知步骤原样转飞书；② 追加到主机侧 `/opt/<app>/deploy-events.jsonl`（只追加、`deploy.sh` 独占写）。第 ② 项是"跨仓可观察"的实现：任一侧流水线读最近若干行，就能看到另一仓触发的重启。

### D3 镜像引用以完整引用持久化，由 deploy.sh 回写

- `deploy.config.json` 的镜像键存**完整引用**（`<repo>@sha256:…`），每条键对应一个 compose 服务：`backendImageTag`、`webScannerImageTag`、`penetrationRunnerImageTag`、`frontendImageTag`（键名沿 ADR-080 的 `<service>ImageTag` 约定，横杠服务名转 camelCase；环境变量为 `<SERVICE>_IMAGE_TAG`）；
- **写入方唯一**：`deploy.sh` 在 install 目录锁内，把自己那一侧的键原子写回（同目录临时文件 + `mv`）；`start.sh`、`render-env.sh`、`provision.sh`、`backup.sh` 只读；
- **流水线必须注入 digest**：`deploy.sh` 校验本次收到的引用匹配 `@sha256:[0-9a-f]{64}`，否则 fail-closed；人工排查改为直接修改配置里的值，不提供命令行绕过参数；
- 整栈收敛时若某条键仍是标签（该服务首启后从未被发布过），告警并继续——这只可能发生在新机首启到第一次真实发布之间；
- **compose 侧改为完整引用变量**（`${BACKEND_IMAGE}`、`${WEB_SCANNER_IMAGE}`、`${PENETRATION_RUNNER_IMAGE}`、`${FRONTEND_IMAGE}`），前缀、应用名与标签不再在 compose 里拼装：标签与 digest 对 compose 是同一类东西——一个不透明引用。框架契约见 devbie ADR-008 同日补记。

## 不做

- **不引入 Kubernetes / Argo CD / Flux**。单实例下控制面自身成为新的故障域；k8s 的抽象（Service、Ingress、ConfigMap）在这里已由 compose 服务、Caddy、env 文件覆盖大部分语义；收敛语义已经具备，缺的只是 D1–D3。迁移条件见下。
- **不引入 umbrella chart，也不新增发布清单**。devbie ADR-080 已否决 `release.json` 方案（第二份状态 + 谁在什么时候写的并发问题），本 ADR 沿用该结论：期望状态就是宿主配置本身，按服务键回写，不引入第二份状态。

## 后果

正面：

- 结构性变更不可能再"只重建一半"；
- 每次发布的影响面在通知里可见，跨仓重启不再无声；
- 主机上存在"当前部署的是哪个镜像"的记录，回滚目标唯一；
- 镜像可追溯到 digest。

负面：

- 整栈收敛在**网络、卷、服务拓扑**变化时会重建全部容器（compose 无法原地改网络归属），必须占用维护窗口；
- `deploy.config.json` 从纯静态配置变为"静态事实 + 运行时发布态"的混合文件；它仍是唯一真源，但故障时需要人工按文件介入，不能靠重跑发布自愈。

## 迁移触发条款

以下任一成立即重新评估，另起 ADR 并标 `supersedes ADR-092`：

1. 需要零停机滚动发布或蓝绿；
2. 出现第二个实例或多可用区部署；
3. 多产品共享同一主机且要求强隔离；
4. 出现**第二次**"绕过 `deploy.sh` 修改实例状态导致的事故"。

第 4 条的可操作定义：绕过 `deploy.sh` 直接改动实例上的 `compose.*.yml`、`deploy.config.json`、`Caddyfile`，或用 `docker compose up/rm/exec` 手工改变运行态并引发故障；判定者为用户，每次计入本 ADR「取证」小节。含义：一次是意外，两次说明缺的不是纪律而是控制器。

## 落地步骤

> 归属：`deploy/scripts/*.sh`、`deploy/compose.framework.yml`、`deploy/Caddyfile.tmpl` 随 newbie-starter 下发（与宿主逐字节相同，宿主禁止直改）；模块层 `compose.modules.yml` 由 devbie 内的 `newbie assemble` 渲染；工作流属各宿主自有；runbook 在 devbie。

**前置（契约，已完成 2026-12-17）**

1. devbie ADR-080 补记：写回翼的契约；ADR-006 补记：宿主所有的边界；ADR-008 补记：完整引用变量。

**框架（newbie-starter）**

2. `deploy/scripts/deploy.sh`：删除位置参数；无参整栈；plan / report；调用写回。
3. `deploy/scripts/lib.sh`：新增 `write_image_tags`（只改自己那侧、临时文件 + `mv` 原子替换、打印旧值与新值）、digest 校验；`resolve_image_tags` 改为解析完整引用。
4. `deploy/scripts/render-env.sh`：把四条完整引用写入 `.env`，不再拼前缀与标签。
5. `deploy/compose.framework.yml` 与 `deploy/compose.application.yml`：改用四条完整引用变量。
6. `deploy/test/`：`image-tags.test.sh` 扩到四条键与 digest 校验；新增写回测试（只改自己那侧、原子替换、失败不留半写、非 digest 拒绝）。

**渲染器（devbie）**

7. `newbie assemble` 的 `compose.modules.yml` 渲染器同步改用完整引用变量。

**宿主（nightwatch-backend、nightwatch-frontend）**

8. `deploy/aws/environment.yml`：首启种子写四条完整引用（仍可用栈参数的标签拼装一次）。
9. 四处工作流调用点：SSM 命令去掉服务列表；`docker/build-push-action` 补 `id` 并取回 `outputs.digest`，以既有变量名注入（`BACKEND_IMAGE_TAG`、`WEB_SCANNER_IMAGE_TAG`、`PENETRATION_RUNNER_IMAGE_TAG`、`FRONTEND_IMAGE_TAG`，值为带 digest 的完整引用）。`.env` 里的四条完整引用变量（`BACKEND_IMAGE` 等）由 `render-env.sh` 派生，不直接由流水线传入。
10. 通知步骤转 plan / report 输出；诊断步骤读 `deploy-events.jsonl` 最近若干行。

**文档**

11. devbie `environment-runbook.md` 的「结构性变更」一节改为指向本 ADR，不再重复操作细节。

## 取证（2026-12-17 实际发生）

- staging 首次部署失败：`service "web-scanner" refers to undefined network nwb: invalid compose project`（背景第 2 条）；
- 修复后 backend healthy、`/healthz` 200，但 `/api/health/live` 连续 502（背景第 1 条）；
- 整栈 `up -d` 后两环境恢复：staging `/api/health/live` 200、prod 同；
- prod 重建期间 `frontend` 容器被一并替换，前端仓无任何记录（背景第 3 条）。

### 改动前的核查基线（Round 112，2026-12-17）

基线：devbie `4dc842a0`、nightwatch-backend `a45fe698`、nightwatch-frontend `2fe08b63`、newbie-starter `8dffeae`。

| 条文 | 修订前取证 | 判定 |
| --- | --- | --- |
| 背景 1：局部发布 | backend `deploy.yml:199` / `deploy-staging.yml:174` 传 `backend web-scanner`；frontend `deploy.yml:174` / `deploy-staging.yml:148` 传 `frontend` | 成立 |
| 背景 2：私有状态与标记拼接 | `deploy/scripts/lib.sh` 的 `install_compose_application` 只拼接标记块；标记边界 `compose.application.yml:19/57`，全文 171 行。仓库副本私有区已无 `nwb`，只剩 runner 固定名 `penetration-egress` | 机制成立；实例上的旧网络引用属运行态，代码侧不可核 |
| 背景 3：跨仓触碰无感知 | backend 无参分支即整栈 `up -d`（`deploy.sh:81-90`）；frontend 由独立流水线发布；两侧通知步骤只覆盖各自仓库 | 成立 |
| D1 无参整栈 | `deploy.sh:81-90` | 已成立 |
| D1 `--only` | 用法仍为 `deploy.sh [service ...]`（`deploy.sh:5`），全仓无 `--only` | 未实现 |
| D1 流水线默认改无参 | 四处 SSM 命令仍带服务名 | 未实现 |
| D2 plan / report | `deploy/scripts` 与两条流水线均无 `--dry-run`、无 `ps --format json` | 未实现 |
| D3 digest 固定 | `lib.sh:14` 与 `resolve_image_tags` 仍是标签；`render-env.sh:47-56` 原样注入标签；staging 前端每次构建仍推 `:staging` | 未实现，且可变标签仍在部署路径上 |
| 落地步骤：runbook 指向 | `environment-runbook.md:105` 仍自述操作顺序，未引用本 ADR | 未实现 |

### 评审与修订（Round 112，2026-12-17）

| 结论 | 处置 |
| --- | --- |
| R112-01 引用不可解析（`ADR-012`、`ADR-082` 在本仓号段指向无关 ADR） | 已修正为带仓名的引用 |
| R112-02 D3 没有写入方 | 已改为 D3 的写回契约，并由 ADR-080 补记固化 |
| R112-03 唯一动词与 `--only` 自相矛盾 | 已删除 `--only` 与位置参数 |
| R112-04 整栈收敛缺少期望状态，会跨仓静默升级并重跑迁移 | 由 D3 的写回前提关闭：收敛读的是上一次真实发布的引用 |
| R112-05 落地步骤重开 ADR-080 已否决的发布清单方案 | 已沿用否决结论，只保留按服务键这一种形态 |
| R112-06 迁移触发第 4 条无可操作定义 | 已在条款中给出可操作定义与计数位置 |
| R112-08 / R112-09 / R112-10 / R112-12 D2 的结构化输出、`-a`、跨仓读面、执行位置 | 已写入 D2 |

上述裁决的完整证据见 `.trae/documents/reviews/expert-review-2026-12-17-round112-adr092-convergent-deploy.md`。

## 补记（2026-12-17）：代际迁移条款

D1–D3 描述的是收敛**后**的稳态。落地步骤从"流水线注入 digest"直接跳到"整栈收敛"，缺了"主机上仍跑着上一代资产"这个中间态——按原步骤直接发第一次，必然失败。本补记只补这一段，不改变决策正文。

**失败机理**：流水线执行的是**主机上**的 `deploy.sh`，那是上一次发布抽取的旧代脚本；旧脚本先 `$COMPOSE pull backend`，而 compose 也是旧代（`${ECR_REPOSITORY_PREFIX}/${APP_NAME}-backend:${BACKEND_IMAGE_TAG}` 三段插值）。把完整引用注入旧变量后，插值产出 `<repo>:<repo>@sha256:…`，pull 阶段即 `invalid reference format`。新的 `extract_deploy_assets` 在 pull 之后才执行，没有自举能力。

**迁移序列（一次性，主机侧，需全程留痕）**

1. **备份**：`scripts/`、三层 compose、`Caddyfile.tmpl`、`.env`、`deploy.config.json` 复制到 `/root/pre-adr092-<stamp>/`。
2. **只升脚本**：用新 backend 镜像 `docker create` + `docker cp <cid>:/deploy/scripts/.` 覆盖 `scripts/`——这是唯一需要逐文件落地的部分，其余资产交给框架自己抽取。
3. **抽取资产**：`source scripts/lib.sh; extract_deploy_assets "<backend 完整引用>" /opt/nightwatch`，复用 ADR-032 的两区合并，实例私有区不被镜像覆盖。
4. **修私有区**：`compose.application.yml` 标记区之外若仍有 `${ECR_REPOSITORY_PREFIX}/${APP_NAME}-web-scanner:${BACKEND_IMAGE_TAG}` 一类旧插值，手工改成 `${WEB_SCANNER_IMAGE}` / `${PENETRATION_RUNNER_IMAGE}`。私有区永不被模板刷新，这一条只能由宿主执行。
5. **首次收敛必须四条 digest 齐全**：新 `render-env.sh` 把配置值原样写入四条完整引用变量，而旧配置的三条镜像键存的是**裸标签**（不带仓库），原样写入即非法引用；sidecar 两条键在旧配置里根本不存在，插值为空会让 compose 报 `invalid compose project`。因此第一次收敛由一次显式注入完成（四条 `<repo>@sha256:…`），不能指望单侧流水线补齐——backend 侧只注入三条，frontend 键仍是裸标签。
6. **接管**：收敛成功后 `deploy.config.json` 已是四条完整引用，此后两侧流水线各自只注入自己那侧，行为即 D1–D3 的稳态。

**staging 取证（2026-12-17）**：按上述序列执行，第一次直接 dispatch `Deploy (staging)` 在 SSM 步骤失败于 `deploy.sh:57` 的 `invalid reference format`（机理得证）；执行 1–4 后以四条 digest 跑无参 `deploy.sh`，写回四条键、plan 逐服务列出旧引用→新引用、report 记 `Recreated`、`deploy-events.jsonl` 落 1 行、退出码 0；随后模拟前端侧只注入 `FRONTEND_IMAGE_TAG` 再收敛一次，report 为 `no service changes`，证明写回作用域与跨仓不越界符合 D3。

**prod 取证（2026-12-17）**：prod（`i-04efc5d5a3bcd2fe1`）与 staging 迁移前同代（config 五键、镜像键是裸标签 `prod`，`.env` 旧键，`deploy.sh` 带位置参数）。backend dev→main 合并（PR #84，main `99f19e81`）触发 `Deploy main`：三个 build-push 步骤全成，SSM 步骤在 `deploy.sh:57` 失败于 `invalid reference format`，报错原文形如 `unable to get image '<repo>:<repo>@sha256:…'`，`compose ps -a` 显示全部容器保持旧引用——失败发生在 pull 阶段，未替换任何容器，与失败机理一致。随后按序列执行：

1. 备份到 `/root/pre-adr092-20261217T164320Z`（`scripts/`、三层 compose、`Caddyfile.tmpl`、`.env`、`deploy.config.json`）；
2. 从 `nightwatch-backend@sha256:76833b77…` 覆盖 `scripts/`；
3. `extract_deploy_assets` 把框架区刷成 `${BACKEND_IMAGE}` / `${FRONTEND_IMAGE}`；
4. 私有区两条（第 74、136 行）改为 `${WEB_SCANNER_IMAGE}` / `${PENETRATION_RUNNER_IMAGE}`；
5. 四条 digest 无参收敛（backend `76833b77…`、web-scanner `13561ac4…`、penetration-runner `2eaba963…`、frontend `c721d55c…`），退出码 0，写回四条键、plan 逐服务列出旧引用→新引用、report 记 `Recreated`、`deploy-events.jsonl` 落 1 行，外部 `/api/health/live`、`/healthz`、`/` 均 200；
6. 再 dispatch `Deploy main`：全 19 步绿（含 `Wait for SSM command`、`Notify deploy result`），写回只动 backend / web-scanner / penetration-runner 三条键，`frontendImageTag` 保持迁移时的值，`deploy-events.jsonl` 增至 2 行——跨仓作用域符合 D3。

一处操作教训（序列第 4 步）：旧插值字面是 `${ECR_REPOSITORY_PREFIX}/${APP_NAME}-web-scanner:${BACKEND_IMAGE_TAG}`，**不含** `nightwatch-web-scanner` 字样，按服务全名 grep/sed 会静默不命中；按 `-web-scanner:` / `-penetration-runner:` 匹配才可靠。首次执行正是因此空转，随后 `grep` 在 `set -e` 下返回 1 被判失败——这是预期内的失败，重跑修正即通过。

**与迁移触发条款的关系**：本条是一次性迁移，不是新增发布动词。两个环境均已迁移完成，该节不再有执行场景，保留为历史与故障对照。

## 补记（2026-12-19）：爆炸半径的成因与消除

「后果」节第二条判断——"整栈收敛在网络、卷、服务拓扑变化时会重建全部容器"——不完整。2026-12-19 在生产取证：一次普通发布中，frontend、mongo、postgres 的镜像 `from == to`（`c721d55c…` / `mongo:8` / `postgres:16-alpine`）却全部 `Recreate`；三个容器的环境变量里各有 7 个部署管道键（`BACKEND_IMAGE`、`FRONTEND_IMAGE`、`WEB_SCANNER_IMAGE`、`PENETRATION_RUNNER_IMAGE`、`ECR_REPOSITORY_PREFIX`、`APP_NAME`、`AWS_REGION`），而 `.env` 只有 96 个键；同一次发布里 clickhouse（10 个键）与 redis（2 个键）只读自己需要的键，未被重建。

成因不是拓扑，而是**服务读取整份参数表**：任一镜像引用变化都会让所有 `env_file: ./.env` 的服务被判为配置变化。

ADR-093 D4 消除该成因：`.env` 只放应用键，部署管道键移到 `.env.deploy` 且只做插值，每个服务显式列举 `environment`。此后 D1 的"只重建发生变化的服务"才真正成立。D1/D2/D3 本身不变。