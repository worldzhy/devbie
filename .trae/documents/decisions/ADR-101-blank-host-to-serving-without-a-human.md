# ADR-101：空白主机加一个 releaseId 就能服务，全程无人工

状态：提议中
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
| B 自证型引导 | 成员集合进 bundle、引导结果机器可读、重建收尾是一次派发 | 采纳 |
| C 控制面外推 | 用 SSM Automation / CodeDeploy 取代主机自收敛 | 不采纳：能力更多，但把"实例自己收敛"换成"控制面推"，与 ADR-098 D3 的两个动词冲突，且引入第二套状态机 |

## 决策

### D1 目标与输入

验收目标：**一台空白主机 + 一个 releaseId → 站点可服务，全程无人工**。

releaseId 不需要人给：`bootstrap.sh` 先读 `/opt/nightwatch/deployed.json`（重建前的旧盘或已收敛主机），没有则读 CI 写的 SSM 参数 `/<appName>/<environment>/release-id`。人只在"故意重建到某个旧版本"时才写这个参数——那是选择，不是步骤。

### D2 引导结果机器可读

`bootstrap.sh` 每次运行结束写 `/opt/nightwatch/boot.json`：

```json
{"schemaVersion": 1, "instanceId": "i-…", "at": "<utc>", "stage": "pull|provision|verify|apply",
 "result": "converged|image-missing|converge-failed|provision-failed",
 "releaseId": "<64 hex|null>", "reason": "<one line>"}
```

并按 `backup.sh` 已有的写法发 CloudWatch 指标（命名空间 `<appName>`、`BootFailure`=`0|1`、维度 `Environment`），新增 `boot-failure` 告警挂到同一个 SNS topic。两条理由：

- 实例角色已经有 `cloudwatch:PutMetricData`（`environment.yml` IAM 段），不需要新权限；`backup-failure` 已经证明这条路可用。
- 现有 `site-unhealthy` 只说"站点不响"，说不出"卡在 pull 还是 provision"；重建期间 DNS 仍指同一 EIP，站点本来就会响，两者不是同一个信号。

**"失败不 fail-loop" 的性质保留**：`boot.json` + 指标是取代"静默 exit 0"的可见性，不是把 `exit 0` 改成 `exit 1` 让整栈回滚。

### D3 bundle 自描述，成员集合不再绑定主机代码

bundle 增加一个恒等成员 `manifest.json`（固定文件名、固定位置）：

```json
{"schemaVersion": 2, "files": [{"path": "Caddyfile", "sha256": "…"}, …]}
```

- `releaseId = sha256(jq -S -c manifest.json)`——仍是对规范形式的哈希，只是被哈希的对象从"临时拼出来的成员数组"换成"bundle 自己带的清单"。
- 验签两步：先取 `manifest.json` 复算摘要是否等于请求的 releaseId（清单自证），再按清单逐文件校验 `sha256`。因此校验强度比现在更高（每个文件一条），而不是把校验挪走。
- `environment` / `approvalRequired` 仍从 `release.json` 读，D4 的三类拒绝不变。
- `RELEASE_MEMBERS` 变量退役：成员集合变成数据，加一个成员是清单里多一行，主机脚本不需要跟着改。`source.json` 仍是旁挂记录，不进清单（ADR-098 D1）。

**D3 不消灭今天的死锁那一次的迁移**：四成员代际的主机不认识 `manifest.json`，升级到本格式仍需一次人工覆盖脚本（即今天做的三步）。D3 保证的是**它只发生这一次**——之后再改成员集合不需要碰主机。

### D4 重建的收尾是一次派发，不是一次人工核对

主机在 `boot.json` 里写了事实之后，"这次重建算不算成功"由 CI 判定：重建流程的最后一步是派发一次 `Deploy (apply)`（现有动词，`releaseId` 取 SSM 参数），apply 作业在跑既有 "Verify the release serves"（`/api/health/live` 200）之前先经 SSM 读 `boot.json`，`result != converged` 或 `releaseId` 与请求不符即失败并打印 `stage` / `reason`。

判据：重建结束的判定不读任何人工输出；"人登录试一次"从 §4.2 删除。

### D5 不做信任锚

单账号、单控制面、一人运维，不引入签名密钥、独立验证者或第三方 attestation。完整性靠 releaseId + 清单，批准靠派发（ADR-098 D4），取证靠指标与 `boot.json`。

### D6 判据

1. 空白主机 + 一个 releaseId，人为动作次数 = 0（触发派发本身不算步骤）。
2. 引导失败在 15 分钟内由告警点名到 `stage`，且不需要 SSM 登录即可读到 `reason`。
3. bundle 增加或删除一个成员，不需要改主机脚本、不需要人工覆盖 `/opt/nightwatch/scripts`。
4. 重建完成与否由两个自动化条件判定（`boot.json` 为 converged + `/api/health/live` 200）。
5. `--apply` 的三类身份拒绝一条不少；批准之前不出现该发布的字节与镜像层（ADR-098 D10 保持）。

## Cross-host check

| 维度 | 框架层（devbie + newbie-starter） | 宿主层（nightwatch-backend） |
| --- | --- | --- |
| 清单与身份 | `manifest.json` 的字段、`releaseId` 算法、逐文件校验动词归 `@devbie/deploy-stack` 与 `deploy.sh` / `lib.sh` | 不写校验逻辑，只提供环境身份与审批策略 |
| 引导结果 | `boot.json` 的形状与 `BootFailure` 指标口径写在模板的 `bootstrap.sh` 里 | 只加告警行与 SNS 订阅 |
| 重建收尾 | `Deploy (apply)` 的既有动词；读 `boot.json` 是作业的一步 | 派发入口与 `release-id` 参数的写者 |
| 告警 | 指标名与维度口径 | 告警阈值、SNS topic、runbook 处置条目 |
| 平台绑定 | 无（不出现云厂商词汇，指标通过调用方的 `aws` 命令发） | AWS 专属部分留在宿主栈模板 |

## 影响

- **devbie**：`assembleRelease` 产出 `manifest.json`，`previewRelease` 的 `releaseId` 改为清单摘要；`@devbie/deploy-stack` 需发版（契约变更）。
- **newbie-starter**：`deploy.sh` / `lib.sh` 的取回与验签改成"取清单 → 复算 → 逐文件校验"，`RELEASE_MEMBERS` 退役；模板 UserData 内嵌的 `bootstrap.sh` 增加 `boot.json` 与指标；`deploy-assets.test.ts` 的成员断言改为清单断言。
- **nightwatch**：`environment.yml` 增加 `boot-failure` 告警；`deploy-apply.yml` 在服务校验前读 `boot.json`；`production-runbook.md` §4.2 删掉人工核对与人工 seed 的残留表述，改为"派发 + 读 `boot.json`"。
- **过渡**：下一次"bundle 成员集合变化"之前，仍需按今天的三步先升主机脚本。这件事写进 runbook，且在 ADR 落地后可删。

## 未采纳的候选方案

| 方案 | 不采纳的原因 |
| --- | --- |
| 在 `--apply` 里"先刷新脚本再验签" | 把未验签的内容变成可执行代码，破坏"批准之前不执行"，且脚本来自 bundle 内的镜像引用，验签前不可信 |
| 保留 `RELEASE_MEMBERS`，只加快照比对与更清楚的报错 | 报错更清楚仍然需要人恢复；代际差这件事本身没消失 |
| 把引导逻辑内联回 UserData | ADR-039 / R3-01 已否：重复实现导致重建依赖人工 SSM，这次正是那条路的回访 |
| 用 CloudWatch Logs 的 cloud-init 日志代替 `boot.json` | 人仍然要读文本；判定需要结构化字段（`stage` / `result` / `releaseId`） |

## 待办（按序）

1. devbie：`manifest.json` 契约、`releaseId` 算法、预览口径，发版。
2. newbie-starter：`deploy.sh` / `lib.sh` 验签改造（清单驱动）、`bootstrap.sh` 写 `boot.json` + 指标、测试改写。
3. nightwatch：`boot-failure` 告警、apply 作业读 `boot.json`、runbook §4.2 收敛、过渡条目。
4. 取证：在一台重建实例上按 D6 五条判据走一遍（含"加一个成员不改主机脚本"的对照发布）。

## 更新记录

- 2026-12-22 — 起草。范围收窄过一次：不做"信任锚"不变量（D5），目标从"任意重建零人工"收窄到"空白主机 + 一个 releaseId 可服务"。原列的三项缺口里 **seed 自动化已闭合**（`db-seed` 一次性行），实测证据见背景表；新增的第四项（主机脚本代际死锁）来自当天生产的实际阻塞，不是设想。