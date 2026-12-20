# ADR-090: 开发编排层叠在部署三层之上

状态：被 ADR-096 取代（dev 覆盖层文件不再存在，dev 改为同一份声明上的环境维度取值）
Superseded by: ADR-096（2026-12-20，全文被取代）
日期：2026-12-17
Extends: ADR-008（部署三层所有权模型）、ADR-032（application 层的框架区块）

## 背景

ADR-008 定下生产编排的三层所有权：框架层（模板同步）、模块层（`newbie modules apply` 生成）、应用层（宿主私有）。数据存储因此只有两处定义——框架层与应用层之上的生成层——而且都是生产口径。

开发环境此前是另一套手写编排：前端、后端、crewbie 各仓根目录各一份 `docker-compose.yml`，再由 devbie 的 `compose/<product>.yml` 用 `include` 汇总。同一份事实被抄了两遍：镜像、健康检查、启动依赖、端口在两处各写一次。改生产层改不到开发；模块新增数据存储只进生成层，开发环境静默缺服务。

devbie 侧已经承担"产品级入口"的角色（一个产品一个 compose 项目），但没有回答"入口里装什么"。

## 候选方案

A. 生成开发编排：`modules apply` 同时投影生产与开发两份数据存储片段，devbie 校验两份不漂移。

B. 开发即生产：直接用三层启动开发环境。

C. 部署三层 + 开发覆盖层：三层保持唯一的结构描述，开发只写差异，devbie 的产品入口按顺序 `include` 四份文件。

## 决策

选 C。

A 的失败点是依赖方向：开发侧的模块清单在宿主仓里，devbie 为此读其他仓库的事实会重新引入"入口依赖宿主细节"，而且生成出来的骨架仍需一份开发专用覆盖，等于多养一条生成链。B 的失败点是它根本不是开发环境：没有热重载、只有 Caddy 发布端口、要生产凭据与生产镜像，补上这些差异之后正好又回到 C。

C 的取舍是**结构只写一次，差异只写一处**：

- `<repo>/deploy/compose.override.dev.yml` 只做四件事——容器名、宿主端口、源码挂载（`devbie-node:24` + `<仓库>-node_modules` 卷）、仓库未入库的 env 文件。镜像、健康检查、启动顺序、模块连线、数据卷键全部继承。
- 生产脚本仍只显式传三层 `-f`（`start.sh` / `deploy.sh` / `backup.sh`），覆盖层永远不进部署链；文件名避开 `compose.override.yml`，因为 Docker 会自动加载那个名字。
- 迁移与 seed 的 one-shot 在开发里换成 `devbie-node:24` + 仓库挂载，执行顺序与生产一致，因此空库首次 `up` 就能建库、迁移、seed。
- 产品入口 `devbie/compose/<product>.yml` 不再定义服务，只用 `include` 排定 `framework → modules → application → override.dev`，并把该仓未入库的 `.env` 作为三层的插值来源。唯一例外是 crewbie-web：它不在任何生产层里，其 dev server 由入口声明。
- 仓库根目录不再有 `docker-compose.yml`。

宿主特有的偏离必须写在覆盖层里并注明理由。当前唯一的偏离是 crewbie 的 `prisma db push`：该仓还没有 commit 迁移基线，`migrate deploy` 找不到迁移且拒绝对非空 schema 动手（P3005），因此开发沿用 ADR-036 仅限本地的 `db push`，基线落地后立即切回。

## 跨宿主 / 演进检验

- 换一个宿主（新 newbie/fewbie 项目）时，覆盖层只描述"本机与实例的差异"，不引用任何一家的业务名词，因此同一份形态可复制。
- 生产侧零改动：三层文件一个字节都没变，部署脚本的 `-f` 链不变，staging 与 prod 仍靠 env / SSM 区分值。
- 跨仓路径只出现在开发覆盖层与 devbie 入口：nightwatch 的 UI dev server 在框架层已有服务位，覆盖层只换镜像与挂载，源目录指向同级仓库；这是工作区布局的约定，不进生产。
- 模块层新增数据存储时，开发环境自动获得该服务（无需改任何开发文件），这正是选中 C 的收益。

## 影响

- 开发与生产不再能分别漂移：数据存储改动只发生在框架层或生成层。
- 代价是覆盖层需要知道"哪些服务不该在本机起"（如 Caddy，用 `profiles: [disabled]`），以及在某些键上用 `!override` / `!reset` 替换列表型字段；这两条属于 compose 合并语义，写文件时必须显式。
- 数据卷沿用既有项目前缀名（`nightwatch_postgres-data`、`crewbie-pgdata`），切换到该形态不丢本地数据。
- 开发机需要先在宿主的 `devbie-node:24` 上装过一次依赖（`<仓库>-node_modules` 卷），否则迁移 sidecar 与 dev server 都起不来。
- devbie 的 `environment-runbook.md` 记录容器清单、端口块与四层排布，是这套形态的操作面。