# 数据存储归属与配置传染 —— 临时基线（TEMPORARY）

> 性质：临时草稿，**不进 ADR 序列**。用途是把问题、判据与取证固定下来，供后续逐项确认；定稿后转入 ADR-093 正文并删除本文件。
> 建档：2026-12-19。所有"候选"标记的条目均未拍板。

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

## 3. 判据与临时基线

判据层用于检验方向；形态层是候选，逐条标注它所依赖的判据。

### 判据

- **B1**〔事实〕数据存储的定义极少变化，代码每天变；两者不该共用一套触发机制。
- **B2**〔断言，待检验〕跨宿主一致性目前只有单宿主承重，不构成"生成机制"的理由；用规则校验即可。
- **B3**〔断言〕非法状态只能用结构消除，不能用命令纪律或文档约定消除。
- **B4**〔断言〕为"不会发生的变化"建机制，是负债。
- **B9**〔事实，已取证〕参数表没有按服务划界，是 P1 的成因。
- **B11**〔裁决，2026-12-19〕发布意图与执行结果必须一致；推导不出的副作用是缺陷，发布者显式声明的动作不是缺陷。

### 形态（候选，未拍板）

- **B5**〔候选，依赖 B1/B4〕数据存储服务定义的唯一位置 = 宿主自有 compose 文件；模板不覆盖、不渲染。
- **B6**〔候选〕框架只提供定义模板 + 七列校验规则（image pin / healthcheck / volume / 资源上限 / env 白名单 / backup label / migrate 策略），缺一列即失败。
- **B7**〔候选，依赖 B4〕模块只声明依赖 key；`layer: datastore` 退化为 lint 标签；装配不产生服务。
- **B8**〔候选，依赖 B5/B7〕compose 归两层：framework（backend / frontend / caddy）+ 宿主自有（数据存储 + 业务私有）。
- **B10**〔裁决，2026-12-19〕删数据不设护栏，但必须能被单独表达；命令面因此保留一个明确的删除动作。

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

## 6. 未决问题（出方案的输入）

1. 参数表按服务划界的形态：应用键与部署管道键如何分离、各自由谁写入、compose 调用点如何取证。
2. 数据存储服务定义的落点：宿主静态清单（B5）还是框架渲染（现状）；若取 B5，跨宿主一致性如何用校验兜住（B2）。
3. 七列校验规则是否保留、放在哪一层（CLI 或模板）、失败时的行为。
4. 迁移顺序与代价：实例上容器重建一次的范围、是否需要维护窗口、`compose.modules.yml` 是否退场。

## 7. 不做

- 不引入 k8s / Argo CD / Flux（ADR-092 迁移触发条款未成立）。
- 不引入"发布清单"这类第二份状态（ADR-080 结论沿用）。
- 不为"防误删"增加任何确认机制（§5）。
- 不在判据与形态确认前修改任何运行态或业务代码。

## 8. 变更记录

- 2026-12-19：建档；固化 P1–P3、B1–B11、prod 取证；撤销 `resources remove` 与防误删护栏两项草案。