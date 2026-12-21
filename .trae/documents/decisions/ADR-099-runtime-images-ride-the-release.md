# ADR-099: 运行期镜像也是发布内容

状态：已采纳（2026-12-21 用户拍板「按 B 全量推进」）
日期：2026-12-21
关联：ADR-049（PT 宿主实施与权限边界）、ADR-092（PT 引擎与 capabilities）、ADR-096（单表声明）、ADR-097（deploy-stack 包边界）、ADR-098（发布契约是身份）
Extends：ADR-096 D1（顶层键 2 → 3）、D3（激活组规则覆盖新段）、D7（镜像引用归 `image` 列，本 ADR 给"没有行的镜像"补落点）
Supersedes（采纳后生效）：ADR-098 D1（bundle 成员 4 → 5）、D2（预览多一轴）、D5（apply 的镜像动作从 `compose pull` 扩为行镜像 + 运行期镜像）

术语：**运行期镜像**（runtime image）指"不在 `services:` 里成行、由某段代码在运行时 `docker create` 的容器所用的镜像"。nightwatch 的实例是 penetration-testing 的三个引擎（nuclei、sslyze、sqlmap）。

## 背景

PT 引擎容器是**每次扫描一次性创建**的（ADR-049 D3、ADR-050、ADR-092 D2）：runner 按扫描快照建容器、跑完即删。因此这三个引擎在 `deploy/stack.yml` 里没有行，而 `compose.yml` 的 `image:` 只能表达"这个 compose 服务跑哪个镜像"，表达不了"某段代码在运行时会创建哪个镜像"。

现行做法把镜像引用塞进 env 键（`PENETRATION_TESTING_{SQUID,HTTPX,NUCLEI,ZAP,SSLYZE,SQLMAP}_IMAGE`），取值放在环境 secret 里。这直接违反 ADR-096 D7（"镜像引用（含上游镜像与 PT 引擎镜像）进行的 `image` 列"），并带来四条可取证缺陷：

| 缺陷 | 取证 |
| --- | --- |
| 引擎镜像不是发布内容 | 换引擎版本 = 改 secret 的一个取值：`releaseId` 不变、预览无感知、无审批、无回滚目标。ADR-098 D1 的"批准即身份"在这批镜像上不成立 |
| 实例不预拉 | `--apply` 的 pull 只覆盖 compose 行（`deploy.sh` 的 `$COMPOSE pull`，`lib.sh` 的 `desired_images` 只读 compose）；runner 自身禁止 pull（ADR-092 D2）→ 没预拉的引擎在扫描时才失败 |
| 版本无真源 | `nightwatch-backend` backlog 的三条（nuclei / sslyze / sqlmap）都写着"工作流尚未 build/push、ECR 仓、推送权限、实例预拉取、secret digest 未接"；digest 只存在于 secret，仓库里没有任何声明说这次发布跑哪个引擎 |
| 与 backend 不对称 | backend 有行 → `image: { build: backend }` → 发布事实 pins digest → 进 bundle。PT 引擎缺的不是"镜像语义"，是"没有行的镜像没有落点" |

结论：给"运行时创建的容器"一个镜像落点，并且落在**同一条发布链路**里——声明 → 发布包 → bundle → 批准 → apply 的 pull。

## 决策

### D1 声明新增顶层段 `runtimeImages:`

```yaml
runtimeImages:
  nuclei:
    owner: host
    image: { build: nuclei }
    activationGroup: penetration-testing
```

- 键是小写名（`^[a-z][a-z0-9-]*$`），与行名同一套命名；映射键天然禁止重复。
- 列白名单只有三列，`additionalProperties: false`：
  - `owner`：`framework | host`，语义与 ADR-096 D2 完全一致（谁能改）。
  - `image`：与行的 `image` **同构**——`{ build: <name> }` / `{ pull: <ref> }`，或三环境映射（三个环境必须全给值，ADR-096 D2）。
  - `activationGroup`：组未激活的环境不装、不拉、不进 bundle。
- 没有 `env` / `volumes` / `healthcheck` / `restart` 一类形状列：这些容器不是常驻服务，形状由创建它们的代码（runner）决定，声明只回答"跑哪个镜像"和"谁能改"。

### D2 bundle 第五个成员 `runtime-images.json`

`{"<name>": "<repo>@sha256:<64 hex>", …}`：键按字节序排序、两空格缩进、结尾换行，与 `env.keys.json` 同一形式。它进 `releaseId` 的哈希（ADR-098 D1 的规范化形式与排序规则不变）。

成员名用 `runtime-images.json` 而不是 `images.json`：安装根上 `compose.yml` 表达的是行镜像、`runtime-images.json` 表达的是非行镜像，"哪一类镜像"必须自明。

### D3 `release.json` 投影与预览轴

- `release.json` 增 `runtimeImages: [{name, image}]`（按 `name` 排序），与 `images`（按 `service`，由 `compose.yml` 投影）并列。
- 预览增一轴 `runtimeImages: [{name, from, to}]`，按 `name` 排序：`from` 为 `null` = 本发布首次安装该引擎，`to` 为 `null` = 本发布不再运行它。行镜像的"删除"由 compose diff 表达，运行期镜像没有 diff 可依，所以两端的 null 都在这一轴上说清。
- 渲染期失败规则与行一致：本环境激活的条目在发布包里没有 pin，是发布包不覆盖声明，报 `runtimeImages.<name>.image` 而不是回退到 tag。

### D4 `--apply` 的镜像动作扩到运行期镜像

`deploy.sh --apply` 在 `$COMPOSE pull` 之后、`refresh_host_scripts` 之前，按安装根的 `runtime-images.json` 逐个 `docker pull <ref>`；任何一个失败即失败（容器一个没动，栈仍在旧版本）。重建实例与灾难恢复走同一条路径（成员随 bundle 落地，同一段代码执行），没有第二个预拉入口。

判据不是"尽量拉全"而是"缺一份就不上"：runner 从不 pull（ADR-092 D2），机器上少一层就是扫描时失败。

### D5 runner 从文件读，不再从 env 读

- runner 行挂 `./runtime-images.json:/etc/nightwatch/runtime-images.json:ro`；`readConfig` 读这个常量路径。
- 文件缺失、不是合法 JSON、某值不是 `<repo>@sha256:<64 hex>` → **启动失败**（fail-closed，无 env fallback）。两套真源正是本 ADR 要消灭的问题。
- 声明里没有某个名字 → 该引擎不配置：`/healthz` 的 capabilities 照实收窄（ADR-092 D1 的"由代码与实际配置推导"不变，只是配置来源从 env 变文件）。`squid` 仍必填（每次扫描都要一次 egress 代理）。
- 六个 env 键退场：stack.yml 的 runner 行、`.env.example`、prod/staging secret 三处都不再有它们。

### D6 CI 侧：三个引擎镜像进发布流水线

- 两条 release 流水线（`deploy.yml` / `deploy-staging.yml`）以 `deploy/penetration-runner/{nuclei,sslyze,sqlmap}` 为 context 构建 arm64 镜像，tag 集与 backend 相同（`$DEPLOY_SHA` + 环境指针 `prod` / `staging`），cache scope 各自独立。
- `deploy/tools/release-facts.mjs` 解码 `runtimeImages:` 段：`build:` 名要求 `--runtime-built <name>=<ref>`（digest 引用），`pull:` 引用走与行相同的上游解析（现有 `resolvePulled`），产出 `runtimeImages: {built, pulled}`。
- 三个 ECR 仓（`<app>-nuclei` / `<app>-sslyze` / `<app>-sqlmap`）进 `deploy/aws/shared.yml`，并加入两份 deploy role 的 `ecr-push` Resource 列表。实例角色已有的只读策略覆盖拉取，不改。

### D7 激活组规则照旧，但只作用于 bundle

构建与解析**不看**激活组：发布包必须给声明里每个 `build:` 条目一个 digest，否则这次发布的声明与产物不一致。bundle 只收本环境激活的条目——PT 关闭的环境既不背引擎镜像层，也不在 `runtime-images.json` 里出现（于是 `releaseId` 也不覆盖它们，这正是"批准的内容就是执行的内容"）。

### D8 判据

1. 同一 `releaseId` ⇒ 同一批引擎镜像（digest 进 bundle 哈希）。
2. 引擎升级是一次发布：进预览、要批准、可回滚（重新应用旧 `releaseId`，pull 旧 digest）。
3. 全链路只有一个真源：`git grep PENETRATION_TESTING_.*_IMAGE` 在声明、`.env.example`、脚本与流水线里为 0（历史 ADR 与文档叙述除外）。
4. `--apply` 结束后、`up -d` 之前，`runtime-images.json` 的每个 ref 都能被 `docker image inspect` 命中。
5. 声明里的 `runtimeImages` 键集与 bundle 里的键集之差 == 未激活组的条目（可由 `--env` 重算）。

## 被否方案

| 方案 | 否决理由 |
| --- | --- |
| 给六个 env 键加镜像语义（digest 继续放 secret） | secret 是环境事实、不是发布内容（ADR-098 D7）：改 digest 不动 `releaseId`，批准与执行脱钩；且 ADR-096 D7 明文把镜像引用排除在 env 之外。这正是用户否决的第一版方案 |
| 把三个引擎做成 stack 行（`restart: "no"` + `docker compose run`） | 引擎容器数量随扫描并发、由 runner 按快照网络现场创建（ADR-049 D3 / ADR-050）；成行会把"每扫描一次性容器"变成可枚举的服务，`up -d` 还会尝试启动它们 |
| 让 runner 自己 pull | 权限边界：runner 只能经 `tecnativa/docker-socket-proxy` 做 container/network 生命周期（ADR-049 D3），proxy 不给 pull；且 pull 属 apply（ADR-098 D5/D8），分散出去会让"批准前机器上没有该发布的镜像层"失效 |
| 只接三个 **built** 引擎，squid/httpx/zap 留在 secret | 半边真源：同一个 runner 的六个引用来自两处，其中三个不可审；预拉逻辑要为两套输入各写一遍 |
| 实例在 apply 时解析声明里的 tag | 实例只有 bash + jq，没有上游 registry 访问与 digest 解析能力；ADR-096 D5/D11 已否"实例侧渲染/解析" |
| 保留 env 六键作为过渡 fallback | 两套真源是本 ADR 要消灭的问题；过渡期宁可让 runner 启动失败暴露漏挂载，也不要静默回退到一处没人审的 digest |

## Cross-host check

| 维度 | 框架层（devbie + newbie-starter） | 宿主层（nightwatch-backend） |
| --- | --- | --- |
| 声明段与校验 | `stack.schema.json` 的 `runtimeImages` 形状（三列白名单）、`ValidatedDeclaration.runtimeImages`、渲染期"激活但无 pin"的 issue | 只写条目：`owner`、`image`、`activationGroup` |
| bundle 与身份 | `runtime-images.json` 的渲染、排序与进 `releaseId`；`release.json` 投影 | 无：宿主不渲染、不组装 |
| 预览 | 运行期镜像轴（新增 / 变更 / 移除） | 在飞书卡片里呈现，供人批准 |
| apply | `RELEASE_MEMBERS` 增一员；`$COMPOSE pull` 之后按文件逐个 pull，失败即失败 | ECR 登录复用（自有引擎）；上游引擎匿名可拉；`compose.dev.yml` 挂 dev 文件 |
| 构建与推送 | 无（框架不构建宿主镜像） | 三条 build/push 步骤、三个 ECR 仓、两份 deploy role 的推送 Resource |
| 运行时读取 | 无 | runner 读 `/etc/nightwatch/runtime-images.json`；行挂载；capabilities 随条目收窄 |
| 退役键 | 无（框架从未认识这六个键） | 声明行、`.env.example`、secret 三处删除 |

## 与既有 ADR 的关系

- **ADR-096**：D1 的"两个顶层键"扩为三个（本 ADR 新增段）；D3 的激活组规则适用于新段；D7 得到补齐——镜像引用确实都在 `image` 列，只是"没有行的镜像"现在也有了一列可放；D2 的 `owner` 语义照搬。D4/D5/D6/D8/D10 不变。
- **ADR-098**：D1 的"bundle 四个固定成员"改为五个；D2 的预览多一轴；D5 的"apply 内 pull"扩为"行镜像 + 运行期镜像都要 pull"。身份模型（D1）、实例两个动词（D3）、身份类拒绝（D4）、`deployed.json`（D6）、secret 不在 bundle 内（D7）、迁移清单（D8）、一次性行（D9）、判据（D10）全部不变。
- **ADR-092**：D2 的"部署预拉取"由本 ADR 落地，镜像键从 secret 退场；D1 的"capabilities 由代码与实际配置推导"不变（配置来源从 env 变文件）。
- **ADR-049**：D3 的权限边界不变，因此不选"runner 自己 pull"。

## 影响

- **devbie**：`@devbie/deploy-stack` 增声明段、第五个成员、`release.json` 投影与预览轴（minor：1.2.0 → 1.3.0）；`@devbie/newbie-cli` 的 `deploy-stack release` 透传 `runtimeImages` 发布事实并把依赖收窄到新版。
- **newbie-starter**：`deploy/stack.schema.json` 增段；`lib.sh` 的 `RELEASE_MEMBERS` 增 `runtime-images.json`（路径字节序），新增运行期镜像的预拉助手；`deploy.sh --apply` 调用；`deploy/test` 覆盖"缺成员 / 缺层即失败"。
- **nightwatch-backend**：`deploy/stack.yml` 增六条运行期镜像、runner 行去掉六个 env 键并挂文件；runner `readConfig` 改读文件（含单测）；`deploy/compose.dev.yml` 挂 dev 文件；`.env.example` 删六键；`release-facts.mjs` 解码新段；两条 release 流水线加三条构建步骤、成员表增员；`shared.yml` 三仓与推送权限；`production-runbook` 记"引擎镜像随发布"；secret 删六键是运维步骤。

## 不做

- 不按环境声明不同的引擎 digest：`image` 支持三环境映射（与行同构），nightwatch 目前不需要；需要时是声明改动，不是契约改动。
- 不做运行期镜像的层复用 / 预热：apply 一次 pull 足够，ADR-098 D5 已把预拉定性为优化、不进契约。
- 不保留 env 六键的兼容读取。
- 不给 runner 加 pull 权限。
- 不在实例侧解析 tag 或访问上游 registry。

## 待办（采纳后按序执行）

1. devbie：`deploy-stack` 的声明类型、渲染、成员、投影、预览与测试；发版。`newbie-cli` 透传 `runtimeImages`。
2. newbie-starter：schema、`lib.sh`、`deploy.sh`、测试；`newbie template update --check` 绿后提交。
3. nightwatch-backend：stack.yml、runner、compose.dev、`.env.example`、release-facts、两条流水线、`shared.yml`。
4. 运维：更新 `shared.yml` 栈（三个 ECR 仓 + 两份 role）；prod/staging secret 删六个键；PT 组开启前跑一次引擎镜像的端到端（`/healthz` 出现 L2/L3）。

## 更新记录

- 2026-12-21 — 用户拍板「按 B 全量推进」：引擎镜像与 backend 镜像同等待遇，状态直接写已采纳。本 ADR 改的是 ADR-098 的成员表与 apply 的镜像动作，身份模型不动。