# ADR-101：空白主机加一个 releaseId 就能服务，全程无人工

状态：已采纳（2026-12-22 用户拍板）
更新：2026-12-22 — 用户拍板采纳方案 B，并采纳第二版的三处收敛（`step`/`completed`/`reasonCode` 单一词汇、两个出口各归其读者、代际切换由 CI 分发脚本）
日期：2026-12-22
关联：ADR-098（发布契约是身份）、ADR-099（运行期镜像也是发布内容）、ADR-100（发布引用镜像本身）、ADR-012（镜像即分发通道）、ADR-082（双环境重建与发布门禁）
Extends：ADR-098 D1（成员集合改为自描述清单）、D3（`--apply` 的取回与验签顺序）

## 背景

### 现象（2026-12-22 生产）

当天的生产 bundle 是五成员（含 `runtime-images.json`），主机 `/opt/nightwatch/scripts/lib.sh` 还是四成员代际：

```
RELEASE_MEMBERS=(Caddyfile compose.yml env.keys.json release.json)
```

于是 apply run `51045807182` 在主机侧算出的摘要 `55326d24…` 与批准的 releaseId `2cb8b963…` 不相等，fail-closed 拒绝，一个容器都没动。行为本身是对的（`--apply` 的拒绝只剩身份类，ADR-098 D4），**坏的是恢复路径**：解开它需要人做三次 SSM 操作——备份 `/opt/nightwatch/scripts`、按 digest 拉 backend 镜像 `sha256:7195a42d…`、`docker create` + `docker cp` 取出 `/deploy/scripts` 并逐行核对成员表——然后重新派发一次 apply（run `51058792563`，`deployedAt` = `2026-12-22T12:36:13Z`）。

这一整套判断没有任何机器做过：缺哪一步、成员表是四还是五、覆盖后是否真的对了，全靠人读 `grep` 输出。

### 现状把「零人工」卡在哪

| 缺口 | 现状 | 证据 |
| --- | --- | --- |
| 主机脚本代际死锁 | 成员表写在主机代码里（`RELEASE_MEMBERS`），主机代码只在 `--apply` 内部刷新（`refresh_host_scripts`），而 `--apply` 必须先验签成功才走到那一步 | 上面那次 apply：新一代 bundle 无法被旧主机验签，而旧主机只能靠新 bundle 才能换脚本 |
| 引导失败静默 | 拉不到镜像只打一行 `WARNING: … not published yet` 后 `exit 0`；`--apply` 失败同样只打一行 `WARNING … the host stays provisioned` 后 `exit 0` | `deploy/aws/environment.yml` UserData 内嵌 `bootstrap.sh` 的 pull 分支与收敛分支 |
| 引导后取证靠人 | 引导没有 CI 参与；"重建完成"的判定是操作者跑 `compose ps` 再加人工登录一次 | 宿主 `production-runbook.md` §4.2 |
| ~~seed 要人工~~ | **已闭合**：`db-seed` 是一次性行（`activationGroup: seed`），每次 apply 随 `up -d` 跑完，backend 的 `depends_on` 要求它 `completed` | 2026-12-22 生产 apply 后 `nightwatch-db-seed-1 exited 0`，与 `postgres-migrate` / `clickhouse-migrate` 同为 0 |

`db-seed` 先被修掉说明方向是对的：**把人工步骤降级成发布内容里的一行**，而不是写进手册。剩下三件事没有对应的行可以加，因为它们发生在"发布内容还读不到"的那一段。

## 候选方案

| 方案 | 内容 | 结论 |
| --- | --- | --- |
| A 维持现状 | 保留手册，把今天的三步写成 runbook 条目 | 不采纳：它是"每次成员集合变化都要人判断主机代际"，而成员集合以后还会变（ADR-099 就刚加过一个） |
| B 自证型引导 | 成员集合进 bundle、代际切换由 CI 分发脚本、引导结果机器可读、重建收尾是一次派发 | 采纳 |
| C 控制面外推 | 用 SSM Automation / CodeDeploy 取代主机自收敛 | 不采纳：能力更多，但把"实例自己收敛"换成"控制面推"，与 ADR-098 D3 的两个动词冲突，且引入第二套状态机 |

## 决策

采用**方案 B（自证型引导）**：成员集合进 bundle 并驱动验签、代际切换由 CI 经 `host-scripts` 分发、引导结果写成机器可读的 `boot.json` 并配 `BootFailure` 告警、重建收尾复用一次 `Deploy (apply)` 派发。方案 A（维持手册）与方案 C（控制面外推）不采纳的表下理由见「候选方案」，其余被否选项见「未采纳的候选方案」；下面 D1–D6 是方案 B 的可验收细节。

### D1 目标与输入

验收目标：**一台空白主机 + 一个 releaseId → 站点可服务，全程无人工**。

releaseId 不需要人给：`bootstrap.sh` 先读 `/opt/nightwatch/deployed.json`（重建前的旧盘或已收敛主机），没有则读 CI 写的 SSM 参数 `/<appName>/<environment>/release-id`。人只在"故意重建到某个旧版本"时才写这个参数——那是选择，不是步骤。

### D2 引导结果机器可读，且只留一套词

`bootstrap.sh` 每次运行结束写 `/opt/nightwatch/boot.json`：

```json
{"schemaVersion": 1, "instanceId": "i-…", "at": "<utc>", "step": "pull|provision|apply",
 "completed": true, "reasonCode": null, "releaseId": "<64 hex|null>"}
```

`step` 是内核**最后尝试**的那件事（取镜像 / provision 主机 / apply 记录的发布），`completed` 说它做完没有——两者合起来才构成一句判断，`step` 单独不表达失败：`completed=false` 时 `step` 是没完成的那一步（失败位置），`completed=true` 时它是最后跑过的一步（例如 `provision` + `completed=true` 表示"provision 完成、但没有记录的发布可 apply"，不存在失败位置）。三个取值与仓内既有的动词同名：`docker pull`、`provision.sh`、`deploy.sh --apply`；"收敛"留给散文（`deployed.json` 的 "never converged"、runbook 的"收敛"）描述结果，不再在报告里另起一个动词。

`reasonCode` 只写 `step` 与 `completed` 说不出来的那个"为什么"：`image-missing`（还没有这个主机能跑的发布，不是主机故障）、`secret-unreadable` 之类；其余留 `null`。判断依据是有条件的——**在 `completed=false` 时**，`apply-failed` / `provision-failed` 只是把 `step` + `completed` 重说一遍（这是第一版 `converged` / `converge-failed` 与第二版 `apply-failed` 被删掉的原因），而 `image-missing` 说明了"为什么不是主机故障"，与 `step` 不可互推。

字段名取 `step` 而不是 `stage`：本仓环境身份已占满 `staging` 词根（`deploy/environments/staging/`、`RELEASE_ENV`、Secret 名 `nightwatch/staging/env`、告警维度取值），`stage` 会在同一份文件里与"这是 staging 还是 production"混读；`step` 也与 CI 里 step 的既有口径一致。

"还没发布"也走同一条：`completed=false` 且 `reasonCode=image-missing` 就是过去"打印一句 WARNING 后 `exit 0`"的状态，现在仍然 `exit 0`（不 fail-loop），但不再静默。

两个出口，两个读者，职责不重叠：

| 出口 | 读者 | 能承载什么 | 为什么另一个替代不了 |
| --- | --- | --- | --- |
| CloudWatch `BootFailure`（值 0 / 1，维度 `Environment`，写法同 `backup.sh` 的 `BackupFailure`） | 告警，SNS → 邮件 | 只在"这次引导失败了"这件事上叫人 | 指标维度必须可枚举，装不下 `reasonCode` 与每次不同的 `releaseId`；`site-unhealthy` 说不出卡在哪一步，正是这个限制 |
| `/opt/nightwatch/boot.json` | CI：重建收尾那次派发经 SSM 读它 | 结构化的 `step` / `completed` / `reasonCode` / `releaseId` | 本地文件不会主动叫人；引导失败时没有任何人会自动去看它 |

结论：**人既不需要登录主机，也不需要读 cloud-init 文本**——告警负责叫人，原因由 CI 作业打印。实例角色已有 `cloudwatch:PutMetricData`（`environment.yml` IAM 段），不需要新权限。

**"失败不 fail-loop" 的性质保留**：`boot.json` + 指标是取代"静默 `exit 0`"的可见性，不是把 `exit 0` 改成 `exit 1` 让整栈回滚。

### D3 bundle 自描述：验签数据进 bundle，成员集合不再绑定主机代码

bundle 增加一个恒等成员 `members.json`（固定文件名、固定位置）：

```json
{"schemaVersion": 2, "files": [{"path": "Caddyfile", "sha256": "…"}, …]}
```

- `releaseId = sha256(jq -S -c members.json)`——仍是对规范形式的哈希，只是被哈希的对象从"主机代码里写死的成员数组"换成"bundle 自己带的清单"。清单自证：它自己的字节就是被批准的那个 id。
- 验签两步：先取 `members.json` 复算摘要是否等于请求的 releaseId，再按清单逐文件校验 `sha256`。校验强度比现在更高（每个文件一条），不是把校验挪走。
- `environment` / `approvalRequired` 仍从 `release.json` 读，ADR-098 D4 的三类拒绝不变。
- `RELEASE_MEMBERS` 变量退役：成员集合变成数据，加一个成员是清单里多一行，主机脚本不需要跟着改。`source.json` 仍是旁挂记录，不进清单（ADR-098 D1）。

#### 这一次的代际切换由 CI 分发，不由人判断

切换本身无法靠"让旧代码兼容新格式"消除：旧代际主机算的是写死的成员表，**新成员一进 bundle 就已经不匹配**。所以任何"先加成员、后换算法"的两段式都不成立——旁挂的清单不参与摘要就背书不了任何东西，让它参与，旧主机当场就得先改代码。

于是切换动作归 CI，走一条主机**已经信任**的通道。实例本来就从 `/<appName>/<environment>/release-id` 取"重建后收敛到哪个 id"，写这个参数的正是发布角色；D3 加一个同源参数 `/<appName>/<environment>/host-scripts`：

```json
{"releaseId": "<64 hex>", "s3Key": "host-scripts/<releaseId>.tar.gz", "sha256": "<…>"}
```

`--apply <id>` 在旧代际上算出摘要不匹配时，不再直接报 mismatch 了事：

1. 读该参数；`releaseId` 必须等于请求的 id，否则照旧按身份不匹配拒绝，不写事件、不动容器；
2. 从 S3 取 `s3Key`，校验 `sha256`（不符即拒绝），解包到暂存目录；
3. 安装脚本并 re-exec 同一条 `--apply <id>`，由新代际按常规流程对 bundle 验签——不匹配则照旧拒绝，此时容器仍未动；
4. 成功时 `events.jsonl` 记一条 `hostScriptsRefreshed`（含 `releaseId` 与旧代际的成员表），`deployed.json` 不受影响。

信任边界要说准确：新脚本在 bundle 验签**之前**执行，它的授权来自 `host-scripts` 参数的哈希，而写这个参数的是发布角色——也就是空白主机本来就要信的那个主体（它决定"重建后跑哪个 release"）。因此 D5 的"不做信任锚"没有被破坏：没有签名密钥，也没有多出一个需要被信任的主体。

参数缺席时 fail-closed，`reasonCode=host-generation`：报"主机脚本代际过旧且没有分发记录"，而不是让人对着一句摘要不匹配猜。

**第一次代际切换仍是手工的，这一点必须写明**：引入本决策之前的主机脚本不认识 `host-scripts` 参数，也不会读它，只会按旧成员表复算并以"摘要不匹配"拒绝——2026-12-22 staging 实测：主机算得 `59bed7da…`，批准的是 `8dc4c0fb…`。因此那一次手工交接（从该 bundle 的 backend 镜像 `docker cp /deploy/scripts` → 核验成员表 → 安装 → 重放 apply）是这套机制唯一的入口条件：一次性、逐主机一次。此后同代际升级与跨代际切换都由参数自动接力，不再需要人。

### D4 重建的收尾是一次派发，不是一次人工核对

主机在 `boot.json` 里写了事实之后，"这次重建算不算成功"由 CI 判定：重建流程的最后一步是派发一次 `Deploy (apply)`（现有动词，`releaseId` 取 SSM 参数），apply 作业在跑既有 "Verify the release serves"（`/api/health/live` 200）之前先经 SSM 读 `boot.json`，`completed` 不为 `true` 或 `releaseId` 与请求不符即失败并打印 `step` / `reasonCode`。

判据：重建结束的判定不读任何人工输出；"人登录试一次"从 §4.2 删除。

### D5 不做信任锚

单账号、单控制面、一人运维，不引入签名密钥、独立验证者或第三方 attestation。完整性靠 releaseId + 清单，批准靠派发（ADR-098 D4），取证靠指标与 `boot.json`。D3 的脚本分发复用发布角色已有的写权限，没有引入新的被信任主体。

### D6 判据

1. 空白主机 + 一个 releaseId，人为动作次数 = 0（触发派发本身不算步骤）。
2. 引导失败在 15 分钟内由告警到达；原因由 CI 作业打印 `step` / `reasonCode`（读 `boot.json`），人不需要登录主机、不需要读 cloud-init 文本。
3. bundle 增加或删除一个成员，不需要改主机脚本，也不触发任何人工操作。
4. 重建完成与否由两个自动化条件判定（`boot.json` 的 `completed` 为 `true` 且 `releaseId` 相符 + `/api/health/live` 200）。
5. 主机脚本代际落后时，`--apply` 的结果是自动刷新成功或一条命名为 `host-generation` 的拒绝，绝不表现为"摘要不匹配"。
6. `--apply` 的三类身份拒绝一条不少；批准之前不出现该发布的字节与镜像层（ADR-098 D10 保持）。

## Cross-host check

| 维度 | 框架层（devbie + newbie-starter） | 宿主层（nightwatch-backend） |
| --- | --- | --- |
| 清单与身份 | `members.json` 的字段、`releaseId` 算法、逐文件校验动词归 `@devbie/deploy-stack` 与 `deploy.sh` / `lib.sh` | 不写校验逻辑，只提供环境身份与审批策略 |
| 脚本分发 | `host-scripts` 参数的形状、取回与 re-exec 步骤归 `deploy.sh`；打包口径取自镜像 `/deploy/scripts` | 参数名与 S3 前缀、发布角色的写权限 |
| 引导结果 | `boot.json` 的形状与 `BootFailure` 指标口径写在模板的 `bootstrap.sh` 里 | 只加告警行与 SNS 订阅 |
| 重建收尾 | `Deploy (apply)` 的既有动词；读 `boot.json` 是作业的一步 | 派发入口与 `release-id` 参数的写者 |
| 告警 | 指标名与维度口径 | 告警阈值、SNS topic、runbook 处置条目 |
| 平台绑定 | 无（不出现云厂商词汇，指标通过调用方的 `aws` 命令发） | AWS 专属部分留在宿主栈模板 |

## 影响

- **devbie**：`assembleRelease` 产出 `members.json`，`previewRelease` 的 `releaseId` 改为清单摘要；`@devbie/deploy-stack` 需发版（契约变更）。
- **newbie-starter**：`deploy.sh` / `lib.sh` 的取回与验签改成"取清单 → 复算 → 逐文件校验"，`RELEASE_MEMBERS` 退役；代际不匹配时读 `host-scripts` 参数、校验哈希、安装并 re-exec；测试改成六成员并补接力四例。
- **nightwatch**：UserData 的 `bootstrap.sh`（`deploy/aws/environment.yml`，不在 newbie-starter 的 templates 里）写 `boot.json` 并发 `BootFailure` 指标，同时加 `boot-failure` 告警；`deploy/aws/shared.yml` 给两个 deployer 角色补 `host-scripts` 参数的 `ssm:PutParameter`；两条 release 流水线归档六成员并把镜像 `/deploy/scripts` 打包到 `host-scripts/<releaseId>.tar.gz`；`deploy-apply.yml` 在发命令前提升该记录、在服务校验前读 `boot.json`；`production-runbook.md` §4.2 收敛为"派发 + 读 `boot.json`"。
- **过渡**：只有两种情形会回到人工——① `host-scripts` 参数缺席时以 `host-generation` 拒绝（按 runbook 的三步手工覆盖一次）；② 要重建到某个历史 id、而它的分发记录已随生命周期过期。后者需要把 `host-scripts/` 的保留期与 ECR 镜像保留期对齐（ADR-098 D5 的回滚窗口）。

## 未采纳的候选方案

| 方案 | 不采纳的原因 |
| --- | --- |
| 在 `--apply` 里"就地刷新脚本再验签"（不经受信通道） | 脚本来自 bundle 内的镜像引用，验签前不可信，等于执行未验签内容。D3 允许的刷新不同：它先通过 `host-scripts` 参数的哈希，授权来自发布角色而不是待验的 bundle |
| 把 `members.json` 作为不参与摘要的旁挂成员先上线，两段式过渡 | 旁挂成员不参与摘要就背书不了任何东西；让它参与，旧代际写死的成员表当场不匹配。它不消除窗口，只把窗口推迟一次 |
| 保留 `RELEASE_MEMBERS`，只加快照比对与更清楚的报错 | 报错更清楚仍然需要人恢复；代际差这件事本身没消失 |
| 把引导逻辑内联回 UserData | ADR-039 / R3-01 已否：重复实现导致重建依赖人工 SSM，这次正是那条路的回访 |
| 用 CloudWatch Logs 的 cloud-init 日志代替 `boot.json` | 人仍然要读文本；判定需要结构化字段（`step` / `completed` / `reasonCode` / `releaseId`） |

## 待办（按序）

1. ~~devbie：`members.json` 契约、`releaseId` 算法、预览口径，发版。~~ 完成（`deploy-stack 1.6.0` / `newbie-cli 1.33.0` 已发布）。
2. ~~newbie-starter：`deploy.sh` / `lib.sh` 验签改造（清单驱动）+ `host-scripts` 取回与 re-exec、测试改写。~~ 完成（模板 `deploy/scripts` 经 `newbie template update` 同步进宿主，与模板逐字节相同）。
3. ~~nightwatch：`boot-failure` 告警与角色权限（模板已改，**change set 未执行**）、发布侧归档主机脚本、apply 作业读 `boot.json`、runbook §4.2 收敛与命名约定。~~ 代码完成，基础设施待执行。
4. 取证：在一台重建实例上按 D6 六条判据走一遍，其中两条必须做对照——"bundle 多一个成员但主机脚本不动"能正常 apply；"五成员代际主机遇到六成员 bundle"由 `host-scripts` 自动刷新而不再报摘要不匹配。

## 更新记录

- 2026-12-22 — 起草。范围收窄过一次：不做"信任锚"不变量（D5），目标从"任意重建零人工"收窄到"空白主机 + 一个 releaseId 可服务"。原列的三项缺口里 **seed 自动化已闭合**（`db-seed` 一次性行），实测证据见背景表；新增的第四项（主机脚本代际死锁）来自当天生产的实际阻塞，不是设想。
- 2026-12-22 — 第二版，按评审意见改三处：① `boot.json` 去掉由 `stage` 可推导的 `result` 枚举，只留 `stage` + `ok` + `reasonCode`；② 写明 `boot.json` 与 `BootFailure` 指标的分工（读者分别是 CI 与告警），并把判据 2 与"reason 只在主机本地"的矛盾改掉；③ 代际切换从"仍需一次人工覆盖"改为"由 `host-scripts` 参数经 CI 分发"，同时把不可行的两段式过渡（旁挂清单）记进未采纳。
- 2026-12-22 — 用户拍板采纳方案 B，状态转「已采纳」；决策节开头补上"采用方案 B"的总述（此前只有候选方案表的结论列表达这一点）。
- 2026-12-22 — 字段名 `stage` 改 `step`（评审结论：`stage` 与仓内 `staging` 环境词根撞读，且名词字段装 `pull` / `provision` / `converge` 三个动词取值）。落地：devbie 的 `members.json` 契约与 1.5.0 发布、newbie-starter 的清单驱动验签与 `host-scripts` 接力、nightwatch 的归档 / 提升 / 告警 / `boot.json`。同时订正「影响」段：`bootstrap.sh` 在 nightwatch 的 `deploy/aws/environment.yml` UserData 里，newbie-starter 只提供 `deploy/scripts/*.sh`。
- 2026-12-22 — `converge` 改 `apply`，并收掉冗余 reasonCode：报告的动词与命令 `deploy.sh --apply` 同名，"收敛"只留在散文里；`provision-failed` / `apply-failed` 是 `step` + 布尔值的投影，改 `null`，只保留携带"为什么"的 `image-missing`。"provision 完但没有记录的发布"改为 `step=provision, completed=true`（确实没有 apply 可跑）。同时把 D2 的判读写清：`step` 单独不表达失败，`completed=false` 时它才是失败位置，冗余论证也只在这个条件下成立。
- 2026-12-22 — 布尔字段 `ok` 改 `completed`：`ok` 是评价词（"没问题"），而这个字段陈述的是事实（这一步跑完没有）——`image-missing` 就是"未完成但无故障"，用 `ok=false` 会让读者先当成故障、再靠 `reasonCode` 纠正一次。告警口径不变（`BootFailure=1` 仍覆盖所有未完成，因为重建时镜像标签理应存在，取不到即真问题；"新主机尚无发布可跑"走 `step=provision, completed=true`，不会误报）。
- 2026-12-22 — 清单成员 `manifest.json` 改名 `members.json`：同一份 bundle 里 `release.json` 被 ADR-098 称作 release manifest，`backup.sh` 又写自己的 `manifest.json`，三处同词。TS 接口随之改为 `BundleMembers` / `bundleMembersOf` / `BUNDLE_MEMBERS_PATH`，deploy-stack 发 1.6.0、newbie-cli 发 1.33.0。两个脚本安装函数同时按来源命名：`install_scripts_from_bundle`（验签后取 bundle 镜像里的）与 `install_scripts_from_channel`（验签前取参数里的）。`boot.json` 的 `at` 改 `writtenAt`，与 `deployed.json` 的 `deployedAt`（上线时刻）区分。
- 2026-12-22 — 评审后**不改、只记录**的四处：`prod` / `production` 两种拼写（输入、堆栈、桶、Secret 用 `prod`，参数与 `env.config.json` 用 `production`，映射写在 `deploy-apply.yml`）；`env.config.json` / `env.keys.json` / `.env` 三个 env（身份 / 键名 / 键值）；`stack` 的三种所指（`deploy/stack.yml` 声明、CloudFormation 栈、`deploy-stack` 命令组）；`source.json`（构建来源记录，已随旧归档使用）。前两处要动真实资源或主机上的既有文件，后两处收益不足，按"零成本才动手"的原则留作约定。