# Environment Setup & Operation Reference

本文件是跨仓可执行操作手册的单一真源——命令模板、路径、脚本、凭证位置都在这里，不重复写入各仓 AGENTS.md 或 user_profile.md。

各仓 AGENTS.md 里的 "Env facts" 区块只写"见本文件"这一行指针。

---

## Docker 与宿主机约束

- **宿主机禁止安装任何工具（2026-10-05 用户明确）**：不在 macOS 本地安装任何新工具/依赖（brew、pip --user、官方安装包都不行）；缺的命令一律放 Docker 容器里跑——一次性 CLI 用官方镜像临时容器（如 `docker run --rm -v ~/.aws:/root/.aws amazon/aws-cli <cmd>`），项目内工具复用运行中的 node 容器。
- 宿主机无 node（nvm 未在 PATH）；生成器/前端的 node 命令通过 `docker exec -w <容器内路径> <node容器ID> <cmd>` 在运行中的项目工具链容器（镜像 `devbie-node:24`）内执行。工具链容器统一把宿主 `/Users/worldzhy/src` 整体挂到容器 `/workspace`，不按单仓/多仓分叉；各仓依赖装在自己的 `node_modules` 卷上，容器内仓库路径为 `/workspace/<repo>`。

## 网络与代理（2026-12-17 定稿）

GitHub、npm registry 与容器出口全部经 Clash（`127.0.0.1:7897`，进程 `verge-mihomo`）。**节点存活是前置条件**：节点死掉时三处同时异常，但症状互不相同——

| 位置 | 症状 |
| --- | --- |
| 容器内 `curl` | HTTP 返回 `502`；HTTPS 报 TLS 握手失败（`SSL_ERROR_SYSCALL`）；DNS 正常 |
| 宿主 `git push` | `SSL_ERROR_SYSCALL` / `Empty reply from server`（git 全局 `http.proxy` 指向 7897） |
| npm / 测试 | `npm error network`，涉网用例单项超时约 85 秒 |

诊断与修复（不要先怀疑代理配置，也不要删 `http.proxy`）：

1. 找 controller socket：`lsof -p $(pgrep -f verge-mihomo) | grep mihomo.sock`；
2. 列组与当前节点：`curl -s --unix-socket <sock> -H "Authorization: Bearer <secret>" http://localhost/proxies`（`secret` 见 `~/Library/Application Support/io.github.clash-verge-rev.clash-verge-rev/clash-verge.yaml`）；
3. 批量测延迟：`/proxies/<urlencoded 节点>/delay?timeout=3000&url=https://www.gstatic.com/generate_204`，取最小者；
4. 切换规则实际命中的组（看 `/rules` 末条 `MATCH` 指向谁）：`PUT /proxies/<urlencoded 组>`，body `{"name":"<节点>"}`；
5. 验证必须两处都通：宿主 `curl -x http://127.0.0.1:7897` 得 200，**且**容器内 `docker run --rm devbie-node:24 curl` 得 200——只验宿主会漏掉容器（容器经 Docker VM 走同一出口）。

## 容器分层、命名与端口块（2026-12-16 定稿）

本地容器按生命周期分三层，每层一条规则，禁止混用：

| 层 | 定义 | 归属者 | 命名 | 生命周期 |
| --- | --- | --- | --- | --- |
| 产品面 | 产品交付或运行时自己拉起的容器 | 仓库内 `Dockerfile` / `deploy/compose.*.yml` | compose 项目名 = 产品名 | 由代码与部署流水线决定，不套用开发约定 |
| 工具链面 | 每个项目一个长期驻留的开发容器 | 各仓 `environment-runbook.md` | `<project>-dev`，标签 `devbie.kind=toolchain` | 手工启停，空闲即停，不加 `--rm` |
| 一次性面 | 检查、构建、一次性命令行、测试夹具 | 调起它的命令 | `--rm` + 标签 `devbie.kind=ephemeral`（测试夹具用 `fixture`） | 跑完即消失，不留容器记录 |

产品面按项目各自的 ADR 执行，不在本约定内：nightwatch 生产三层编排（Caddy 80/443、ECR 镜像）、ledger 沙箱执行容器（每个 transform 节点一次容器，`--network none`、`--cap-drop ALL`、只读根文件系统）、crewbie 控制面编排。crewbie 运行时按设计（`crewbie-runtime/.trae/documents/design/00-overview.md`）第一版不建每 Run 容器。

### 镜像

- 唯一 Node 工具链镜像是 `devbie-node:24`，定义在 `images/node/Dockerfile`（`node:24-bookworm-slim` + git / curl / jq / ripgrep，`corepack enable`，npm 钉 `11.6.2`，398 MB），重建：`docker build -t devbie-node:24 images/node`。npm 必须与发布镜像（`node:24.13.0` 自带 11.6.2）同一版本：npm 11.21 起会静默跳过依赖的安装脚本，版本不同会让"本地装出来的树"与"发布构建装出来的树"语义分叉。镜像重建后只有**重建**各项目 `-shell` 容器才会生效，已在运行的容器继续用旧镜像。
- 项目依赖不进共享镜像，一律装在各项目自己的 `node_modules` 卷里。
- 数据存储镜像按 nightwatch 生产口径固定：`postgres:16-alpine`、`clickhouse/clickhouse-server:26.8-alpine`、`mongo:8`、`redis:8-alpine`；禁止用 `:latest`。
- 一次性命令行走官方镜像临时容器；需要 node 时用 `devbie-node:24`，不再用 `node:24-alpine` / `node:22-*` / `worldzhy/node` / `crewbie-node`。

### 端口块

每个产品一个百位段，段内按"前端 X100、后端 X101、其余顺延"分配：

| 项目 | 端口块 | 常驻用途 |
| --- | --- | --- |
| devbie | 2900-2999 | 框架仓自身命令 |
| nightwatch | 3100-3199 | 前端 dev `3100 → 3001`、后端 dev `3101 → 3000` |
| crewbie | 3200-3299 | web `3200 → 3000`、控制面 API `3201 → 3000`、数据库 `127.0.0.1:3202 → 5432` |
| ledger | 3300-3399 | 前端 dev `127.0.0.1:3300 → 1420`（Tauri webview 连宿主 3300） |
| knowbie | 3400-3499 | web `3400 → 3001`、控制面 API `3401 → 3000`、数据库 `127.0.0.1:3402 → 5432` |

- 同一产品内编号只增不改：前端 `X100`、后端 `X101`，数据存储等其余服务从 `X102` 起顺延（是否发布见下一条）。
- 数据存储默认不发布宿主端口（compose 内部网络可达即可，宿主机也没有 `psql`）；需要宿主直连时叠加 `compose.override.debug.yml` 覆盖文件，只发布到 `127.0.0.1:<本块内端口>`。当前唯一例外是 crewbie 数据库：仓库 `.env` 的 `PRISMA_DATABASE_URL` 指向 `host.docker.internal:3202`，容器与工具链 shell 共用同一个地址。
- 一次性容器不发布端口；确有需要时用 `-p 127.0.0.1::<容器端口>` 让 Docker 随机分配。
- 端口变化要同步三处：compose 的 dev 覆盖层、该仓未入库 `.env` 里的 URL / CORS 白名单（`ALLOWED_ORIGINS`）、本表。

### 标签与清理

容器统一带三个标签，compose 服务里写 `labels:`，一次性命令加 `--label`：

```bash
devbie.project=<devbie|nightwatch|ledger|crewbie>
devbie.kind=<product|toolchain|ephemeral|fixture>
devbie.purpose=<一句话用途>
```

清理只按标签与项目前缀做，禁止 `docker system prune -a`（会连带数据存储卷）：

```bash
docker container prune --filter label=devbie.kind=ephemeral
docker builder prune --filter until=168h
```

无标签容器必须逐个查明归属后按名删除，不得批量清。

### 各项目容器清单

容器名由 compose 派生为 `<项目>-<服务名>-<序号>`（单实例时为 `-1`），镜像名与 ECR 仓库名为 `${APP_NAME}-<服务名>`。禁止手写 `container_name`（它会静默关闭 `--scale`），禁止在名字里加 `dev` / `node` 这类环境词；部署名也不得取自仓库名，仓的拆分与合并不影响部署名（ADR-091）。寻址一律用服务名：`docker compose exec <服务名>`。

### compose 项目 = 产品

一个产品一个 compose 项目，项目名就是产品名（`nightwatch`、`crewbie`、`ledger`）。入口只有一处：devbie 的 `compose/<product>.yml`。它不定义服务，只按顺序 `include` 产品宿主仓的部署层与开发覆盖层：

| 层 | 文件 | 所有者 | 作用 |
| --- | --- | --- | --- |
| 框架 | `<repo>/deploy/compose.framework.yml` | 宿主仓（与 newbie 模板逐字节一致） | backend、caddy 等无状态框架服务 |
| 资源 | `<repo>/deploy/compose.datastores.yml` | 宿主仓（模板提供初版，只含 postgres；存在即不覆盖，其余由宿主补齐） | postgres、redis、mongo、clickhouse 与迁移/备份助手 |
| 应用 | `<repo>/deploy/compose.application.yml` | 宿主仓 | seed、web-scanner、渗透执行面 |
| 开发 | `<repo>/deploy/compose.override.dev.yml` | 宿主仓 | 只写"本机与实例的差异" |

- 数据存储的定义只有一份（宿主 `compose.datastores.yml`，四段同构、七项必填，ADR-093），开发环境不另抄一套，因此不会漂移；仓库根目录不再有 `docker-compose.yml`。
- 开发覆盖层只写三类差异：宿主端口（nightwatch UI `3100 → 3001` / API `3101 → 3000`，crewbie web `3200 → 3001` / API `3201 → 3000` / 数据库 `127.0.0.1:3202 → 5432`）、源码挂载与 `devbie-node:24`（含 `<仓库>-node_modules` 卷）、仓库未入库的 `.env`。镜像、健康检查、启动顺序、模块连线、容器名全部继承。env 面只有 `.env` 一个（2026-12-23 收敛）：数据存储凭证也由它插值（`POSTGRES_*` 等），不再有 `postgres-env` / `clickhouse-env` / `mongodb-env` 这类每引擎凭证文件；实例侧同样只渲染一份 `.env`。
- 部署链只显式传三层 `-f`（`start.sh` / `deploy.sh` / `backup.sh`），顺序为框架 → 资源 → 应用，覆盖层永远不进部署链；文件名也不用 `compose.override.yml`，避免被 Docker 自动加载。
- 网络一律用 compose 默认网络（`<项目>_default`），任何层都不写 `networks:`；只有"必须被 compose 项目之外按名接入"的网络才显式声明（当前仅 `penetration-egress`，runner 通过 Docker API 按名 attach），且用完整语义名。
- **结构性变更（网络 / 卷 / 服务拓扑）不需要专门的操作顺序**：发布动词只有一个——无参整栈收敛（ADR-092）。`deploy.sh` 不接受服务名，局部性来自期望状态与运行态的差异；镜像以完整引用（`<repo>@sha256:…`）持久化在 `deploy.config.json` 的四条键，由 `deploy.sh` 在 install 目录锁内回写，流水线注入 digest。每次发布的主机侧 plan / report 同时进入 SSM 输出与 `/opt/<app>/deploy-events.jsonl`，跨仓重启由此可见。实例私有的 compose 区块仍只由宿主手工维护（ADR-032），历史事故取证见 ADR-092「取证」。主机上仍跑着旧代 `deploy.sh` 时，第一次发布不是普通发布：按 ADR-092「补记（2026-12-17）：代际迁移条款」的六步执行。数据存储的定义与 env 面由 ADR-093 约束：服务定义只在 `compose.datastores.yml`，每个引擎服务只列举自己读的键（显式 `environment`，白名单相等由 `doctor` 校验；`env_file` 仅用于配置面就是应用键的服务，如 `backend` / `db-seed`）；部署管道键（镜像引用、ECR 前缀、APP_NAME、AWS_REGION）由入口脚本从 `deploy.config.json` export，不写任何文件、不进容器，`deploy.sh` 在就绪门之后断言运行中容器不含这些键。前端容器的运行时键按归属拆开：框架层声明绑定与前端框架自身的上报键（`PORT` / `HOSTNAME` / `HEARTBEAT_*`），产品键由宿主在 `compose.application.yml` 的 framework 块里以 `frontend: environment:` 追加。
- 入口把 `include` 的 `env_file:` 指向该仓未入库的 `.env`（应用键）；部署链只以 `--env-file .env` 提供插值源，部署管道键由入口脚本 export（ADR-093 补记 A）。
- 迁移与 seed 的 one-shot 服务在开发里改跑 `devbie-node:24` + 仓库挂载（`npx prisma migrate deploy`、`npm run migrate:clickhouse`、`npx prisma db seed`），顺序与生产一致，因此空库首次 `up` 会自动建库、迁移、seed。
- 卷：数据卷沿用项目前缀（`nightwatch_postgres-data`、`crewbie-pgdata`），依赖卷用 `name:` 固定为 `<仓库>-node_modules`，与工具链 shell 共用；`<project>-shell` 不在 compose 项目内，`docker compose down` 不会带走工具链与依赖卷。

每个项目一个工具链容器 `<project>-shell`，挂载 `/Users/worldzhy/src` → `/workspace`，并为该项目每个仓库接一个 Linux `node_modules` 卷（`ledger` 一个、`nightwatch` 两个、`crewbie` 三个）。因此 shell 能看到工作区所有仓库，但只保证本项目仓库的依赖可用。

| 项目 | 常驻容器 | 说明 |
| --- | --- | --- |
| nightwatch | `nightwatch-shell` | 挂工作区根；卷 `nightwatch-backend-node_modules` / `nightwatch-frontend-node_modules` 与两个 compose 服务共用；`~/.aws` 只读；不发布端口 |
| nightwatch | `nightwatch-backend-1`、`nightwatch-frontend-1`、`nightwatch-postgres-1`、`nightwatch-redis-1`、`nightwatch-clickhouse-1`、`nightwatch-mongo-1`、`nightwatch-web-scanner-1`（入口 `compose/nightwatch.yml`） | 前端 `3100 → 3001`、后端 `3101 → 3000`；数据存储经 compose 网络按服务名互连（`postgres`、`clickhouse`、`mongo`、`redis`），不发布宿主端口；`web-scanner` 与迁移/seed sidecar 同生产 |
| ledger | `ledger-shell` | 仓库挂 `/workspace`，卷 `ledger-node-modules`；Tauri 桌面应用，`vite` dev server 只服务本机 webview，不发布宿主端口 |
| crewbie | `crewbie-shell` | 仓库根挂 `/workspace`，卷 `crewbie-pnpm-store` 挂 `/store`；`pnpm` 由 corepack 按 `packageManager` 字段装出 |
| crewbie | `crewbie-postgres-1` / `crewbie-redis-1`（入口 `compose/crewbie.yml`） | 数据库宿主 `127.0.0.1:3202 → 5432`，是唯一给宿主侧工具直连的例外；redis 不发布端口 |
| crewbie | `crewbie-backend-1` / `crewbie-frontend-1`（入口 `compose/crewbie.yml`） | 控制面 API `npm run start:dev` 宿主 `3201 → 3000`；web `next dev --port 3001` 宿主 `3200 → 3001`，依赖在卷 `crewbie-web-node_modules` 里 |

> **状态（2026-12-21）**：本节描述的是**现行实现**，其契约已被 [ADR-098](decisions/ADR-098-release-contract-is-an-identity.md) 取代（发布内容 = 一个 bundle + `releaseId`，实例动词收窄为 `--observe` / `--apply <releaseId>`，plan 只作预览）。代码迁移完成前按本节操作；迁移后本节整体失效，不得再作为契约引用。

## 发布变更方案：plan / approve / apply（ADR-094）

需要"发布前先看这次会动到什么"时，走 `deploy.sh` 的方案契约，不另写脚本、不在 CI 侧复算：

```bash
cd /opt/<app>
scripts/deploy.sh --plan        # 按 secret 渲染 .env 后算方案，写 release-notes/<planId>.json 并输出 planId
DEPLOY_APPROVED_BY=<approver> DEPLOY_APPROVAL_REF=<ticket-or-run-url> \
  scripts/deploy.sh --apply <planId>
```

- **方案即契约**：`planId = sha256(canonical JSON)`（键排序、无空白、无尾部换行），文件在 `release-notes/<planId>.json`；任何一方都能重算校验，批准的与执行的不可能是两份内容。
- **四组事实**：`images`（服务 + `from`/`to` 完整引用）、`services`（compose 模型比较后的 `create` / `recreate` / `start` / `run`）、`migrations`（PG 待应用名、CH 待应用版本）、`env`（secret 键 × 读取它的服务，不含值）。不含提交列表，提交看 CI run summary。
- **事实来源**：镜像内 `prisma/migrations` 与 `clickhouse/migrations/V*.sql` 对比库内 `_prisma_migrations` / `_clickhouse_schema_migrations`；env 对比 Secrets Manager 键集与各服务解析后的 `environment`；重建范围来自 `compose config --hash` 与容器 `com.docker.compose.config-hash` label（不再解析 dry-run 文本）。任一读取失败即失败，不降级成空方案。
- **模型口径**（ADR-094 补记 C）：`.env` 只是 secret 的渲染缓存，`--plan` / `--apply` 都在算模型前先按 secret 重新渲染它（`mktemp` + `mv` 原子替换，渲染失败则旧文件不变、run 立即中止）。服务哈希在**内联了解析后 `environment` 的模型**上计算（`env_file: !reset []`），与容器 label 同一事实，所以 env 键或值变化引起的重建会出现在 `services[]`，批准后 secret 再变会以"漂移"被 `--apply` 拒绝。注意：`docker compose config --hash` 本身对 `env_file` 服务不等于容器 label（它哈希解析前的定义），不要在别处直接用它做重建判定。
- **`--apply` 的拒绝条件**（任一不满足即非零退出，且不写事件日志）：方案文件不存在；内容与 `planId` 不符；已过期（默认 1 小时，`DEPLOY_PLAN_TTL_SECONDS` 可调）；该 `planId` 已出现在 `deploy-events.jsonl`；当前 `deploy.config.json`、compose 模型、待应用迁移或 env 面与生成方案时不一致。
- **审批是外部信号**：`env.config.json` 的 `approvalRequired` 决定 `--apply` 是否必须携带 `DEPLOY_APPROVED_BY` 与 `DEPLOY_APPROVAL_REF`（staging 与 prod 现均为 `true`；缺省 `true`，未声明即要求审批，代码里没有环境名分支）。执行记录写入 `deploy-events.jsonl` 的 `approval: {by, at, ref}`；无该字段表示该环境显式声明了不需要审批。
- 无参 `deploy.sh` 仍是唯一发布动词；`--plan` / `--apply` 是同一收敛逻辑之上的"带方案"入口，不新增局部发布能力。栈停机（如数据库未起）时无参收敛仍可执行，此时事件日志中的迁移事实为空并告警；`--plan` / `--apply` 不会降级。
- **staging 实测（2026-12-20，实例 `i-056eaa2ebfd32f8d1`，compose v5.8.1）**：`--plan` 输出 `planId` 后，`services` 只含 `clickhouse-migrate` / `db-seed` / `postgres-migrate` 三个 one-shot 的 `run`，不再恒列 `backend` / `postgres` 的 `recreate`；同机临时 compose 项目对拍：`env_file` 服务的模型哈希与容器 label 相等（`4a2cfdc4…`），只改 `.env` 值后该服务哈希变为 `357c9da4…`、不读 `env_file` 的服务哈希不变——env 值变化因此会进 `services[]`。
- **staging 部署的前置门**（2026-12-20 实测）：`deploy-staging.yml` 的 "Verify the commit passed CI" 要求该 sha 上有名为 `verify` 且 `completed success` 的 check run，而 `ci.yml` 只在 dev → main 的 PR 上跑。刚推到 dev 的提交直接 dispatch staging 会以 `has no successful CI run (got: missing)` 失败；先 `POST /repos/worldzhy/<repo>/actions/workflows/ci.yml/dispatches {"ref":"dev"}` 跑一次 CI（job 名 `verify`），或等该提交进入 dev → main PR。
- **生产门比的是 PR head，不是"上一次 staging 验证过的提交"**（2026-12-20 实测）：`deploy.yml` 的 "Verify the commit was verified and is live in staging" 同时要求 ① PR head sha 上 `staging-verified` 状态为 success，② `/nightwatch/staging/release` 的 `backend` 等于该 head sha。因此 merge 前必须对**将被 promote 的 dev head 本身**跑一次 staging（哪怕只多一个 docs 提交），且跑完尽快合并——之后 dev 再前进，PR head 变化就会让门重新变红。变红后的修法：对当前 PR head 重跑 `Deploy (staging)`，成功后 `POST /repos/worldzhy/<repo>/actions/runs/<id>/rerun-failed-jobs` 重跑生产作业（从失败步骤继续，会真的构建并发布）。
- **secret 不得携带部署管道键**（staging 2026-12-19 实测）：`render-env.sh` 只把 secret 的键写进 `.env`，而 `env_file: ./.env` 的服务会原样继承；secret 里的 `APP_NAME`、`AWS_REGION` 之类孤儿键因此会进容器，就绪门按 ADR-093 D4 直接拒绝发布（`deployment plumbing reached the container env`）。这些键由入口脚本从 `deploy.config.json` export 供 compose 插值，不需要也不允许进 secret。
- **通知只发摘要**（ADR-094 补记 B）：`deploy.sh` 在 `=== deploy report ===` 之后输出一行 `=== deploy summary ===`（JSON：`planId`、镜像数、实际重建服务、迁移数、env 键数）；宿主通知转发这一行，不转发整份方案。完整 plan/report 留在 SSM 输出与 `deploy-events.jsonl`。

> **状态（2026-12-21）**：两段式形态继续生效，但批准对象与输入由 [ADR-098](decisions/ADR-098-release-contract-is-an-identity.md) 改为 `releaseId`（不再有 `planId`、`.sha` 配对与方案有效期，前端流水线并入同一次发布）。下文 `planId` / `sha` 入参属现行实现。

## 发布两段式：方案通知 → 人工 apply（ADR-095）

`nightwatch-backend` 的发布不再"一条 run 收敛到底"：plan 段算方案并发飞书，人看过之后手动 dispatch apply 段并填 `planId`。

| 段 | workflow | 触发 | 做什么 |
| --- | --- | --- | --- |
| plan | `Deploy (staging plan)` | 手动，输入 `sha` | 构建推送镜像 → 主机 `deploy.sh --plan` → 主机记 `release-notes/<planId>.sha` → 飞书发"待确认" |
| plan | `Deploy (prod plan)` | push 到 `main` | 同上，另加 provenance 与 staging 门 |
| apply | `Deploy (apply)` | 手动，输入 `environment` / `planId` / `sha` | 主机校验 `planId↔sha` 配对 → `--apply` → 健康检查 → staging 侧写记录与 `staging-verified` → 飞书发结果 |

```bash
# 1) 出方案（staging，人主动触发）
gh workflow run deploy-staging.yml -f sha=<40位 sha> --ref dev
# 2) 读飞书消息：planId、影响面、有效期；全量方案在 run 摘要与主机 release-notes/<planId>.json
# 3) 确认执行（environment 取 staging / prod）
gh workflow run deploy-apply.yml -f environment=staging -f planId=<64位> -f sha=<40位> --ref dev
```

- **plan 段不碰容器**：只构建推送镜像、`--plan`、写 plan 指针、发通知。`staging-verified` 与 `/nightwatch/staging/release` 只在 apply 段成功后写，所以"方案出来了"不等于"已验证"。
- **输入框的可见性**：`workflow_dispatch` 的输入只在 workflow 文件位于默认分支（`main`）时出现在 Actions 页面。apply 合并到 `main` 之前只能用 `gh workflow run` / API dispatch，或退化为手工 SSM（此时必须自带 `DEPLOY_APPROVED_BY` / `DEPLOY_APPROVAL_REF`，staging 的 `approvalRequired` 已是 `true`）。
- **提交记录与方案同址**：plan 写完 `release-notes/<planId>.json` 后紧接着写 `release-notes/<planId>.sha`（一行 40 位提交号）；apply 的远程脚本先校验该文件存在且等于输入 `sha`，再调 `--apply`。放在主机而不是 SSM 参数，一是部署角色的 IAM 只授权了 `parameter/<app>/<env>/release` 这一条，二是校验点与执行点同侧。
- **有效期 6 小时**（`DEPLOY_PLAN_TTL_SECONDS=21600`）：过期重跑 plan。过期之外还有漂移校验——批准后有人改 `deploy.config.json`、手动 `docker compose up`、迁移被应用、secret 键集变化，`--apply` 都会拒绝并要求重算方案，所以放宽有效期的代价只是"可能白跑一次 plan"。
- **apply 段不重复跑 provenance / staging 门**（ADR-095 D6）：两道门留在 plan 段，apply 执行的是人已批准的内容；重复跑会让"staging 后来被别的提交替换"阻塞一个已批准发布。
- **破窗路径**：无参 `deploy.sh` 仍是整栈收敛入口，**不经过审批门**（`release_plan_approval` 只在 `--apply` 分支调用）。栈停机救援才用它，事后在 `deploy-events.jsonl` 与飞书补说明。
- **并发**：同一环境内 plan 与 apply 共用 concurrency group `<env>-deploy-backend`，不会出现"方案正在 apply 时又算一份新方案"。
- **`--ref` 决定跑哪份编排**：`workflow_dispatch` 只要求 workflow 在默认分支注册，实际执行的文件版本取自 `ref`。修复只在 dev 时，dispatch 必须带 `--ref dev`，否则跑的是 main 上的旧版本（2026-12-20 实测，apply 因此白红了一次）。
- **主机脚本来自镜像**：`--apply` 执行的是 `/opt/nightwatch/scripts/`；`prepare_release_assets` 会从新镜像整体替换 `scripts/`，所以模板修正在"下发它的那次 apply"之后才生效。若坏的是脚本本身（apply 在替换之前就失败），先从目标镜像刷出那一份再重试：`CID=$(docker create <image> true); docker cp "$CID:/deploy/scripts/lib.sh" /opt/nightwatch/scripts/lib.sh; docker rm -f "$CID"`（2026-12-20 用这条把 `write_plan_override` 的换行修复带进 staging）。
- **核对发布引用的镜像摘要**：`compose.yml` 里写的是内层镜像摘要，不是 push 返回的索引摘要。索引里另带一条构建证明（`vnd.docker.reference.type: attestation-manifest`，平台为 `unknown/unknown`），其中含构建时间与运行编号，同源码两次构建也不相同；所以索引摘要不同不代表镜像变了。判断"发布内容是否真的变了"要取内层条目：
  ```sh
  aws ecr batch-get-image --repository-name <repository> --image-ids imageDigest=<索引摘要> \
    --query 'images[0].imageManifest' --output text
  # 在返回的 manifests 里取 platform 为 linux/<arch> 的那条 digest，忽略 attestation 条目
  ```
  同一提交重复构建、或只差文档的两个提交，内层摘要应相同（2026-12-22 以 web-scanner 取证：索引 `88562d95…` → `6799b932…`，内层两次均为 `2d944071…`）。

### staging 派发顺序与耗时（2026-12-27 实测）

- **frontend 镜像在 frontend CI 一过就派发**，与 backend CI 剩余时间并行。`Frontend image (staging)` 的 gate 只要求 frontend sha 上有 `verify` completed success，与 backend 无关；实测 backend CI 约 9.5 分钟（其中 `docker build --pull` 3.7 分钟）、frontend CI 约 5 分钟、frontend 镜像约 3.5 分钟——等 backend CI 完再派前端镜像会白等约 4.5 分钟。
- backend `Deploy (staging release)` 等 backend CI 完成**且** frontend 镜像已推：release 的 `Resolve the frontend image` 按环境指针解析镜像并校验 `org.opencontainers.image.revision` 等于 `frontendSha`（或留空接受指针当前值），否则失败。
- frontend dev head 未变（等于 `/nightwatch/staging/release` 的 `frontendSha`）时跳过 frontend CI 与镜像构建，`frontendSha` 留空。
- 派发前先查该 sha 是否已有 `verify` check-run，有则不重复 dispatch CI。staging 下限 ≈ max(backend CI, frontend CI + frontend 镜像) + release（约 4 分钟）+ apply（约 1.7 分钟），有 backend 改动时约 15 分钟。
- staging + prod 连做时，dev→main PR 在 staging 之前创建：PR 的 `pull_request` CI 产生的 `verify` 同时满足 staging gate 与 prod provenance gate，省掉同一 sha 上第二次 CI（只部署 staging 时不需要 PR）。
- 等待用链式脚本（一满足条件立即派发下一段），不要每段都等一次 20 秒轮询或工具往返。
- **CI 的镜像门禁要登录 ECR Public（2026-12-29 实测）**：`docker build --pull` 的基础镜像在 public.ecr.aws，共享 runner IP 的匿名配额耗尽时返回 `429 toomanyrequests: Data limit exceeded`（与代码无关：同一 digest 07:37 匿名拉取成功，09:17/09:21 两次失败）。`nightwatch-frontend` 与 `nightwatch-backend` 的 `ci.yml` 用环境中立角色 `nightwatch-ci`（`nightwatch-shared` 栈的 `CiRole`，只授 ecr-public 读/token，信任两仓的 `pull_request` 与 `ref:refs/heads/dev`，不绑定 GitHub Environment）登录；该 `verify` 同时服务 staging 发布与 dev→main 的 prod 晋升 PR，所以不能绑定 `environment:`，角色 ARN 放仓库级 secret `AWS_CI_ROLE_ARN`（环境级同名 secret 仍是 deployer 角色）。

## Git 推送（三步 fallback 模板，跨仓通用）

所有仓库一律 dev 分支（worldzhy-knowledge 例外直推 main），agent 直推，不留给用户。按以下模板执行，**不以 push 退出码为定论，必须 ls-remote 核对远端落地**：

```bash
BRANCH=dev  # worldzhy-knowledge 等特殊仓改为 main
REMOTE=refs/heads/$BRANCH

# Step 1：先 HTTP/1.1 + CRED（规避 HTTP/2 framing layer；认证无 credential cache，每次显式带）
git -c credential.helper= -c "credential.helper=$CRED" -c http.version=HTTP/1.1 push origin $BRANCH

# Step 1 失败时的 fallback：代理 + HTTP/1.1 + CRED（网络症状如 SSL timeout / port 443 超时）
git -c credential.helper= -c "credential.helper=$CRED" -c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897 -c http.version=HTTP/1.1 push origin $BRANCH

# Step 2（必做）：远端落地核对——exit 0 不等于推上了，ls-remote 直查远端 hash
REMOTE_HASH=$(git -c credential.helper= -c "credential.helper=$CRED" -c http.version=HTTP/1.1 ls-remote origin $REMOTE | awk '{print $1}')
LOCAL_HASH=$(git rev-parse HEAD)
[ "$REMOTE_HASH" = "$LOCAL_HASH" ] && echo "✅ pushed" || echo "❌ hash mismatch"
```

- 所有与远端交互的命令（push / fetch / ls-remote）**必须**显式带 `-c credential.helper= -c "credential.helper=$CRED"`——keychain 无可用条目、global config 无 helper，缺这个直接 403/认证失败。
- **前面那个空的 `credential.helper=` 不是笔误**（2026-12-20 实测）：系统级 `/Library/Developer/CommandLineTools/usr/share/git-core/gitconfig` 配了 `credential.helper=osxkeychain`，其 github.com 条目返回 `username=11963092` + 已失效密码，并在 helper 列表里先于内联 CRED 生效，症状是 `remote: Invalid username or token. Password authentication is not supported`。空值把已有 helper 列表清空，再挂内联 helper；`printf 'protocol=https\nhost=github.com\n\n' | git -c credential.helper= -c "credential.helper=$CRED" credential fill` 可验证解析出 `username=worldzhy`。
- HTTP/1.1 flag 与代理 flag 可叠加；不走 global git config，每次显式 `-c` 不污染系统状态。
- 偶发 "Empty reply from server" 重试即可。
- **禁止 push main**（worldzhy-knowledge 例外，直推 main）：GitHub ruleset 保护 main，agent 无 bypass 权限。
- 仓内不再维护待推清单文件：故意暂缓推送时在答复里说明原因并尽快补推。

## GitHub PAT 与宿主 git 工具链

GitHub PAT 在 `/Users/worldzhy/src/credentials/github`，两行均有效：L1 是 netrc 格式 classic PAT（`https://<uid>:gho_xxx@github.com`，git push 与 `check-runs` 都用它，取法 `head -1 /Users/worldzhy/src/credentials/github | cut -d: -f3 | cut -d@ -f1`）；L2 是 fine-grained PAT（`github_pat_` 前缀，2026-12-06 轮换，2027-01-05 到期，取法 `tail -1`，repo/actions/pulls 可读，但未含 Checks，`check-runs` 会 403）。错误取法仍会失败：`head -c 93` 截到两行混合体、`cat` 把整行当密码、把 L1 整行 URL 直接当密码。

`/usr/bin/git` 已是可用的 Apple Git 2.39.5（CLT 已装），本地 add/commit 与带 `-c credential.helper` 的 ls-remote/push 均直接可用，无需任何 PATH/GIT_EXEC_PATH 前导；错误的 GIT_EXEC_PATH（指到不存在目录）反而会导致 `remote-https is not a git command`。GUI 客户端自带发行版作为备选保留：

- `/Applications/GitHub Desktop.app/Contents/Resources/app/git/bin/git`（实测 2.56.0，首选）
- `/Applications/Sourcetree.app/Contents/Resources/git_local/bin/git`（备选）

**可粘贴前导（每个 Shell 调用都要带上，shell 状态不跨命令保留）**：
```bash
GIT_BIN="/Applications/GitHub Desktop.app/Contents/Resources/app/git/bin/git"
export PATH="$GIT_BIN:$PATH"
export GIT_EXEC_PATH="$(dirname "$(dirname "$GIT_BIN")")/libexec/git-core"
CRED='!f() { echo "username=worldzhy"; echo "password=$(head -1 /Users/worldzhy/src/credentials/github | cut -d: -f3 | cut -d@ -f1)"; }; f'
```

**commit 与 push 的门槛不同**：本地 `git add` / `git commit` 只需 PATH 前置——仓钩子内部会再调裸 `git`，不前置会落到 xcode 桩；`fetch` / `push` 走 https 时缺 `GIT_EXEC_PATH` 会报 `remote-https` helper 缺失，必须一并导出。认证无 gh / ssh 通道，且系统级 gitconfig 里的 `osxkeychain` 条目已失效（返回 `username=11963092` + 过期密码），所以私有仓 fetch/push 必须 `-c credential.helper= -c "credential.helper=$CRED"` 先清空再内联运行时读文件，token 不进 argv。

提交信息受 `commit-msg` 钩子门禁（禁止 Han 字符，英文 only）；`pre-commit` 钩子在 `public/*` 路径直接放行，不触发 docker lint/format。

**每次 commit 前硬性三步（机械检查，不可跳过）**：
```bash
# Step 1: git add 只用显式路径（禁止裸 git add -A，除非全仓唯一改动且已确认）
git add AGENTS.md .trae/documents/environment-runbook.md

# Step 2: staged 清单核对——发现无关路径立即剔除
git diff --cached --name-status
# → 核对输出只含本轮任务涉及的路径；看到 src/modules/、newbie-modules.json、
#   newbie-modules.lock.json 等本轮不碰的路径，立即 git restore --staged <path> 剔除后再 commit

# Step 3: commit + push（模板见"Git 推送"节；commit 是本地操作，不需要 credential helper）
git commit -m "..."
```

## 仓库 pre-commit 钩子机制（newbie/fewbie 生态 .githooks）

钩子用 `docker run --rm --network none node:24-alpine` 对挂载仓跑 eslint --fix + prettier --write 并重暂存，fail-closed。前置条件：仓内 node_modules 含 eslint/prettier 完整依赖树、本地存在 `node:24-alpine` 镜像（缺失会触发在线拉取）、钩子进程 PATH 里有真 git（裸 `git` 会落到 xcode 桩）。宿主 commit 前置 `export PATH`（GitHub Desktop git bin）+ `GIT_EXEC_PATH`。

## GitHub Actions OIDC sub 格式（2026-10-16 nightwatch 收口取证，跨项目适用）

较新仓库的 token `sub` claim 带 `@owner_id`/`@repo_id` 后缀（如 `repo:owner@11963092/repo@1394475744:ref:refs/heads/main`），老仓库仍是 `repo:owner/repo:ref:...`；IAM 信任策略需同时匹配两种格式。OIDC 报 AccessDenied 时 STS 不区分成因（secret 错/角色不存在/信任不匹配同一报错），定位法 = dispatch 一个 debug workflow 解码 JWT claims 看 sub（curl $ACTIONS_ID_TOKEN_REQUEST_URL，base64 解 payload），不要靠换 secret 盲试。

## npm 发布与容器内安装（2026-11-10 取证）

- 发布在**运行中的 node 容器**（`docker ps` 查 `devbie-work`，ID 会随容器重建变化）内执行，不在宿主机：`docker exec -w /home/worldzhy/src/devbie/packages/<pkg> <容器ID> npm publish --tag latest --access public`。只用 `latest`，不引入 stage dist-tag；1.x 线不发 major。
- 发布后 npm 侧有 "being processed" 延迟（分钟级），`npm view` 可能仍报旧版本；以 `curl -s https://registry.npmjs.org/-/package/@devbie%2F<name>/dist-tags` 为准再判断成功与否。
- 刚发布后立刻在容器内 `npm install` 可能报 `No matching version found`——容器 npm 命中了过期的 packument 缓存。加 `--prefer-online --no-audit --no-fund` 重试，不要误判为发布失败。
- 改 workspace 包版本后同步 `package-lock.json` 时，禁止用 `npm install --package-lock-only`（会引入大量 peer 标记噪音）；手改 lock 里该包的 `version` 字段。

## crewbie-runtime-orca 验证环境（2026-12-16 取证）

该仓是 pnpm 仓库，宿主机不装 node，全部检查在容器内跑：

```bash
docker run -d --name crewnode-check \
  -v /Users/worldzhy/src:/work -v /tmp/pnpm-store:/store \
  -w /work/crewbie-runtime-orca crewbie-node:24 \
  sh -lc "while true; do sleep 3600; done"
docker exec -w /work/crewbie-runtime-orca crewnode-check sh -lc "corepack enable && pnpm -v"
```

- 镜像用 `crewbie-node:24`（node 24.23.0）；`corepack enable` 按 `packageManager` 字段装出 pnpm `12.18.0`，后续脚本内的裸 `pnpm` 调用才能解析。
- `node_modules` 由 `pnpm install --ignore-scripts` 装出，Bun 只剩 JS 启动器，`pnpm check:changed` 会报 `Bun 1.4.4 from devDependencies is missing`。执行 `pnpm rebuild bun` 触发 `pnpm-workspace.yaml` 里 `allowBuilds: bun: true` 放行的 postinstall，`node_modules/.bin/bun --version` 应输出 `1.4.4`。
- `mobile/` 有独立 lockfile，不在 workspace 内；`check:changed` 的 Mobile Vitest 分支要求先 `pnpm --dir mobile install --frozen-lockfile`，否则报 `Mobile Vitest is missing`。
- 门禁为 `pnpm check:changed`（当前 59 项检查，约 6 分钟），在后台跑并轮询日志：`docker exec -d ... "pnpm check:changed > /tmp/check-changed.log 2>&1"`。

## AWS CLI 调用方式（2026-12-05 取证）

宿主机没有 `aws` 命令。统一走容器：`docker run --rm -v ~/.aws:/root/.aws:ro -e AWS_DEFAULT_REGION=us-east-1 -e AWS_PROFILE=nw-deployer -e AWS_PAGER= amazon/aws-cli <命令>`。默认 profile 无凭证，必须显式 `AWS_PROFILE=nw-deployer`（`~/.aws/credentials` 里有该段；`nightwatch-dev` 是 SSO，token 过期后需 `aws sso login`）。需要读仓内模板时额外挂 `-v /Users/worldzhy/src:/w`，用 `file:///w/<path>`。

## nightwatch 环境重建后的主机引导（2026-12-05 取证）

- `UserData` 改动在 CloudFormation 里是**原地更新**（不替换实例），所以 `UPDATE_COMPLETE` 之后新脚本并不在盘上，也不会因为重启而执行：cloud-init 的 per-instance user-data 只按 instance-id 跑一次。
- 触发方式：SSM 重放实例自己的 user-data，等价于重跑引导且幂等——
  `TOKEN=$(curl -sf -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 300'); curl -sf -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/user-data | bash`
- 该端点返回的是**已解码**的脚本（不是 base64），可直接 `| bash`。
- 全新环境没有镜像时，`/opt/nightwatch/bootstrap.sh` 会打印 WARNING 并以 0 退出；此时盘上只有 `deploy.config.json`、`env.config.json`、`bootstrap.sh`。等 CI 推完镜像后，部署工作流发现 `scripts/deploy.sh` 不存在会自动调 `bootstrap.sh` 完成首启，不需要人工 SSM。

## 其他路径与常量

- 全生态所有仓库通过 `@devbie/style-guide` 统一 peerDependencies 锁定 prettier `^3.9.9`，使用单一 canonical 配置，避免跨仓格式化漂移。
- 本地存储有 AWS AK/SK 凭证文件，路径为 `/Users/worldzhy/work/aws-aksk/henry_accessKeys.csv`。
- 执行 newbie modules add/apply 时，若容器内默认的模块 registry 指向 main 分支而 main 落后于 dev，需显式设置环境变量 `NEWBIE_MODULES_REF=origin/dev` 以获取最新的模块定义。
