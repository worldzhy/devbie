# ADR-106：模板发一份宿主引导入口，但不建基础设施

状态：起草（待用户确认）
日期：2026-12-24
关联：ADR-105（发布驱动进模板；本文补的是它自证暴露的缺口之一）、ADR-009（模板文件归属四类）、ADR-096（`deploy/stack.yml` 是唯一发布来源）、ADR-098（发布契约是身份）、ADR-101（空白主机 + 一个 releaseId 即可服务）

## 背景

ADR-105 把发布驱动发进了模板，D3 要求"没有自证可跑的驱动不发放"。2026-12-24 的全链路自证确实跑通了，但跑通的前提是**手工补了模板不发的第一半**：

- 发布驱动 `deploy.yml` 的 apply 半段有一句守卫：「no `__INSTALL_ROOT__/scripts/deploy.sh` on the host; apply a release with `--apply` support first」。
- `deploy.sh` 读 `$INSTALL_ROOT/env.config.json`（`region` / `secretId` / `appName` / `environment` / `approvalRequired`），该文件也由操作者写。
- 模板里没有任何东西会把这两样放到主机上。自证时用了一次性 CloudFormation 栈 + 手工 `ssm send-command` 才补齐（ADR-105 取证节已记录这条"仍属宿主缺口"）。

结果是模板只发了合同的后半段：**发布 + apply 有了，主机怎么变成"可 apply 的主机"没有**。ADR-101 的验收目标（空白主机 + 一个 releaseId → 站点可服务，人为动作 = 0）在 nightwatch 是靠它自己的 `deploy/aws/environment.yml` UserData + 内嵌 `bootstrap.sh` 实现的，模板侧没有等价物。

现状的能力分布：

| 事 | 谁做 | 现状 |
| --- | --- | --- |
| 实例、IAM、安全组、DNS、证书 | 宿主 | 模板明确不碰（ADR-009） |
| 主机软件（docker、目录、CloudWatch agent） | 模板 `deploy/scripts/provision.sh` | 已发 |
| 主机上 `scripts/` 与 `env.config.json` | **无人** | 缺口：模板不发，框架通道里有材料但没入口 |
| 发布与 apply | 模板 `deploy.yml` + `release.yml` | 已发（ADR-105） |

## 候选方案

| 方案 | 内容 | 结论 |
| --- | --- | --- |
| A 只写清单 | 在模板 README 写"手工把 scripts 与 env.config.json 落到位" | 不采纳：等于把 ADR-101 要消灭的人工步骤写成文档，且每个新宿主都要重新推导一次（自证时就推导了一次） |
| B 模板发 AWS 参考实现 | 一份最小 CFN + UserData（不带 DNS/备份/告警） | 不采纳：模板目前零云厂商词汇，发 CFN 就把"实例怎么来"收进模板；而实例、IAM、DNS 是宿主决策，模板给不出默认值 |
| C 模板发主机侧入口脚本 | 发 `deploy/host/install-host.sh`：从框架已有的 `host-scripts` 参数取回脚本、校验哈希、落 `env.config.json`、`exec deploy.sh --apply` | **采纳** |
| D apply 端自举 | apply 作业发现主机没有 `scripts/` 时，先从 backend 镜像 `docker cp` 出脚本经 SSM 装上去再 apply | 不采纳（保留为 C 的退化路径）：`env.config.json` 是身份，不能从 bundle 推；把引导塞进 apply 会让"批准后的 apply"承担一次写盘，违反 ADR-098 D3 的动词划分 |
| E 把引导内联回 UserData | 让宿主在自己那份 UserData 里内联 1–4 步 | 不采纳为模板形态：模板不发 UserData（ADR-009），内联等于替宿主决定实例怎么来；但这是宿主侧的合法用法（见 D2 第一行） |
| F 只发"快速开始"文档 | 文档 + 手工命令 | 不采纳：文档不能执行，自检与 fail-closed 都需要代码 |

## 决策

采用**方案 C**：模板新增一个宿主入口脚本，只做"把框架已经存在的东西落到主机上"这一件事，**不创建任何基础设施**。

### D1 `deploy/host/install-host.sh` 的职责边界

输入：`<environment>`（`staging` / `production`）。做的事按顺序：

1. 读 `/<appName>/<environment>/host-scripts` 参数（ADR-101 D3 的形状：`{releaseId, s3Key, sha256}`），从 `s3://<RELEASE_BUCKET>/host-scripts/<releaseId>.tar.gz` 取回并校验 `sha256`（不符即拒绝），且记录里的 `releaseId` 必须等于入参；
2. 解包到 `$INSTALL_ROOT/scripts`，`chmod 0755`；
3. 若 `$INSTALL_ROOT/env.config.json` **不存在**，按命令行给的身份写一份；已存在则原样保留（宿主拥有该文件，脚本永不覆盖）；
4. `exec $INSTALL_ROOT/scripts/deploy.sh --apply <releaseId>`。

第 1–2 步与 `deploy/scripts/lib.sh` 的 `install_scripts_from_channel` 是同一份参数契约、同一套校验。字节不同是有意的：那段代码只能在一个已经有 `lib.sh` 的主机上跑，而引导脚本必须在"主机上什么脚本都没有"时跑。判据是两者对同一条参数的校验口径一致（`releaseId` 相等、`sha256` 相符、缺参 fail-closed），不是把代码抽成一份——抽出来就要把 `lib.sh` 一起引导上机，回到起点。

不做的事（明确写进脚本头部）：

- 不建实例、不写 IAM、不配 DNS/证书、不装 docker（docker 是 `provision.sh` 的事，两者可各自跑一次）；
- 不自己算身份、不自己挑版本：`releaseId` 与脚本字节都来自发布角色写的那条参数，与 ADR-101 D3 的信任边界一致；
- 不引入新通道：读的仍是 SSM 参数 + S3 前缀 + 环境密钥，与 `lib.sh` 的通道同源（ADR-105 D4）。

### D2 模板仍不发 `deploy/aws/*`

"实例怎么来"保持宿主决定。模板给的是等价的三条"让它跑一次"的做法，写在脚本头部的配置清单里：

| 做法 | 场景 |
| --- | --- |
| UserData 末尾一行 `install-host.sh <env>` | 宿主有自己的 CFN/Terraform（nightwatch 的做法） |
| `aws ssm send-command --targets ...` 跑一次 | 主机已存在、SSM 可达 |
| 登录主机手工跑一次 | 只有一台、且人已经在机器上 |

三条是同一件事的三个触发方式，不是三套实现。nightwatch 的 `bootstrap.sh` 与此等价（它把 1–4 直接内联在 UserData 里），不要求它改用本脚本。

### D3 前置条件写在脚本里，不写在手册里

脚本启动即自检，缺一样就指名报错，而不是让 `docker compose pull` 或 `ssm` 自己失败：

- `aws sts get-caller-identity` 通（实例角色可用）；
- 实例角色能读该 SSM 参数与该 S3 前缀（缺权限时报"缺 `ssm:GetParameter` / `s3:GetObject`"，不报"发布不存在"）；
- `docker` 存在（缺则提示先跑 `provision.sh`）；
- `env.config.json` 已存在时，其 `environment` 必须等于入参（防止把 production 的身份套到 staging 主机上）。

### D4 判据

1. 一台宿主的实例 + 一个 releaseId，跑一次 `install-host.sh` 之后站点可服务；模板不再缺"第一半"。
2. 脚本零云厂商抽象：只出现框架既定通道的词汇（SSM 参数、S3 前缀、环境密钥），不出现 CloudFormation / Terraform。
3. 重跑幂等：第二次运行不重写 `env.config.json`、不重复装脚本内容、apply 是重放。
4. `host-scripts` 参数缺席、`releaseId` 不符或 `sha256` 不符时 fail-closed，报错指名原因（这是 ADR-101 D3 的 `host-generation` 在模板侧的唯一落点）。

## 边界（不是缺陷，是范围）

- **不覆盖脚本的后续升级**：`install-host.sh` 只负责第一份脚本；之后的换代由 apply 里的 `install_scripts_from_bundle` 负责（ADR-012 的镜像即分发通道），两者不重叠。
- **不替宿主决定实例形态**：不发 CFN / Terraform / UserData，不假设实例大小、网络、IAM 的具体写法。
- **不做迁移**：一个已经有 `bootstrap.sh` 的宿主（nightwatch）不需要切换到本脚本；等价即达标。

## 跨宿主 / 演进检验

| 维度 | 框架层（devbie / newbie-starter） | 宿主层（nightwatch 等） |
| --- | --- | --- |
| 入口脚本 | `deploy/host/install-host.sh` 的实现与自检 | 决定用 UserData / SSM / 手工触发一次 |
| 基础设施 | 不发 | 实例、IAM、安全组、DNS、证书 |
| 身份文件 | 只在缺席时写，永不覆盖 | 拥有 `env.config.json` 的全部取值 |
| 脚本来源 | `host-scripts` 参数 + S3 前缀（ADR-101 D3） | 写这条参数的角色（发布角色） |
| 通道 | SSM + S3 + 环境密钥 | 同一份（ADR-105 D4） |

## 影响

- **newbie-starter**：新增 `deploy/host/install-host.sh`；`README.md` 的"模板发什么"补一行；`ci.yml` 的 driver syntax 步骤覆盖它（`bash -n`）。
- **`@devbie/newbie-cli`**：`TEMPLATE_FILES` 增一条 `template-shipped-host-owned`（`deploy/host/install-host.sh`），需发版；`newbie create` 分发是整树复制，无需改分发逻辑（ADR-105 已核对）。
- **nightwatch**：不受影响（它已有 `bootstrap.sh`；本 ADR 只把等价物补进模板）。
- **文档**：`AGENTS.md` 的 framework 块补一行"宿主引导入口是模板一次性发放、宿主拥有"。

## 待办（按序）

1. 用户确认方案 C 与"不发基础设施"的边界（D2 / 边界节）。
2. `newbie-starter` 落地脚本与 README / CI 两处引用，`format:check` 与 `bash -n` 绿。
3. `@devbie/newbie-cli` 登记 ownership 并发版，模板锁到新版本，`check:template` 绿。
4. 自证 D4 的四条判据：一次性实例 + `ssm send-command` 跑通一次，产物（`scripts/` 内容、`env.config.json`、`deployed.json`）与 2026-12-24 手工补齐的结果逐项等价；清理后把取证写进本 ADR。

## 更新记录

- 2026-12-24 — 起草。起因是 ADR-105 全链路自证的收尾：驱动自证跑通，但"主机上先有 `scripts/` 与 `env.config.json`"这一步是手工补的，属于模板缺口而不是驱动缺陷。