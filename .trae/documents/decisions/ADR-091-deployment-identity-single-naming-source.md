# ADR-091: 部署身份——单一命名真源与仓角色模型

状态：已采纳
日期：2026-12-17

## 背景

两个宿主同时进入"按新项目处理"的阶段：nightwatch 已上线（prod 正在跑三层编排），crewbie 已具备控制面与网页、但尚无云上落点。两者共用同一套框架层编排（`deploy/compose.framework.yml` 在 `nightwatch-backend` 与 `crewbie-control` 中逐字节相同，由 `newbie template update` 以 `framework-whole-file` 同步）。

需要先定的是"部署名"这一层。当前磁盘上的事实：

- 生产三层 compose 不设 `container_name`，容器名为 `<项目>-<服务>-1`；开发覆盖层却在 9 处手写 `container_name`（`nightwatch-mongodb`、`crewbie-control`、`crewbie-web` 等），同一服务两套名。
- 生产网络名 `nwb` 是自创缩写。
- 镜像与 ECR 仓库名已经统一为 `${APP_NAME}-<服务名>`（`shared.yml` 的 `!Sub "${AppName}-backend"`），但这条规则从未被写成条款，因此开发侧持续漂移。
- 有人把"backend 兼发行编排、frontend 只发镜像"读成不对称；实际是"编排产物由一个仓持有、镜像由各自仓产出"这一事实，只是从未被写成条款。

## 候选方案

### A. 仓名即部署名

镜像名、ECR 仓库名、容器名一律取仓库名（`crewbie-control`、`crewbie-web`）。

否决理由：一仓多产物时直接失效——`nightwatch-backend` 产出 backend、web-scanner、penetration-runner 三个镜像，后两者没有同名仓。仓名一旦进入 IAM、SSM、告警、回滚记录，改仓名即成为跨仓契约变更。

### B. 部署名由 `<APP_NAME>` 与 compose 服务名推导（本方案）

镜像与 ECR 仓库取 `${APP_NAME}-<服务名>`；容器、网络、卷交给 compose 派生（`<项目>-<服务名>[-<序号>]`），不手写名字。

### C. 什么都不做，只逐项修补现场

否决理由：修补没有条款可依，下一次新增服务或新增产品会重新漂移；且"容器名 = 镜像名"这条错误直觉会继续被复制。

## 决策

1. **部署名的唯一真源是两元组**：`APP_NAME`（部署身份）+ compose 服务名（框架层 `compose.framework.yml` 定义）。任何部署名由这两者推导，不得手写。
2. **镜像名与 ECR 仓库名** = `${APP_NAME}-<服务名>`。现有 `${AppName}-backend`、`${AppName}-frontend`、`${AppName}-web-scanner`、`${AppName}-penetration-runner` 已符合，不改。
3. **容器名、网络名、卷名一律由 compose 派生**。禁止写 `container_name`。禁止在名字里加环境词（`dev`、`prod`、`node`）。
4. **`container_name` 必须删除**，因为它同时违反两点：与 `--scale` 冲突（一旦设置，横向扩展直接报错，形成"非法状态可表达"）；与 compose 派生名重复表达同一事实（项目名已提供产品前缀）。
5. **显式 `name:` 仅允许在"需要被 compose 项目之外引用"时使用**，且必须：用完整单词、写明理由。当前合法清单只有三项——`nightwatch-shell` / `crewbie-shell` / `ledger-shell`（工具链容器在项目外）、`nightwatch-backend-node_modules` 一类依赖卷（shell 按名挂载）、`penetration-egress`（runner 通过 Docker API 按名 attach）。派生名与实际名拼法不同是两种机制的必然结果，不视为不一致。
6. **编排产物的所有者唯一，但不给仓贴类别词**。每个产品的编排（`deploy/` 目录、迁移入口、Caddy 模板、发布单元）恰好由一个仓持有；判定方式是"谁持有 `deploy/`"，而不是给仓命名一个角色。现有事实：nightwatch 为 `nightwatch-backend`，crewbie 为 `crewbie-control`；其余仓只产出自己的镜像，不含编排。`backend` 与 `control` 都是各自仓的名字，**不是**跨产品的类别——不得据此发明"control 仓""应用仓"这类跨产品词汇。
7. **产品概念不进入部署契约**。crewbie 的"控制面"在部署上是 `backend`；产品概念词只出现在代码、目录、文档与领域模型里。推论：某个产品的板块名（如"控制面"、`control`）不得被提升为跨产品类别词，也不得写进任何部署名或本 ADR 的通用条款。
8. **单实例是产品事实，不是命名约束**。任何产品需要限制副本数时，写在 runbook 并以 IAM/网络边界实现，不得靠 `container_name` 实现。
9. **`APP_NAME` 登记为"部署身份变量"**，是环境变量稳定原则的显式例外：框架层 compose 以 `framework-whole-file` 逐字节同源，产品名必须参数化；它不承载业务配置，只承载身份。
10. **迁移清单**（按此顺序执行）：
    1. 删除 `nightwatch-backend/deploy/compose.override.dev.yml` 与 `crewbie-control/deploy/compose.override.dev.yml` 中全部 9 处 `container_name`；
    2. `nwb` 网络改完整词（或改用项目默认网络），`penetration-egress` 不动；
    3. crewbie 的 `frontend` 服务定义从 `devbie/compose/crewbie.yml` 归位到 `crewbie-control/deploy/compose.override.dev.yml`（与 nightwatch 同位置）；
    4. 确认 `nightwatch-report-network` 的用途后，或改名或删除；
    5. runbook 中所有 `docker exec <容器名>` 改为 `docker compose exec <服务名>`。

## 跨宿主 / 演进检验

- 新产品的 ECR 仓库名 `${APP_NAME}-<服务名>` 在扁平命名空间唯一，多产品共存不冲突。
- 容器名由 compose 项目名派生，两个产品各自的 `backend` 服务不互相撞名。
- 规则不含任何宿主概念：crewbie、nightwatch 及未来被生成的产品用同一条推导；产品概念（如"控制面"）不会泄漏进部署契约。
- 仓的拆分与合并不影响部署名——这正是"两个项目都按新项目处理"得以成立的前提。

## 影响

变得更确定：

- 新增服务、新增产品不再需要命名决策；ECR、IAM、SSM、CloudWatch、告警、回滚记录全部可由同一条推导得出。
- 开发与生产的容器名一致（都是 `<项目>-<服务>-1`），运维命令统一回 compose 原生命令。
- 五处历史偏差里有三处（`mongo`/`mongodb`、`crewbie-control`、`crewbie-web`）随"删除 `container_name`"一次性消失，修正点收敛到一条规则。

变得更麻烦：

- `docker ps` 中的容器名带 `-1` 序号，习惯按容器名排查的脚本需要改写。
- 显式命名卷与派生卷的拼法不同（`nightwatch-backend-node_modules` vs `nightwatch_postgres-data`）必须在使用文档中说明，否则会被再次误判为不一致。

## 不在本 ADR 范围（待事件驱动）

**release 描述符工件**：把编排载荷与应用镜像拆开，产出一个含 `deploy/` 与全部镜像 digest 的 OCI 工件，主机只认一个 digest。它是唯一能让"只回滚编排、不动应用"成立且不引入二维版本空间的形态；但当前没有该事件需求，且它需要额外设计（基底必须是带 CMD 的镜像——`FROM scratch` 的工件无法 `docker create`，实测报 `no command specified`）。触发条件：出现一次"只改编排需回滚"的真实事件。落地时仍不新建 git 仓，由各产品 control 仓构建。