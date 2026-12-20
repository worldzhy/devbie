# ADR-098: 发布契约是身份，不是预测

状态：提议中（待用户拍板后改为「已采纳」，届时一并翻转 ADR-092/094/095/096 的状态行）
日期：2026-12-21
关联：ADR-092（整栈收敛唯一动词）、ADR-094（方案契约）、ADR-095（两段式审批）、ADR-096（单表声明与 CI 渲染）、ADR-097（deploy-stack 包边界）
Supersedes（采纳后生效）：ADR-094 全文；ADR-096 D11；ADR-092 D2 的 plan 输出；ADR-095 的批准对象（planId → releaseId）

## 背景

ADR-094 走的是 Terraform 那一支：把差异算成一份**可执行的方案**，人批准方案，`apply` 照做。它成立的前提是"算差异的人能复现 provider 的状态"。在这个部署里前提不成立——渲染在 CI，实例只有 bash 与 jq，两边都不足以复现 compose 的判断。为补这个洞，现行实现让实例把 compose 的 `config --hash` 回传给 CI（`ObservedState.expectedConfigHashes`），由此产生三类可取证缺陷：

| 缺陷 | 取证 |
| --- | --- |
| 过程产物进了决定方案的事实表 | `expectedConfigHashes` 量的是**已暂存的渲染产物**，不是实例的事实；插值要 secret 的值、卷路径按 `--project-directory` 解析，因此只能在实例的安装根上量 |
| 未批准的产物先上机器 | 为让 `--observe` 测得出来，产物必须在批准前落地；这段时间机器上的 `compose.yml` 已换成新模型，`backup.sh` 与任何手工 compose 命令都会跑在未批准的模型上 |
| 预测型契约必须为"动作"发明词汇 | `action: create | recreate | run | remove` 混了两根轴：`recreate` 声称 compose 的结果（改成按身份判断后无法成立）；`run` 既想说"一次性行"又想表达"建容器"；`isOneShot` 在哈希比较前短路，于是改过 `command` 的 migrator 只报 `run`，替换被吞掉；停着的长驻行 `up -d` 会启动它，`action()` 却返回 undefined，plan 里一句没有 |

结论：只要契约的宾语是**预测**，就必须为预测维护一套与声明表不同源的词汇，并且必然要读取只能由执行方测得的过程测量。这两件事互为因果。

## 决策

### D1 批准的是身份，不是预测

一次发布的内容是 **release bundle**：

| 成员 | 内容 |
| --- | --- |
| `compose.yml` | 渲染产物 |
| `Caddyfile` | 渲染产物 |
| `env.keys.json` | 各服务的 env 键名清单 |
| `release.json` | 每行的镜像 digest、迁移清单、`environment`、`approvalRequired` |

`releaseId = sha256(按路径排序后的 bundle 文件集)`。人批准的宾语只有 `releaseId`：一个不可变、可重新校验的标识，而不是一份"将会发生什么"的文档。

判据：**批准之后到 apply 之前，发布内容一个字节都不会变**——因为它由哈希定义。

### D2 预览不是契约

CI 用上一版 bundle 与新 bundle 生成预览：`compose.yml` 的 unified diff、迁移清单、env 键集变化。上一版 bundle 从 S3 归档取（同时承担回滚留存）。

预览可以粗、可以不完整，因为没有东西按它执行；它只回答"要不要批"。`images` / `migrations` / `env` 的**取值口径**沿用 ADR-094（镜像 `from → to`、迁移名列表、键 → 服务），但它们现在是预览内容，不是执行依据。

### D3 实例只有两个动词

| 动词 | 动作 | 写什么 |
| --- | --- | --- |
| `--observe` | 只读：每行运行中的镜像 digest、容器身份、数据库已应用迁移集合、`secretDigest` | 不写任何文件 |
| `--apply <releaseId>` | 校验 bundle 摘要 == `releaseId`、环境相符、批准在（若 `approvalRequired`）→ `compose pull` → `up -d --remove-orphans` | `deployed.json`、`events.jsonl` |

`apply` 的产物只有 report（真实发生了什么）；不再产出 plan。plan 由 CI 作为预览生成，实例上没有它。

### D4 拒绝只剩身份类

`--apply` 只拒绝三类，全部关于身份：bundle 摘要不是被批准的那份、`environment` 不符、该有批准而没有。以下三类删除：

| 删除的拒绝 | 理由 |
| --- | --- |
| 方案过期 | 批准对象是不变的内容，不存在"预测过期"；时间窗若仍是策略需求，按策略实现，不进契约 |
| 重放已执行 | 收敛幂等；重放同一 `releaseId` 还是 secret 轮换的手段（D7） |
| 当前状态与方案生成时不符 | `up -d` 就是修正漂移的动作；漂移是 report 的事实（"这行此前被手工换过"），不是拒绝理由 |

### D5 镜像在 apply 里才落到机器上

`docker compose pull` 是 `--apply` 的第一个动作，批准之前机器上既没有产物文件也没有镜像层。拉取失败是干净的失败：容器一个没动，栈仍在旧版本。

两条现实约束随本决策一起成立：

- apply 的时长包含下载；若要缩短审批后的窗口，可在批准后加一步"预拉"（同一条 `compose pull`），apply 仍自己 pull，因此幂等——这是优化，不进契约。
- **ECR 生命周期必须覆盖回滚窗口**：bundle 里只有文本与 digest，不含镜像层；回滚到旧 `releaseId` 需要重新 pull 旧 digest。

### D6 `deployed.json` 记事实，不记测量

每行：`container`（容器 id）、`image`（digest）、`deployedAt`、`releaseId`；顶层：`environment`、`releaseId`、`deployedAt`、`secretDigest`。

容器 id 是事实，不依赖任何哈希算法；它让"这行换过容器但镜像没变"（secret 变化、形状变化）在状态里可见，`deployedAt` 才不骗人。

### D7 secret 是环境事实，不在 bundle 内

- 只改值不产生新的 `releaseId`，也不出现在预览里（D2 只有键名）。
- 收敛手段：对当前 `releaseId` 再 `--apply` 一次（D4 允许重放）。重新渲染 `.env` → `pull` 命中本地层 → `up -d` 只重建声明了该键的行 → report 记真实结果。
- 可观测性：`--observe` 报 `secretDigest`（secret 规范化 JSON 的 sha256，不含值），与 `deployed.json` 记的比；不等即"改了值但没重新收敛"，出告警。这是告警，不是拒绝。
- 回滚到旧 `releaseId` 时用的仍是当前 secret：secret 不随发布回退。
- 因此幂等性的准确表述是：同一 `(releaseId, secret 内容)` 组合重复 apply 得到同一状态。

### D8 迁移清单由 CI 产出

CI 从 build context（或镜像）读 `prisma/migrations` 与 `V*.sql`，写进 `release.json`；实例只查数据库里已应用的集合（`_prisma_migrations`、`_clickhouse_schema_migrations`）。于是 `--observe` 不再需要 pull 镜像，`--apply` 是机器上唯一会拉镜像的动作。

未应用集合 = 清单 − 已应用，由 CI 在预览里算；checksum 不一致（已应用但被改过）仍按失败处理，判据与现在一致。

### D9 一次性行不需要在契约里另立名词

`restart: "no"` 是行的一部分（ADR-096 D8），渲染进 compose；它们随 `up -d` 执行，退出码进 report。契约里既没有 `run`，也没有 `jobs`：这两个词都是在预测"会跑什么"，而 `up -d` 天然会跑。

### D10 判据

1. `--apply` 的输入只有三种来源：bundle 内、`--observe` 实测、Secrets Manager；不存在第四种。
2. 批准到 apply 之间，实例上不出现任何由该发布引入的文件或镜像层。
3. 同一 `(releaseId, secret 内容)` 重复 apply 得到同一状态。
4. 任意两次历史发布都能用两个 bundle 精确 diff。
5. 契约与实例脚本里不出现 compose 的 `config-hash`。

## 被否方案

| 方案 | 否决理由 |
| --- | --- |
| 维持"批准预测"（ADR-094） | 预测必须复现 compose 的判断；实例只能回传过程测量，产物被迫先落地（背景三条缺陷） |
| 只把 `recreate` 改名为 `replace` | 换词不解决"预测必须为动作发明词汇"，`run` 与一次性行、停容器漏报仍在 |
| 用 `jobs` 列表承载一次性行 | 与 `restart: "no"` 一对一，等于给同一件事两个名字；且仍是在预测执行 |
| 给一次性行加 `kind: job` 类型 | ADR-096 D8 已否：分支 schema 给非法状态留位置 |
| 把 `secretDigest` 放进 bundle，让轮换成为一次发布 | 可审性提升，但 CI 必须读 secret 明文；单实例、一人运维下用 AWS 侧审计（版本 + CloudTrail）+ `secretDigest` 告警已足够 |
| 实例上现场算方案（`deploy.sh --plan`） | ADR-096 D11 已否：期望态同时依赖声明版本与渲染器版本，且被批准的字节与执行的字节不是同一份 |

## Cross-host check

| 维度 | 框架层（devbie + newbie-starter） | 宿主层（nightwatch-backend / frontend 等） |
| --- | --- | --- |
| bundle 与身份 | `release.json` 字段、`releaseId` 的算法、bundle 目录布局 | 只提供声明行、环境身份取值与镜像 digest |
| 预览 | 生成 compose diff、迁移清单、env 键集变化；不参与执行 | 在飞书卡片里呈现预览并批准 |
| 实例动词 | `--observe` / `--apply` 契约、`deployed.json` / `events.jsonl` 的格式与唯一写者、`secretDigest` 的算法 | 只提供 `env.config.json` 身份取值与批准凭据 |
| 镜像落地 | apply 内 pull；ECR 登录 | ECR 生命周期规则必须覆盖回滚窗口 |
| 留存与回滚 | 无 | bundle 归档到 S3（按 `releaseId`），回滚 = 批准旧 id |
| 迁移 | 从镜像/build context 产出清单的口径；实例侧查询集合 | Prisma 迁移目录、ClickHouse 前向 SQL |

## 与既有 ADR 的关系

| ADR | 关系（采纳后生效） |
| --- | --- |
| ADR-092 | D1（整栈收敛唯一动词）继续生效；D2 的 plan 输出被 D2 预览取代 |
| ADR-094 | 全文被取代：方案不再是执行依据，`services[]` 动作词汇消失；镜像/迁移/env 的取值口径保留为预览内容 |
| ADR-095 | 两段式派发形态不变，批准对象由 `planId` 改为 `releaseId`；`plans/` 目录不再存在 |
| ADR-096 | D1–D10 继续生效；D11 被取代（差异由 CI 计算 → 内容由 CI 打包并标识，实例不比较）；D5 的"渲染在 CI"扩展为"打包与标识也在 CI" |
| ADR-097 | 继续生效；包导出面随之收缩（`planRelease` → 预览 + bundle） |

## 影响

- **devbie**：`@devbie/deploy-stack` 的 `planRelease` 退化为"生成预览 + 组装 bundle + 计算 `releaseId`"；`ObservedState` 去掉 `expectedConfigHashes` / `configHashes`，`ReleasePlan` 去掉 `services[]` 动作；CLI `deploy-stack plan` 改为 `release`（产出 bundle 目录与 id）。属公开契约变更，需发版。
- **newbie-starter**：`deploy.sh` 收窄为 `--observe` / `--apply <releaseId>`；`lib.sh` 删除 `desired_service_hashes`、`drift_fields` 与哈希相关助手；`observe` 不再 pull 镜像；`deployed.json` 增列 `container` 与 `secretDigest`；`plans/` 目录取消。
- **nightwatch**：三个 workflow 改为 build → render → bundle → 预览 → 批准 → 下发 bundle → apply；`plans/` 与 `.sha` 配对消失；新增 S3 bundle 归档与 ECR 保留策略；user-data 不再调用已删除的 `start.sh`。

## 不做

- 不做按行回滚的 UI；回滚的入口是"批准旧 `releaseId`"。
- 不做跨环境 bundle 比较工具。
- 不以 CI 持有 secret 读权限为代价，换取"secret 轮换可审批"。
- 不保留 `plans/`、`planId`、`--plan` 的兼容读写；发布产物可重建，不设迁移层。

## 待办（采纳后按序执行）

1. 翻转 ADR-092 / 094 / 095 / 096 的状态行与 `Superseded by`。
2. devbie：`deploy-stack` 契约与 CLI 改造，发版。
3. newbie-starter：脚本回退与 `deployed.json` 字段调整。
4. nightwatch：workflow、S3 归档、ECR 保留策略、模板更新。