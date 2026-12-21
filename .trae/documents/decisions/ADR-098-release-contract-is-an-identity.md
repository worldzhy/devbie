# ADR-098: 发布契约是身份，不是预测

状态：已采纳（2026-12-21 用户拍板「以 ADR-098 为定论」）；D1 的固定成员表、D2 的预览轴、D5 的 apply 镜像动作由 ADR-099 取代（2026-12-21），身份模型不变
更新：2026-12-21 — ADR-092 / 094 / 095 / 096 的状态行已同步翻转（部分取代按决策号写明）；代码落地清单见文末「待办」
日期：2026-12-21
关联：ADR-092（整栈收敛唯一动词）、ADR-094（方案契约）、ADR-095（两段式审批）、ADR-096（单表声明与 CI 渲染）、ADR-097（deploy-stack 包边界）
Supersedes（采纳后生效）：ADR-094 全文；ADR-096 D11、D6 的三种非身份类拒绝、D9 阶段 3 的「无参收敛落盘」；ADR-092 D2 的 plan 输出；ADR-095 的批准对象（planId → releaseId）、D4 的 `.sha` 配对、D5 的方案有效期、D7 的破窗无参收敛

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
| `release.json` | `schemaVersion`、每行的镜像 digest、迁移清单、`environment`、`approvalRequired` |

`releaseId = sha256(canonicalJson([{path, sha256}, …]))`：路径按**字节序**升序，成员固定为上表四个，实例用 `jq -S -c` 复算同一摘要（沿用 ADR-094 D1 的 planId 规范化形式，只是宾语从方案换成了 bundle）。`release.json` 带 `schemaVersion`，实例拒绝未知版本。人批准的宾语只有 `releaseId`：一个不可变、可重新校验的标识，而不是一份"将会发生什么"的文档。

bundle 只装**内容**，**来源**不进 bundle：源码提交与 run url 由 CI 在归档时写成旁挂记录 `releases/<releaseId>/source.json`。`staging-verified` 一类按提交打的标记由流水线用 `releaseId` 反查该记录得到提交，实例不读它。

判据：**批准之后到 apply 之前，发布内容一个字节都不会变**——因为它由哈希定义。

### D2 预览不是契约

CI 用上一版 bundle 与新 bundle 生成预览：`compose.yml` 的 unified diff、迁移清单、env 键集变化。上一版 bundle 从 S3 归档取（同时承担回滚留存）。

预览可以粗、可以不完整，因为没有东西按它执行；它只回答"要不要批"。`images` / `migrations` / `env` 的**取值口径**沿用 ADR-094（镜像 `from → to`、迁移名列表、键 → 服务），但它们现在是预览内容，不是执行依据。

### D3 实例只有两个动词

| 动词 | 动作 | 写什么 |
| --- | --- | --- |
| `--observe` | 只读：每行运行中的镜像 digest、容器身份、数据库已应用迁移集合、`secretDigest` | 不写任何文件 |
| `--apply <releaseId>` | 取回 bundle（S3，按 `releaseId`）→ 校验摘要 == `releaseId`、环境相符、批准在（D4）→ `compose pull` → `up -d --remove-orphans` | `deployed.json`、`events.jsonl` |

`apply` 的产物只有 report（真实发生了什么）；不再产出 plan。plan 由 CI 作为预览生成，实例上没有它。

取回是 `apply` 的第一步，因此**没有第二个写入口**：无参整栈收敛、`start.sh`、`--plan` 全部退役，ADR-095 D7 的破窗一并取消。实例重建或灾难恢复时，恢复动词就是「对当前 `releaseId` 执行一次 `--apply`」——它按 id 从 S3 取回同一份已批准内容，并同样写 `deployed.json` 与 `events.jsonl`。

### D4 拒绝只剩身份类

`--apply` 只拒绝三类，全部关于身份：bundle 摘要不是被批准的那份、`environment` 不符、该有批准而没有。「该有批准」= 本机 `env.config.json` 的 `approvalRequired` **或** bundle 内 `release.json` 的 `approvalRequired`：策略归宿主，bundle 只能加严不能放宽（本机 `true`、bundle 写 `false` 时仍要批准）。以下三类删除：

| 删除的拒绝 | 理由 |
| --- | --- |
| 方案过期 | 批准对象是不变的内容，不存在"预测过期"；时间窗若仍是策略需求，按策略实现，不进契约 |
| 重放已执行 | 收敛幂等；重放同一 `releaseId` 还是 secret 轮换的手段（D7） |
| 当前状态与方案生成时不符 | `up -d` 就是修正漂移的动作；漂移是 report 的事实（"这行此前被手工换过"），不是拒绝理由 |

### D5 镜像在 apply 里才落到机器上

`--apply` 先按 `releaseId` 从 S3 取回 bundle，再 `docker compose pull`；批准之前机器上既没有该发布的产物文件，也没有镜像层。取回与拉取都是干净的失败：容器一个没动，栈仍在旧版本。

两条现实约束随本决策一起成立：

- apply 的时长包含下载；若要缩短审批后的窗口，可在批准后加一步"预拉"（同一条 `compose pull`），apply 仍自己 pull，因此幂等——这是优化，不进契约。
- **ECR 生命周期必须覆盖回滚窗口**：bundle 里只有文本与 digest，不含镜像层；回滚到旧 `releaseId` 需要重新 pull 旧 digest。

### D6 `deployed.json` 记事实，不记测量

每行：`container`（容器 id）、`image`（digest）、`deployedAt`、`releaseId`；顶层：`environment`、`releaseId`、`deployedAt`、`secretDigest`。

容器 id 是事实，不依赖任何哈希算法；它让"这行换过容器但镜像没变"（secret 变化、形状变化）在状态里可见，`deployedAt` 才不骗人。

### D7 secret 是环境事实，不在 bundle 内

- 只改值不产生新的 `releaseId`，也不出现在预览里（D2 只有键名）。
- 收敛手段：对当前 `releaseId` 再 `--apply` 一次（D4 允许重放）。重新渲染 `.env` → `pull` 命中本地层 → `up -d` 只重建声明了该键的行 → report 记真实结果。
- 可观测性有两条，都在 `--observe` 的实测里：`secretDigest`（secret 规范化 JSON 的 sha256，不含值）与 `deployed.json` 记的比，不等即"改了值但没重新收敛"；`secretValueChanges`（`changed` / `added` / `removed` 三组键名）把当前 secret 与 `--apply` 渲染到装机根的 `.env` 逐键比，回答"哪些键变了"。前者是告警，后者是定位；两者都不是拒绝。取值永不离宿主，键名不是秘密——`secretKeys` 本来就随 observe 出宿主，所以通知里可以点名键，但永不出现取值。
- 回滚到旧 `releaseId` 时用的仍是当前 secret：secret 不随发布回退。
- 因此幂等性的准确表述是：同一 `(releaseId, secret 内容)` 组合重复 apply 得到同一状态。

### D8 迁移清单由 CI 产出

CI 从 build context（或镜像）读 `prisma/migrations` 与 `V*.sql`，写进 `release.json`；实例只查数据库里已应用的集合（`_prisma_migrations`、`_clickhouse_schema_migrations`）。于是 `--observe` 不再需要 pull 镜像，`--apply` 是机器上唯一会拉镜像的动作。

未应用集合 = 清单 − 已应用，由 CI 在预览里算；checksum 不一致（已应用但被改过）仍按失败处理，判据与现在一致。

### D9 一次性行不需要在契约里另立名词

`restart: "no"` 是行的一部分（ADR-096 D8），渲染进 compose；它们随 `up -d` 执行，退出码进 report。契约里既没有 `run`，也没有 `jobs`：这两个词都是在预测"会跑什么"，而 `up -d` 天然会跑。

### D10 判据

1. `--apply` 的输入是穷尽的：bundle（随 apply 从 S3 取回）、`--observe` 实测、Secrets Manager、本机 `env.config.json`（环境身份与审批策略）、ECR 凭证（实例角色）；不存在第六种。
2. **批准之前**，实例上不出现任何由该发布引入的字节或镜像层；批准之后 bundle 的落地只发生在 `--apply` 内部。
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
| 实例动词 | `--observe` / `--apply` 契约、bundle 取回（S3）与摘要校验、`deployed.json` / `events.jsonl` 的格式与唯一写者、`secretDigest` 的算法 | 只提供 `env.config.json` 身份与审批策略取值、批准凭据、S3 读权限 |
| 镜像落地 | apply 内 pull；ECR 登录 | ECR 生命周期规则必须覆盖回滚窗口 |
| 留存与回滚 | 无 | bundle 归档到 S3（按 `releaseId`，留存期覆盖回滚窗口）；旁挂 `source.json` 记来源提交；回滚 = 批准旧 id |
| 迁移 | 从镜像/build context 产出清单的口径；实例侧查询集合 | Prisma 迁移目录、ClickHouse 前向 SQL |

## 与既有 ADR 的关系

| ADR | 关系（采纳后生效） |
| --- | --- |
| ADR-092 | D1（整栈收敛唯一动词）继续生效；D2 的 plan 输出被 D2 预览取代 |
| ADR-094 | 全文被取代：方案不再是执行依据，`services[]` 动作词汇消失；镜像/迁移/env 的取值口径保留为预览内容 |
| ADR-095 | 两段式派发形态不变；批准对象由 `planId` 改为 `releaseId`；`plans/` 与 `.sha` 配对不再存在（来源提交改由 S3 旁挂 `source.json` 承载）；D5 的 6 小时方案有效期失效（没有预测就没有过期）；D7 的破窗无参收敛退役 |
| ADR-096 | D1–D4、D7、D8、D10 继续生效；D5 的"渲染在 CI"扩展为"打包与标识也在 CI"；D6 的四种拒绝只保留"批准缺失"（其余三种见 D4）；D9 阶段 3 的"无参收敛落盘"退役；D11 被取代（差异由 CI 计算 → 内容由 CI 打包并标识，实例不比较） |
| ADR-097 | 继续生效；包导出面随之收缩（`planRelease` → 预览 + bundle） |

## 影响

- **devbie**：`@devbie/deploy-stack` 的 `planRelease` 退化为"生成预览 + 组装 bundle + 计算 `releaseId`"；`ObservedState` 去掉 `expectedConfigHashes` / `configHashes`，`ReleasePlan` 去掉 `services[]` 动作；CLI `deploy-stack plan` 改为 `release`（产出 bundle 目录与 id）。属公开契约变更，需发版。
- **newbie-starter**：`deploy.sh` 收窄为 `--observe` / `--apply <releaseId>`（无参分支删除），`apply` 首步是按 `releaseId` 从 S3 取回 bundle；`lib.sh` 删除 `desired_service_hashes`、`drift_fields`、`is_one_shot` 的名字约定与哈希相关助手；`observe` 不再 pull 镜像；`deployed.json` 增列 `container` 与 `secretDigest`，去掉 `artifacts`（身份已由 `releaseId` 承载）；`plans/` 目录取消。
- **nightwatch**：五条 deploy 流水线（backend `deploy.yml` / `deploy-staging.yml` / `deploy-apply.yml`，frontend `deploy.yml` / `deploy-staging.yml`）统一为 build → render → bundle → 预览 → 批准 → `apply <releaseId>`；前端发布不再无参收敛，而是把 frontend digest 并入同一次 bundle——一次发布仍只对应一个 `releaseId`、一次 `apply`。随之下线：backend `deploy.sh` 的无参分支与 `--plan`、`deploy/scripts/start.sh` 与 UserData 对它的调用、`render-env.sh` 与 compose 分层渲染（ADR-097 D7 承接）；`plans/` 与 `.sha` 配对消失，改为 S3 `releases/<releaseId>/`（bundle + `source.json`）；新增 S3 归档与 ECR 保留策略。

## 不做

- 不做按行回滚的 UI；回滚的入口是"批准旧 `releaseId`"。
- 不做跨环境 bundle 比较工具。
- 不以 CI 持有 secret 读权限为代价，换取"secret 轮换可审批"。
- 不保留 `plans/`、`planId`、`--plan` 的兼容读写；发布产物可重建，不设迁移层。
- **不保留破窗收敛**：无参 `deploy.sh`、`start.sh` 与 `--plan` 一并退役，恢复只走「对当前 `releaseId` 再 `--apply`」。破窗若保留，D1 的"批准=身份"在它身上不成立，因此不做例外。

## 待办（采纳后按序执行）

1. 翻转 ADR-092 / 094 / 095 / 096 的状态行与 `Superseded by`（按「部分取代」逐决策号写，不写「全文」）。
2. devbie：`deploy-stack` 契约与 CLI 改造（bundle 组装、`releaseId` 算法、`schemaVersion`、`source.json` 写入口），发版。
3. newbie-starter：`deploy.sh` / `lib.sh` 收窄（取回 → 校验 → pull → up）、`deployed.json` 字段调整、测试改写（拒绝只剩身份类）。
4. nightwatch：五条 workflow 统一为 bundle 形态（含前端并入同一次发布）、S3 归档与 `source.json`、ECR/S3 保留策略、UserData 去 `start.sh`、`deploy/scripts` 删无参与 `--plan`、`render-env.sh` 与 compose 分层退役。

## 更新记录

- 2026-12-21 — 用户拍板「以 ADR-098 为定论」，状态转「已采纳」。同日执行待办 1：ADR-092（D2 的 plan 输出）、ADR-094（全文）、ADR-095（批准对象与 D4/D5/D7）、ADR-096（D6 三种拒绝、D9 阶段 3、D11）、ADR-097（`planRelease` 产出面）的状态行已按「部分取代」逐决策号改写，正文均未删改。
- 2026-12-21 — 与 ADR-097 的关系补充：本 ADR 取代其 D2 表格中 `planRelease` 的返回面（`ReleasePlan` + `planId` → bundle + 预览 + `releaseId`），包边界与「校验 → 渲染 → 执行」的链式约束不变。
- 2026-12-21 — 待办 2 代码落地并发版：`@devbie/deploy-stack` 1.2.0 以 `assembleRelease` / `previewRelease` 取代 `planRelease`（`release.json` 带 `schemaVersion`，`images[]` 由 `compose.yml` 投影得出），`@devbie/newbie-cli` 1.30.1 的 `deploy-stack plan` 改为 `deploy-stack release`，并把 `@devbie/deploy-stack` 依赖收窄到 `^1.2.0`（1.30.0 写的是 `^1.0.0`，旧锁会拿到缺新 API 的库）。两个 `.tgz` 均已验证可下载；`newbie-starter` 已锁 1.30.1。待办 3（newbie-starter 脚本）与待办 4（nightwatch 流水线）未动。
- 2026-12-21 — 现行实现文档已加「被取代 / 待迁移」标注，不删正文：`environment-runbook.md` 的「发布变更方案」与「发布两段式」两节、`designs/deploy-release-target-form-design.md`、`packages/deploy-stack/README.md`、`newbie-starter` 的 `README.md`、`nightwatch-backend` 的 `production-runbook.md` §1.7。
- 2026-12-21 — 待办 3 代码落地（`newbie-starter`）：`deploy.sh` 只剩 `--observe` / `--apply <releaseId>`，取回 bundle 是 apply 的第一步；`lib.sh` 删去 plan 校验、漂移、哈希助手与 `is_one_shot` 的名字约定（改读渲染模型的 `restart: "no"`），`--observe` 不再 pull 镜像，改报 `releaseId` / 每行镜像与容器 id / 已应用迁移集合 / secret 键集与 `secretDigest`；`deployed.json` 增 `container` 与 `secretDigest`、去掉 `artifacts`；`events.jsonl` 记 `kind`（`apply` / `replay` / `rollback`，R114-08）。两处契约细节在此落定：bundle 桶名来自环境 secret 的 `RELEASE_BUCKET`（与 `BACKUP_BUCKET` 同源），布局 `releases/<releaseId>/`；实例 `env.config.json` 增加必填 `approvalRequired`，与 bundle 的取值按 D4 取严。待办 4（nightwatch 五条流水线）未动。- 2026-12-21 — 待办 4 落地（nightwatch）：三条 backend 流水线（`9b2f6e7a`）与两条 frontend 流水线（`37777c32`）统一为 bundle 形态——前端两条只剩"校验 → 构建 → 推 `<sha>`/`staging`/`prod`"，SSM 下发、SSM 等待、健康检查与飞书通知删除，`staging-verified` 与 `/nightwatch/staging/release` 的唯一写者回到 backend 的 apply；前端 prod 构建额外打 `<PR head>` 标签，使 backend 反查 staging 记录的 `frontendSha` 时拿到的是 prod 构建而非 staging 构建。同日 compose 分层退役：四层压成 `nightwatch-backend/deploy/compose.dev.yml`，`devbie/compose/nightwatch.yml` 的 include 只剩一行（无损判据：`docker compose config` 逐字节相等）。S3 归档（`releases/<id>/` + `source.json` 与 90 天过期）、ECR 生命周期四仓、UserData 去 `start.sh` 均在先前落地。
- 2026-12-21 — 前端镜像的解析规则落定（方案 A，用户拍板），命名同期定口径：**镜像 tag 是发布指针，用短词 `prod` / `staging`；环境身份与 SSM 参数用全称 `production`**（ADR-096 D2 只约束参数名，不约束 tag，backend 自有镜像的 `RELEASE_TAG` 一直是 `prod`）。规则：release 只解析**本环境**的 tag（prod → `prod`，staging → `staging`），再用 `describe-images` 返回的 tag 集合证明该 digest 是期望 commit 构建的——staging 构建打 `<sha>`+`staging`，prod 构建打 `<main sha>`+`<PR head>`+`prod`。这样两个环境不再抢同一个 commit tag；release 早于构建完成时，环境 tag 仍指向上一个镜像，校验以"镜像实际由哪个 commit 构建"的措辞失败而不是静默放行（`nightwatch-backend` `38da5f8f`，前端仅注释随 `d436e12b`）。`<sha>` 标签降级为可追溯性，不再被任何 release 消费。
- 2026-12-21 — 待办 4 遗留两处未收口：① **prod 前端标签竞态**——同一 `<sha>` 先由 staging 构建写入、再由 prod 构建覆盖，两条流水线并发时 backend release 可能先解析到 staging 配置的 digest（收口方向二选一：backend 改解析 `prod` 标签，或前端把 prod 构建的 `{sha,digest}` 写到 backend 可读的 SSM 参数）；② **production-runbook §0 的实例侧 compose 命令**仍写三层 `-f`，实例现在只有 bundle 的 `compose.yml`。平台阶段的"飞书卡片 → 网关 → `workflow_dispatch`"按 ADR-094 B 案独立排期，2026-12-21 用户决定暂跳过。
- 2026-12-21 — D7 的 `secretDigest` 补上消费方（`nightwatch-backend` `b285b620`）：取值变化不移动任何键，所以 `env` 轴（只记键面）在一次"只改值"的发布里读作全 0，飞书通知与预览都会看起来像空发布——2026-12-21 的 `ENVIRONMENT` 改动正是这样被漏读的。现在两条 release 流水线在 observe 时用 `deployed.json` 的 `secretDigest`（**宿主真正应用过的**取值哈希）与当前 secret 的规范化哈希对比，预览与通知多一行"密钥取值: 已变更（未应用）/ 未变 / 未知"。只能回答"变没变"：取值不离宿主，键名/取值都不进消息（D7 红线）。取证：staging 临时加一个未声明的探针键后发一次 release，通知显示 `环境变量: 新增 0、删除 0、变更 0` + `密钥取值: 已变更（未应用）`；删掉探针后 secret 哈希回到已应用值 `1012e71d…`。
- 2026-12-21 — D7 的观测面从"变没变"推进到"哪些键变了"（用户拍板：比对做在宿主脚本里，取值永不出宿主）。`lib.sh` 新增 `secret_value_changes_json`，把当前 secret 与 `--apply` 渲染到装机根的 `.env` 用同一个 `render_env_file` 转义逐键比，`--observe` 的实测因此多 `secretValueChanges: {changed, added, removed}`（键名，排序，无取值）；装机根还没有 `.env` 时给 `null`，不允许把"答不出"读成"未变"。上一轮记的"键名/取值都不进消息"只在 `secretDigest` 那一行成立：键名不是秘密（`secretKeys` 本就随 observe 出宿主），取值仍是红线。过渡期：新字段要到下一次 apply 把新脚本落到机器上才出现，两条流水线在此之前回退到 `secretDigest` 的整体比对，该回退在此后的独立提交里删除。
- 2026-12-21 — 待办 4 遗留的两处均已收口：① 前端 prod 镜像按环境 tag 解析并用 tag 集合证明 commit（`nightwatch-backend` `38da5f8f` / `05cabb1c`，规则见上一条记录），release 不再消费 commit tag；② `nightwatch-backend` `7f116a50` 把 `production-runbook.md` 改成 bundle 口径——实例只剩 `compose.yml`，收敛只有 `--apply <releaseId>`，回滚是重新应用旧 `releaseId`（不是重打 tag），并写清实例根每个文件的写者与 `env.config.json` 是唯一手写文件；同时退役两区 compose（ADR-032）、plan/审批（ADR-094）、`start.sh` 时代的自举步骤与 prod 孤儿键阻塞项（后者 2026-12-19 已删键解决）。
