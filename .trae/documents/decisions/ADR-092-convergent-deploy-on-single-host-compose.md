# ADR-092: 收敛式部署——单机 compose 上的最小实现与迁移触发条款

状态：提议中
日期：2026-12-17

## 背景

生产形态是单台 EC2 + Caddy + 三层 compose（ADR-008、ADR-012），发布通道是"镜像 push → SSM `send-command` → 主机 `start.sh`/`deploy.sh`"（ADR-082）。这套形态本身是声明式的：三层 compose 描述期望状态，`docker compose up -d` 幂等收敛。

但 2026-12-17 一次结构性变更（ADR-091 的网络切换）连续暴露三处缺口，全部属于同一类——**存在绕过声明式的第二通道**：

1. **按服务的局部发布**。流水线执行 `deploy.sh backend web-scanner`，只重建这两个容器，其余容器留在旧网络 → caddy 与 backend 分处两个网络。外部表现是 `/healthz` 仍 200、`/api/*` 全部 502，极具迷惑性。
2. **实例私有的手写状态**。`/opt/<app>/compose.application.yml` 的私有区块仍写着 `networks: - nwb`，而框架层已不再定义该网络；发布只刷新 `@@newbie-framework` 标记内的部分（ADR-032），于是 `service "web-scanner" refers to undefined network nwb: invalid compose project`。
3. **跨仓触碰无感知**。整栈重建会重启 `frontend` 容器，但它由另一仓的流水线发布；这次重启既无通知也无记录，前端仓无从知晓自己的容器被换过。

## 决策

把"收敛式部署"做成单机 compose 上的最小实现。三条，缺一条都不成立：

**D1 整栈收敛是唯一发布动词**

- `deploy.sh` 无参 = 整栈 `docker compose -f framework -f modules -f application up -d`（由 compose 自身 diff，只重建发生变化的服务）；
- 局部发布必须显式 `deploy.sh --only <service>`，runbook 标注"仅限单服务热修"；
- 部署流水线的默认调用改为无参整栈。

**D2 发布前 plan，发布后 report**

- `up -d` 之前跑 `docker compose --dry-run up -d`，把"将重建的服务"写进日志与飞书通知；
- 发布后对比 `docker compose ps --format json` 前后快照，输出"实际重建清单"。跨仓可观察，直接消除第 3 类缺口。

**D3 镜像一律以 digest 固定**

- `deploy.config.json` 的 `backendImageTag` / `frontendImageTag` 存 `<sha>@sha256:...`；
- 可变标签（`staging` / `prod`）不得进入部署路径，只允许人工排查时使用；
- 审批：`render-env.sh` 在遇到非 digest 值时告警。

## 不做

- **不引入 Kubernetes / Argo CD / Flux**。单实例下控制面自身成为新的故障域；k8s 的抽象（Service、Ingress、ConfigMap）在这里已由 compose 服务、Caddy、env 文件覆盖；收敛语义已经具备，缺的只是 D1–D3。迁移条件见下。
- **不引入 umbrella chart / release manifest**。它与 ADR-080 的 per-service tag 冲突：一个整体版本会重新把前后端的发布绑死。

## 后果

正面：

- 结构性变更不可能再"只重建一半"；
- 每次发布的影响面在通知里可见，跨仓重启不再无声；
- 镜像可追溯到 digest，回滚目标唯一。

负面：

- 整栈收敛在**网络、卷、服务拓扑**变化时会重建全部容器（compose 无法原地改网络归属），必须占用维护窗口；
- `--only` 保留了绕过能力，只能靠 runbook 与评审约束，不是技术强制。

## 迁移触发条款

以下任一成立即重新评估，另起 ADR 并标 `supersedes ADR-092`：

1. 需要零停机滚动发布或蓝绿；
2. 出现第二个实例或多可用区部署；
3. 多产品共享同一主机且要求强隔离；
4. 出现**第二次**"手工修改实例状态导致的事故"（第一次已发生，见背景）。

第 4 条的含义：一次是意外，两次说明缺的不是纪律而是控制器。

## 落地步骤

1. `deploy/scripts/deploy.sh`：无参整栈；新增 `--only`；保留现有迁移/seed 的自动挂接；
2. `.github/workflows/deploy.yml` 与 `deploy-staging.yml`：SSM 命令去掉服务列表，新增 plan（dry-run）与 report（重建清单）两步；
3. `deploy/deploy.config.json` 与 `deploy/scripts/render-env.sh`：tag 改 digest，非 digest 告警；
4. `environment-runbook.md` 的「结构性变更」一节改为指向本 ADR，不再重复操作细节。

## 取证（2026-12-17 实际发生）

- staging 首次部署失败：`service "web-scanner" refers to undefined network nwb: invalid compose project`（背景第 2 条）；
- 修复后 backend healthy、`/healthz` 200，但 `/api/health/live` 连续 502（背景第 1 条）；
- 整栈 `up -d` 后两环境恢复：staging `/api/health/live` 200、prod 同；
- prod 重建期间 `frontend` 容器被一并替换，前端仓无任何记录（背景第 3 条）。