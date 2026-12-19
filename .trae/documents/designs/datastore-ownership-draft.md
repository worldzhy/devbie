# 数据存储归属与配置传染 —— 临时基线（TEMPORARY）

> 性质：临时草稿，**不进 ADR 序列**。用途是把问题、判据、取证与方案固定下来；定稿后转入 ADR-093 正文并删除本文件。
> 建档：2026-12-19；方案方向同日确认（§3 形态层、§6），待转 ADR-093。

## 1. 现状

同一台主机上有四个数据存储（postgres、redis、mongo、clickhouse），但它们由两套机制产生、按两种方式读取配置：

| 维度 | postgres | mongo | clickhouse | redis |
| --- | --- | --- | --- | --- |
| 服务定义由谁写 | 宿主 `compose.framework.yml` | 框架 `datastore-registry.ts` | 框架 `datastore-registry.ts` | 框架 `datastore-registry.ts` |
| 触发方式 | 无条件存在 | 由模块清单推出 | 由模块清单推出 | 由模块清单推出 |
| 配置读取 | 整份 `.env`（`env_file`） | 整份 `.env`（`env_file`） | 显式 `environment`（10 键） | 显式 `environment`（2 键） |
| 备份 | framework 区硬编码 label | 注册表 `backupEngine: mongodb` | 注册表 `backupEngine: clickhouse` | 注册表 `backupEngine: redis` |
| 迁移 | 宿主 `prisma migrate` | 无 | 渲染 one-shot 服务 | 无 |

结论：同类资源、两套出身、两种配置注入方式。这是"不一致"的可指认来源。

## 2. 问题

按严重度排列，均可在不改动运行态的前提下判定。

- **P1 配置传染（已取证，见 §4）**：服务读取整份参数表，于是"别的服务换镜像"会让它被判为配置变化而重建，即使它自己的定义一个字没动。
- **P2 生命周期与装配语义纠缠**：mongo / clickhouse 的服务存在性由模块清单推出，`modules remove` 同时停掉服务；数据卷留在磁盘但无归属。postgres 无此问题（它不从模块推出），因此同类资源在不同机制下有不同的"卸载后果"。
- **P3 动作无法分别表达**：重建容器与删除数据卷是两件事。此前草案用 `resources remove --purge-data` 把两者压在一个动词里，已于 2026-12-19 撤销——不是需要护栏，而是需要两个动作各自可表达。
- **P4 代码侧同一类不一致（已取证，见 §6.9）**：postgres 的 Service 由框架提供（`PrismaService`，不在 `src/modules/`），redis / mongo / clickhouse 由 registry 模块提供并装配到 `src/modules/<key>/`。同一个概念两种载体；mongo 只有 model registry、没有 Service，导出形态也不齐。

## 3. 判据与临时基线

判据层用于检验方向；形态层是候选，逐条标注它所依赖的判据。

### 判据

- **B1**〔事实〕数据存储的定义极少变化，代码每天变；两者不该共用一套触发机制。
- **B2**〔断言，待检验〕跨宿主一致性目前只有单宿主承重，不构成"生成机制"的理由；用规则校验即可。
- **B3**〔断言〕非法状态只能用结构消除，不能用命令纪律或文档约定消除。
- **B4**〔断言〕为"不会发生的变化"建机制，是负债。
- **B9**〔事实，已取证〕参数表没有按服务划界，是 P1 的成因。
- **B11**〔裁决，2026-12-19〕发布意图与执行结果必须一致；推导不出的副作用是缺陷，发布者显式声明的动作不是缺陷。

### 形态（2026-12-19 确认）

- **B5**〔确认〕数据存储服务定义的唯一位置 = 宿主自有 `compose.datastores.yml`；模板只提供示例与校验，不覆盖、不渲染。
- **B6**〔确认〕七项必填：image pin / volumes / environment 白名单 / healthcheck / backup label / migrate 策略 / 资源上限；缺一项即校验失败。
- **B7**〔确认〕模块只声明依赖 key；`layer: datastore` 退化为 lint 标签；装配不产生服务，`compose.modules.yml` 退场。
- **B8**〔确认〕compose 三个文件、两类所有权：`framework`（模板同步：backend / frontend / caddy）、`datastores`（宿主所有：四个数据库 + 两个 migrate）、`application`（宿主所有：业务与安全服务 + `db-seed`）。
- **B10**〔裁决，2026-12-19〕删数据不设护栏，但必须能被单独表达。
- **B12**〔确认，2026-12-19〕数据存储适配器只有一个来源（框架 npm 包），宿主按需依赖、按 `resources[]` 启用；`src/modules/` 只承载业务模块。

## 4. 取证（2026-12-19，prod `i-04efc5d5a3bcd2fe1`，只读）

**样本**：`Deploy main`（run 50105337045）写入的 `deploy-events.jsonl` 第 2 行。

被重建服务的新旧镜像对比：

| 服务 | from | to | 判定 |
| --- | --- | --- | --- |
| backend / web-scanner / postgres-migrate / db-seed / clickhouse-migrate | `76833b77…` 等 | `af943eb0…` 等 | 镜像真变，重建合理 |
| frontend | `c721d55c…` | `c721d55c…` | 相同 |
| mongo | `mongo:8` | `mongo:8` | 相同 |
| postgres | `postgres:16-alpine` | `postgres:16-alpine` | 相同 |

容器内的环境变量（`docker inspect`）：

| 容器 | 环境变量总数 | 含有的部署管道键 |
| --- | --- | --- |
| backend | 98 | 7（BACKEND_IMAGE / FRONTEND_IMAGE / WEB_SCANNER_IMAGE / PENETRATION_RUNNER_IMAGE / ECR_REPOSITORY_PREFIX / APP_NAME / AWS_REGION） |
| frontend | 100 | 同上 7 |
| postgres | 102 | 同上 7 |
| mongo | 104 | 同上 7 |
| clickhouse | 10 | 0 |
| redis | 2 | 0 |

`.env` 共 96 个键，容器环境变量数 ≥ 96，说明为整份注入。

**对照**：同一次发布、同一份参数表，clickhouse 与 redis 未被重建，它们只读自己需要的键；postgres / mongo / frontend 被重建，它们读整份。两组差异只在于注入方式。

**结论**：三个服务的重建不是定义变化，而是读到了与自己无关的参数变化。P1 成立，B9 由"待验证"改为"事实"。

## 5. 边界与已生效裁决

- 产品是否真实上线，由发布者声明；机制设计不依赖该判断，也不由 agent 推断。
- 发布者有权重置数据库，包括上线之后；这是发布者的责任，不属于缺陷。
- 因此机制不设防误删护栏（不引入 `required` 保护、双重确认、`--purge-data` 式开关）。
- ADR-092 迁移触发条款第 4 条的计数口径需修正：计入的是"动作导致与意图不一致的后果"，不是"发布者主动重置"。

## 6. 方案（2026-12-19 确认）

目标：四个数据存储一个文件、一段结构、一套校验、一套备份发现、一套 env 规则、一个发布动词。差异只允许出现在声明值里。

### 6.1 文件落点与所有权

| 文件 | 所有权 | 内容 |
| --- | --- | --- |
| `compose.framework.yml` | 模板同步（宿主禁改） | backend / frontend / caddy |
| `compose.datastores.yml` | 宿主所有（模板只给 example 与校验） | postgres / redis / mongo / clickhouse + postgres-migrate / clickhouse-migrate + 备份助手 |
| `compose.application.yml` | 宿主所有（私有区） | web-scanner / penetration-* / `db-seed` 等业务与安全服务 |

实例路径：`/opt/<app>/compose.datastores.yml`。`compose.modules.yml` 退场。

判据：文件边界 = 生命周期边界。同文件内的服务一起升级、一起备份、一起不动。

### 6.2 四段同构

每段必填七项：`image`（pin）、`volumes`、`environment`（显式列举，空也写 `[]`）、`healthcheck`、`labels.backup-engine`、迁移策略（独立 one-shot 段或显式 `none`）、资源上限（无则显式说明）。示意：

```yaml
services:
  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    volumes: ["./data/postgres:/var/lib/postgresql/data"]
    environment: [POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB]
    labels: { newbie.backup-engine: postgres }
    healthcheck: { test: ["CMD-SHELL", "pg_isready -U $$POSTGRES_USER -d $$POSTGRES_DB"], interval: 10s, timeout: 5s, retries: 5 }

  mongo:
    image: mongo:8
    restart: unless-stopped
    command: ["mongod", "--wiredTigerCacheSizeGB", "2"]
    volumes: ["./data/mongo:/data/db"]
    environment: []
    labels: { newbie.backup-engine: mongodb }
    healthcheck: { test: ["CMD", "mongosh", "--quiet", "--eval", "db.adminCommand('ping').ok"], interval: 15s, timeout: 5s, retries: 5 }
```

redis（密码走 `command` 插值、`environment: []`）与 clickhouse（四键白名单 + `ulimits` + `memory.xml` 挂载）同构，差异只在值。

### 6.3 compose 调用与环境变量

```bash
docker compose -f compose.framework.yml -f compose.datastores.yml -f compose.application.yml \
  --env-file .env --env-file .env.deploy up -d
```

- `.env`：应用键（连接串、密码、第三方凭据），由宿主维护；
- `.env.deploy`：部署管道键（四个镜像引用、ECR 前缀、APP_NAME、AWS_REGION），只由 `deploy.sh` 写回，**只做插值，不进容器**；
- `start.sh` / `deploy.sh` / `backup.sh` 三处调用点统一为上述参数与顺序。

### 6.4 操作路径（每种操作只有一条）

| 操作 | 唯一路径 | 保障 |
| --- | --- | --- |
| 新增数据存储 | registry 装代码模块 + 宿主清单加一段 + 校验通过 | 七项缺一即失败 |
| 停服务（保留数据） | 从清单删段，发布 | 卷不动 |
| 删除数据 | 删段 + 显式删除卷目录 | 与"停服务"是两个动作，发布者决定 |
| 升级引擎 | 改 `image`，维护窗口发布 | 只有该服务重建 |
| 重置数据库 | 删卷 + 重新发布 | 发布者权力，runbook 记录，不计事故 |
| 备份 / 恢复 | `backup.sh` 按 label 发现引擎 | 四个数据库同一条代码路径 |

无 `resources` 子命令，无防误删护栏，无"由模块自动带出服务"的隐藏路径。

### 6.5 校验（结构性，不靠自觉）

- `newbie doctor`：四个数据存储是否都在清单内、七项是否齐全、`environment` 与期望白名单**相等**（非子集）；
- `newbie doctor`：运行中容器的环境变量出现部署管道键即失败；
- `deploy/test/`：仅一条镜像引用变化时，非目标服务的 `compose config` 哈希必须不变。

### 6.6 迁移顺序与一次性代价

1. newbie-starter：新增 `compose.datastores.yml.example`、framework 移除 postgres、`render-env.sh` 输出拆两份、三处调用点改参数；
2. newbie-cli：移除 `compose.modules.yml` 渲染、模块只解析依赖、`doctor` 加三条校验；发版；
3. 两个宿主：scaffold 清单（值取自现有注册表与模板）、`db-seed` 迁入 application、升级 CLI；
4. staging：发一次后端（plan 只含 backend 家族），再改一次 mongo 的 image（只有 mongo 重建）；
5. prod：一次维护窗口，容器重建一次（最后一次）；`volumes` 逐字保留（`./data/<key>` → 同容器内路径），否则会挂空卷。

### 6.7 可证伪点

- 宿主数增长到 3+ 且要求"改一处全生效" → 回到"宿主声明 key + 框架渲染值"的混合形态；
- 出现同宿主按租户跑多套数据库 → 静态清单不足，需 profile 隔离，另立 ADR。

### 6.8 与 ADR 的关系

转 ADR-093：supersede ADR-008 的 D1（分层依据）与 D3（注册表即渲染真源）；保留 D2（层名与 rank）与 D5（label 备份分发）；ADR-092 加补记指向，D1/D2/D3 全部保留。

### 6.9 代码侧：数据存储适配器归框架（2026-12-19 确认）

与部署侧对偶：部署侧"数据库服务定义只有一个文件"，代码侧"数据库适配器只有一个来源"。

**现状（取证）**

| 数据库 | Service 代码 | 装配位置 | schema / 迁移 |
| --- | --- | --- | --- |
| postgres | 框架注入 `PrismaService` | 不在 `src/modules/` | `prisma/schema.prisma`（模型留宿主）、`prisma/migrations/` |
| redis | registry `packages/modules/redis` | `src/modules/redis` | 无 |
| mongo | registry `packages/modules/mongo` | `src/modules/mongo` | 模型由业务侧注册，无迁移 |
| clickhouse | registry `packages/modules/clickhouse` | `src/modules/clickhouse` | 模块内 `clickhouse.model.ts`、`migration/`、`cli/` |

**包边界**

| 包 | 内容 | 宿主是否必装 |
| --- | --- | --- |
| `@devbie/newbie` | 主包 + Prisma 适配器（默认栈），`prisma/` 约定留宿主 | 是 |
| `@devbie/newbie-redis` | `RedisService`、health、关闭钩子 | 按需 |
| `@devbie/newbie-mongo` | `MongoService`、model registry、health | 按需 |
| `@devbie/newbie-clickhouse` | `ClickhouseService`、model、migration、cli | 按需 |

命名口径：`<生态>-<引擎>`，不带技术栈前缀、不重复 `datastore` 限定；导出统一为 `<Engine>Service`。mongo 现有代码只有 model registry，本次补齐 Service，否则只是把不一致挪了位置。

**统一契约（四个都实现）**

| 成员 | 内容 |
| --- | --- |
| token | `DATASTORE_<ENGINE>` 注入 token |
| Service | `<Engine>Service`（Prisma / Redis / Mongo / Clickhouse） |
| 生命周期 | `onModuleInit` 建连、`onModuleDestroy` 优雅关闭 |
| health | `health(): Promise<{ ok: boolean; detail?: string }>` |
| migrate | `migrate(): Promise<void>`；无迁移显式声明 `none`（redis / mongo） |

**装配与配置**

- 宿主 `resources[]` 声明启用哪个数据库，框架据此生成 config 绑定，不再向 `src/modules/` 复制代码；
- `layer: datastore` 与 `newbie modules add redis|mongo|clickhouse` 退场；
- 业务 import 从 `@/modules/<engine>` 改为包名（一次性 codemod）。

**校验**

- `doctor`：`resources[]` 与 `package.json` 依赖必须一致（声明未装、装未声明都报错）；
- `doctor`：`src/modules/` 下不得出现数据存储模块；
- 类型级测试：四个 Service 必须实现统一契约。

**代价（事实，不作反对理由）**

- 三个包各自发版，需要与 `@devbie/newbie` 的兼容矩阵（peerDependency）；
- registry 不再承载数据库代码，其定位收敛为业务与集成能力；
- `modules apply --check` 覆盖缩小，datastore 一致性改由 npm 版本 + `doctor` 保证。

**可证伪点**：若某个引擎的适配器开始需要宿主专属知识（例如必须读取宿主的 schema 目录才能工作），说明它不适合独立包，应退回主包并在契约里显式列出该依赖。

## 7. 不做

- 不引入 k8s / Argo CD / Flux（ADR-092 迁移触发条款未成立）。
- 不引入"发布清单"这类第二份状态（ADR-080 结论沿用）。
- 不为"防误删"增加任何确认机制（§5）。
- 不在判据与形态确认前修改任何运行态或业务代码。

## 8. 变更记录

- 2026-12-19：建档；固化 P1–P3、B1–B11、prod 取证；撤销 `resources remove` 与防误删护栏两项草案。
- 2026-12-19：方案方向确认——B5–B8 由"候选"改为"确认"；§6 由"未决问题"改写为完整方案（文件落点、四段同构、调用参数、操作路径、校验、迁移顺序、可证伪点、与 ADR 的关系）。
- 2026-12-19：确认代码侧方案（§6.9）与包名 `@devbie/newbie-<engine>`；新增 P4（代码侧不一致）与 B12；registry 的三个数据存储模块迁入 devbie packages，`layer: datastore` 与 `modules add <engine>` 退场。