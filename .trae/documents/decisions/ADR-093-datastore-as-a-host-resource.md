# ADR-093: 数据存储归资源——宿主静态清单与框架适配器

状态：已采纳（2026-12-19 用户拍板；由 `.trae/documents/designs/datastore-ownership-draft.md` 转正后删除该草稿；D2 的 compose 文件形态由 ADR-096 的行表取代，2026-12-20）
日期：2026-12-19

## 背景

同一台主机上跑着四个数据存储（postgres、redis、mongo、clickhouse），但它们由两套机制产生、按两种方式读取配置：

| 维度 | postgres | mongo | clickhouse | redis |
| --- | --- | --- | --- | --- |
| 服务定义由谁写 | 宿主 `compose.framework.yml` | 框架 `datastore-registry.ts` | 框架 `datastore-registry.ts` | 框架 `datastore-registry.ts` |
| 触发方式 | 无条件存在 | 由模块清单推出 | 由模块清单推出 | 由模块清单推出 |
| 配置读取 | 整份 `.env`（`env_file`） | 整份 `.env`（`env_file`） | 显式 `environment` | 显式 `environment` |
| 备份 | framework 区硬编码 label | 注册表 `backupEngine` | 注册表 `backupEngine` | 注册表 `backupEngine` |

代码侧是同一形状：postgres 的 `PrismaService` 由框架提供、`prisma/` 目录留在宿主；redis / mongo / clickhouse 由 registry 模块提供并装配到 `src/modules/<key>/`，其中 mongo 只有 model registry、没有 Service。

根因是 ADR-008 的分层依据：它把"框架服务"与"模块派生服务"按文件拆开，同时把"有状态"这件事分给了两个机制——框架必需的走特权路径（手写、无条件、永在），可选依赖的走模块派生路径（渲染、随清单生死）。判据是"框架是否必需"，而数据存储的共性是"长生命周期、不随发布变、不随业务模块变"，与"是否必需"无关。

2026-12-19 的一次生产发布把这一点变成可观测事实：`Deploy main`（run 50105337045）中 frontend、mongo、postgres 的镜像 `from == to`（分别是 `c721d55c…`、`mongo:8`、`postgres:16-alpine`），却全部 `Recreate`。容器环境变量取证：backend 98 个、frontend 100 个、postgres 102 个、mongo 104 个，均包含 `BACKEND_IMAGE` 等 7 个部署管道键；而 `.env` 只有 96 个键。同一次发布里，clickhouse（10 个键）与 redis（2 个键）未被重建——它们只读自己需要的键。两组差异仅在注入方式。

## 决策

### D1 数据存储是资源，不是模块

- **资源**：持有必须跨发布存活的数据的进程。有定义、有卷、有备份、有生命周期，宿主声明，永不随模块装卸消失。
- **模块**：无状态的代码能力（wiring、依赖、config 声明）。只声明"依赖哪个资源"，不产生任何服务。
- 判据：**这个进程是否持有必须跨发布存活的数据？** 是 → 资源；否 → 模块或框架服务。
- 推论：资源是"选型即定型"的静态事实；它的变化属于决策事件（换引擎、重写数据层），不是配置变更；版本升级是运维事件，不是装配动作。

### D2 部署侧：一个文件、四段同构

- 数据存储服务定义的唯一位置是宿主自有 `deploy/compose.datastores.yml`（实例 `/opt/<app>/compose.datastores.yml`）；模板只提供 `compose.datastores.yml.example` 与校验，不覆盖、不渲染；新宿主由 CLI 一次性 scaffold，其后所有权归宿主。
- 文件内四段结构相同，每段七项必填：`image`（pin）、`volumes`、`environment`（显式列举，空写 `[]`）、`healthcheck`、`labels.backup-engine`、迁移策略（独立 one-shot 段或显式 `none`）、资源上限（无则显式说明）。差异只允许出现在声明值里。
- `postgres` 从 `compose.framework.yml` 迁出；`compose.modules.yml` 退场——模块不再产生服务。compose 组合固定为 `-f compose.framework.yml -f compose.datastores.yml -f compose.application.yml`。
- 卷路径沿用 `./data/<key>` 约定（postgres 现为 `./data/postgres:/var/lib/postgresql/data`），迁移时逐字保留源路径与容器内路径。
- 判据：**文件边界 = 生命周期边界**。同文件内的服务一起升级、一起备份、一起不动。

### D3 代码侧：一个来源、一套契约

- `@devbie/newbie` 主包保留 Prisma 适配器（默认栈）与 `prisma/` 约定（模型留宿主）；三个引擎拆为独立包：`@devbie/newbie-redis`、`@devbie/newbie-mongo`、`@devbie/newbie-clickhouse`，宿主按需依赖。命名口径 `<生态>-<引擎>`，不带技术栈前缀、不重复 `datastore` 限定。
- 四个适配器实现同一契约：`DATASTORE_<ENGINE>` 注入 token、`<Engine>Service`、`onModuleInit` 建连、`onModuleDestroy` 优雅关闭、`health()`、`migrate()`（无迁移显式 `none`）。mongo 本次补齐 Service。
- 宿主在 `resources[]` 声明启用哪个数据库，框架据此生成 config 绑定；不再向 `src/modules/` 复制代码；`src/modules/` 只承载业务模块。
- `layer: datastore` 与 `newbie modules add redis|mongo|clickhouse` 退场；业务 import 从 `@/modules/<engine>` 改为包名（一次性 codemod）。

### D4 环境变量按服务划界

- `.env` 只放应用键（连接串、密码、第三方凭据），由宿主维护；`.env.deploy` 放部署管道键（四条镜像引用、ECR 前缀、APP_NAME、AWS_REGION），只由 `deploy.sh` 写回。
- 每个服务在 compose 中显式列举 `environment`；部署管道键只做插值，不进容器。compose 调用统一为 `--env-file .env --env-file .env.deploy`，顺序写死。
- 这是对 2026-12-19 取证中"配置传染"的直接修复：服务不再读取与自身无关的参数。

### D5 操作路径唯一，校验 fail-closed

| 操作 | 唯一路径 |
| --- | --- |
| 新增数据存储 | registry 之外的代码包 + 宿主清单加一段 + 校验通过 |
| 停服务（保留数据） | 从清单删段，发布 |
| 删除数据 | 删段 + 显式删除卷目录（与停服务是两个动作，发布者决定） |
| 升级引擎 | 改 `image`，维护窗口发布 |
| 重置数据库 | 删卷 + 重新发布（发布者权力，runbook 记录，不计事故） |
| 备份 / 恢复 | `backup.sh` 按 label 发现引擎 |

- 不提供 `resources` 子命令，不设防误删护栏，不提供"由模块自动带出服务"的隐藏路径。
- 校验：`doctor` 检查七项齐全、`environment` 与期望白名单**相等**（非子集）、运行中容器不得出现部署管道键、`resources[]` 与 `package.json` 依赖一致、`src/modules/` 下不得出现数据存储模块；`deploy/test/` 断言"仅一条镜像引用变化时非目标服务的 `compose config` 哈希不变"。

### D6 与既有 ADR 的关系

- **supersede ADR-008 D1**（compose 分层依据：由"框架 / 模块 / 宿主"改为"框架 / 资源 / 宿主"）与 **D3**（datastore 注册表即渲染真源）。
- **保留 ADR-008 D2** 的 rank 机制（`datastore < infrastructure < capability < feature`）；`datastore` 层名此后没有实例，但 rank 对剩余三层继续生效。
- **保留 ADR-008 D5**（backup.sh 按 label 发现引擎）：label 改由宿主清单静态写在服务上，机制不变。
- **ADR-092 D1/D2/D3 全部保留**；其"后果"节中"只有网络、卷、服务拓扑变化时才会重建全部容器"的判断被本次取证修正——env 面同样会触发重建，由 D4 消除。
- **资源上限**（WiredTiger 2G、clickhouse `memory.xml`）沿用现有注册表与框架 compose 的取值，随定义迁到宿主清单，由 D5 校验保证其存在。这些取值原先的注释标为 `ADR-015`，但本仓 ADR-015 是 apits 合并，属历史错引，本 ADR 不继承该引用。

## 不做

- 不引入 Kubernetes / Argo CD / Flux：ADR-092 的迁移触发条款未成立。
- 不引入"发布清单"这类第二份状态：沿用 ADR-080 的否决结论。
- 不提供 `resources` 子命令，不设防误删护栏（2026-12-19 裁决：重置数据库是发布者权力）。
- 不把 `prisma/schema.prisma` 的模型拆进 registry：其中含宿主业务实体，违反模块准入条件。
- 不为对称而把 Prisma 适配器拆出主包：它是默认栈的一部分。

## 后果

正面：

- 四个数据存储同一形态：一个文件、一段结构、一套校验、一套备份发现、一套 env 规则、一套代码契约；
- 日常发布不再触碰数据库与前端容器；重建只发生在"该服务自己的定义变了"时；
- 代码侧 import 与 Service 契约统一，`src/modules/` 回归业务语义；
- registry 定位收敛为业务与集成能力。

负面：

- 新增或升级数据存储需要逐宿主改一处（N 个宿主 N 份清单）；跨宿主一致性由校验规则兜住，而非由渲染保证；
- 三个引擎包各自发版，需要与主包的兼容矩阵；
- 迁移期容器全量重建一次，需要维护窗口；
- 业务 import 路径一次性变更。

## 迁移触发条款

以下任一成立即重新评估，另起 ADR 并标 `supersedes ADR-093`：

1. 宿主数量增长到 3 个以上，且要求"改一处全生效" → 回到"宿主声明 key + 框架渲染值"的混合形态；
2. 同一宿主按租户运行多套数据库 → 静态清单不足，需要 profile 隔离；
3. 某个引擎适配器开始需要宿主专属知识（例如必须读取宿主 schema 目录才能工作）→ 该适配器退回主包，并在契约中显式列出该依赖。

## 落地步骤

> 归属：`deploy/compose.*.yml`、`deploy/scripts/*.sh` 随 newbie-starter 下发；CLI 与 npm 包在 devbie；宿主为 nightwatch-backend 等 newbie 栈应用。

**框架（newbie-starter）**

1. 新增 `compose.datastores.yml.example`（四段 + 七项说明）；`compose.framework.yml` 移除 postgres 并把 postgres-migrate 迁出；
2. `render-env.sh` 输出拆两份（`.env` / `.env.deploy`）；
3. `start.sh` / `deploy.sh` / `backup.sh` 的 compose 调用改为三个 `-f` 与两个 `--env-file`。

**CLI 与包（devbie）**

4. 新建 `packages/newbie-redis`、`packages/newbie-mongo`、`packages/newbie-clickhouse`，实现统一契约；从 newbie-modules 迁入代码；
5. `newbie-cli`：移除 `compose.modules.yml` 渲染；按 `resources[]` 生成 config 绑定；`doctor` 增加 D5 的五条校验；`assemble --check` 收敛；
6. 发布三个包与 CLI，记录与主包的兼容矩阵。

**Registry（newbie-modules）**

7. 删除 mongo / redis / clickhouse 三个模块目录；`layer: datastore` 与相应 admission 条目退场。

**宿主（nightwatch-backend 等）**

8. scaffold `compose.datastores.yml`（值取自现有注册表与模板，卷路径逐字保留）；`db-seed` 迁入 `compose.application.yml`；
9. 按需增加三个包的依赖，执行 import codemod，删除 `src/modules/{redis,mongo,clickhouse}`；
10. 升级 CLI pin，跑 `doctor` 与 `assemble --check`。

**验证**

11. staging：发一次后端（plan 只含 backend 家族）；改一次 mongo 的 `image`（只有 mongo 重建）；`deploy-events.jsonl` 留证；
12. prod：维护窗口内一次全量重建（最后一次），随后按普通发布取证"只重建变化服务"。

**文档**

13. ADR-008 加状态行与补记（D1/D3 被取代、D2/D5 保留）；ADR-092 加补记指向；
14. `environment-runbook.md` 的「容器分层、命名与端口块」「结构性变更」两节改写；`backlog.md` 登记落地项。

## 取证（2026-12-19）

- 样本：prod `i-04efc5d5a3bcd2fe1`，`Deploy main` run 50105337045 写入的 `deploy-events.jsonl` 第 2 行；
- `Recreate` 且 `from == to` 的服务：frontend（`c721d55c…`）、mongo（`mongo:8`）、postgres（`postgres:16-alpine`）；
- 容器环境变量：backend 98 / frontend 100 / postgres 102 / mongo 104，均含 7 个部署管道键；`.env` 96 键；
- 对照组：clickhouse 10 键、redis 2 键，同一次发布未被重建；
- 结论：重建不是定义变化，而是读取了无关参数；D4 针对此事；D1–D3 针对其成因（两套机制、两种载体）。

## 补记（2026-12-19）：断裂式切换与 env 面最终口径

本补记修订落地方式与 D4 的实现条款，不改变 D1–D3 的方向。

**A. 部署管道键不落盘。** 取消 `.env.deploy`。`deploy.config.json` 是唯一落盘真源；`resolve_image_tags` 在 `start.sh` / `deploy.sh` / `backup.sh` / `render-env.sh` 四个入口 export，compose 从进程环境插值。缺值时 compose 直接失败；不提供 `--env-file .env.deploy`，也不保留"文件存在才加参数"的分支。ADR-008 的镜像引用补记据此调整：取值方式不变，不再复制到任何 env 文件。

**B. env 面不变的部分。** `.env` 只放应用键；容器只读自己需要的键；部署管道键永不进入容器。backend 保留 `env_file: ./.env`（它的配置面就是应用键），postgres / frontend 按需收窄。

**C. backend 的依赖门控改为宿主侧声明。** `compose.modules.yml` 退场后，模块数据存储的 `depends_on` 没有渲染载体。初稿曾写"在 framework 静态声明并标 `required: false`"，实测 compose 2.40 仍报 `depends on undefined service`——`required: false` 只覆盖 profile 未启用的服务，不覆盖"模型里完全不存在的服务"。最终口径：framework 只声明 postgres 与 postgres-migrate（每个宿主都有）；宿主在 `compose.datastores.yml` 里扩展 `backend` 的 `depends_on` map，紧挨着它启用的那些服务，`doctor` 校验"已定义的 datastore 服务都被 backend 依赖覆盖"。

**D. 断裂式切换，不设过渡阶段。** 原「落地步骤」的阶段划分取消，四个仓同批合并，运行态一次切换：

1. **框架**：`compose.framework.yml` 移除 postgres 与 postgres-migrate、补静态可选依赖；新增 `deploy/compose.datastores.yml`（模板初版只含 postgres + postgres-migrate，宿主存在即不覆盖，其余数据存储由宿主按需补齐）；`lib.sh` 的组合固定为 framework + datastores + application；`render-env.sh` 只写 `.env`；
2. **CLI 与包**：三个 `@devbie/newbie-<engine>` 包与统一契约；`newbie-cli` 停止渲染 `compose.modules.yml` 与 datastore 注册表；`doctor` 校验七项、白名单相等、部署键不进容器、`resources[]` 与依赖一致；
3. **registry**：删除 mongo / redis / clickhouse 三个模块目录；
4. **宿主**：提交 `compose.datastores.yml`（补 redis / mongo / clickhouse 三段，卷路径逐字保留）、安装三个包、import codemod、删除 `src/modules/{redis,mongo,clickhouse}`、升级 CLI；
5. **部署**：一次收敛，所有容器重建一次（数据卷不动）。

**E. 顺序约束。** 四仓的 dev 提交可任意顺序合并；宿主运行态切换必须在四仓就绪后进行。切换前宿主不得把模板 pin 升到含本补记的提交，因为旧 CLI 仍会渲染一份不参与组合的 `compose.modules.yml`（无害，但会让诊断信息与终态不一致）。

**G. 切换首个发布需要一次脚本刷新。** `deploy.sh` 的资产解包在它自己运行之后，执行的是宿主机上的旧脚本，因此第一次按三层组合发布时，旧 `deploy.sh`/`lib.sh` 仍用 `compose.modules.yml` 组合，新 `compose.framework.yml`（已无 postgres）配旧模块层会报 `depends on undefined service "postgres"`。2026-12-19 实测：staging 与 prod 各手工执行一次「从新镜像解包 scripts + compose.framework.yml + Caddyfile.tmpl、删除 compose.modules.yml」后，`deploy.sh` 重启即成功（staging 与 prod 均通过就绪门，redis 未被重建、其余存储各重建一次）。此后发布不再需要该步骤；操作步骤记录在 nightwatch-backend 的 production-runbook「一次性脚本刷新」节。

**F. 与前面补记的关系。** 本补记取代 ADR-008 镜像引用补记中"复制到 env 文件"的表述，以及本 ADR 落地步骤 1–3 的实现口径；D1–D3、D5 与迁移触发条款不变。

## 补记（2026-12-19）：D4/D5 的落位与前端 env 面的宿主扩展点

D5 要求的三条断言按"谁观测得到"落位，决策正文不变：

- **env 面白名单**（`doctor`，静态）：`compose.datastores.yml` 里每个引擎服务——含框架必需的 `postgres` 及其 `<key>-migrate`——必须用显式 `environment`，且其中 `${…}` 引用的键集合与该引擎的容器契约**相等**（不是子集）；出现 `env_file` 直接判错。宿主私有服务（备份助手一类）不在引擎契约内，跳过。实现见 `packages/newbie-cli/src/core/datastore-compose.ts`。
- **运行中容器不得携带部署管道键**（`deploy.sh`，运行态）：`doctor` 在本仓运行，看不到实例上的容器，该断言落在收敛后的就绪门（`assert_no_plumbing_env`），失败即发布失败并列出 `<服务>:<键>`。
- **compose 模型不变性**（`deploy/test/compose-env.test.sh`）：以 `docker compose config --format json` 断言"换一条镜像引用只影响该服务"与"后端专属应用键不进入 postgres / caddy / frontend"。

同时补齐 D4 的收窄：`postgres` 只读 `POSTGRES_*` 三键、`postgres-migrate` 只读 `PRISMA_DATABASE_URL`、`clickhouse-migrate` 只读四个连接键、`clickhouse-backup` 不再读整份 `.env`、`penetration-runner` 只读三个部署键（代理地址是固定栈内地址；端口、轮询间隔、egress 网络与容器 id 保留代码默认值，不注入——空串会让 `??` 默认失效）。前端容器的运行时键按归属拆开：绑定与前端框架自身的上报契约（`PORT` / `HOSTNAME` / `HEARTBEAT_*`）留在框架层，产品键由宿主在 `compose.application.yml` 的 framework 块里以 `frontend: environment:` 追加——与补记 C 同形的扩展点，框架文件因此仍不含宿主词汇。`backend` 与 `db-seed` 保留 `env_file`：它们的配置面就是应用键（D2 的例外）。

落位后的可见行为：一次普通后端发布只重建 backend 家族；某个应用键变化不再重建 postgres、前端与各 migrator。
## 补记（2026-12-19，staging 实测）：引用差异驱动重建的取证

staging（`i-056eaa2ebfd32f8d1`）把落地步骤 11–12 缺的两条取证补齐。观测口径：常驻服务看 `docker ps` 的 `CreatedAt`，`deploy-events.jsonl` 的 `report` / `plan` 给出决策依据；`postgres-migrate`、`clickhouse-migrate`、`db-seed` 是 one-shot，每次 `up -d` 都会重新执行，不计入重建。

**基线**（改动前，UTC）：`backend` 10:00:15、`web-scanner` 10:00:15、`frontend` / `mongo` / `postgres` / `clickhouse` 09:56:47、`redis` 06:10:14（12-17）、`caddy` 06:10:14（12-17）。`compose.datastores.yml:78` 为 `image: mongo:8`，运行镜像 digest 为 `mongo@sha256:34be06c7f5c32c92e765027e9a06b6dd7765906e724a809e3e988155695bf236`。

**取证明一（只有一个引用变化）**：把该行改成 `mongo:8@sha256:34be06c7…`（内容零变化，只让引用变），跑无参 `deploy.sh`（SSM `c1e54f95-82a6-4220-b234-cd0cb888cfa2`，exit 0）。`deploy.sh` 报告 `mongo recreated: mongo:8 -> mongo:8@sha256:34be06c7…`；`deploy-events` 末条 `recreated=mongo`，`plan` 中唯一非 `Running` 的动作是 `mongo: Recreate/Recreated`；`docker ps` 只有 `nightwatch-mongo-1` 的 `CreatedAt` 变为 13:10:47，其余七个常驻服务不变。

**取证回滚（同一口径再验一次）**：恢复该行为 `mongo:8` 再收敛（SSM `c916de60-06a1-4a9a-8d22-72e810a55a3b`，exit 0），报告 `mongo recreated: mongo:8@sha256:34be06c7… -> mongo:8`，`CreatedAt` 13:12:08，其余服务仍不变。实例文件已还原，未保留 digest 固定——数据存储是否也纳入 digest 纪律属独立决策，不在本次取证范围。

**取证明二（普通发布）**：同日 `2026-12-19T10:01:05Z` 的 staging 真实发布（切换之后），`wrote=backend,webScanner,penetrationRunner`，`recreated=backend,clickhouse-migrate,db-seed,postgres-migrate,web-scanner`，`reused=caddy,clickhouse,frontend,mongo,postgres,redis`——后端家族与 web-scanner 被重建，其余常驻服务全部复用。

**未覆盖**：prod 未为取证单独制造一次发布；下一次 prod 真实发布按同一口径顺带核对，命令已固化在 nightwatch-backend `.trae/documents/production-runbook.md` §1.6。
