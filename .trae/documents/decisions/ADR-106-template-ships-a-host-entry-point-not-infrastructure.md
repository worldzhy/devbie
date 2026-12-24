# ADR-106：模板发一份宿主引导入口，身份只有一个真源

状态：已采纳
日期：2026-12-24
关联：ADR-105（发布驱动进模板；本文补的是它自证暴露的缺口之一，并沿用 D9 的两个实例 tag）、ADR-009（模板文件归属四类）、ADR-096（`deploy/stack.yml` 是唯一发布来源）、ADR-098（发布契约是身份）、ADR-101（空白主机 + 一个 releaseId 即可服务）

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

三件影响方案选择的事实：

1. **通道里的脚本不是源码，是镜像里的副本**：apply 端的 host-scripts tarball 从 backend 镜像的 `/deploy/scripts/` 抽出后上传（`deploy.yml` 的「Publish the approved bundle」步）。所以种子不能走镜像——刚建好的主机可能没 docker，私有仓库还缺 registry 凭证（ADR-107）。S3 参数是唯一零依赖的种子。
2. **身份在仓库里已经有一份，但它是另一份东西**：`deploy/environments/<env>/env.config.json` 是 CI 生成、供渲染用的环境身份（`appName` / `siteDomain` / `acmeEmail` / `approvalRequired` / `activeGroups`）；主机上那份是主机身份（`region` / `secretId` / `appName` / `environment` / `approvalRequired`）。同名不同物，不能互相套用。
3. **主机身份的五个字段全都可以不看人**：`App` 与 `Environment` 两个 tag 已被 ADR-105 D9 强制；`secretId` 在模板里本来就是 `<app>/<env>/env` 这个形状（`deploy.yml` 头部注释与 README 都这么写）；`region` 在框架里早有 IMDS 兜底（`lib.sh` 的 `resolve_region`）；`approvalRequired` 只用于"收紧"，模板 CI 生成的渲染身份也恒为 `true`。

## 这条线划在哪：形状归框架，取值归宿主

"部署在 AWS 上"不是一个事实，而是三个不同归属的事实：

- **通道**（SSM 参数、S3 前缀、环境密钥、指标、registry 取 token）归框架，写死 AWS 实现：它决定所有宿主同构、可升级；抽象成 provider 只会退回"每个宿主写一遍 adapter"。
- **供给**（实例、IAM、安全组、DNS、证书、备份）归宿主：它编码组织策略（账号、网络、合规），模板给不出默认值。
- **身份的形状**（`App` / `Environment` 两个 tag、`secretId` 约定）由框架定：它是"apply 选机器"与"主机认身份"的共用契约。
- **身份的取值**（tag 打什么、IAM 授什么）归宿主：打 tag 与授 `ec2:DescribeTags` 都是供给动作。

判据是三句问话：换一个宿主（同云）要改吗？要改 → 取值 → 宿主。换一个云要改吗？要改的是形状 → 框架必须把它做成具名替换点（ADR-105 D4 已把镜像仓库列为此类），不假装中立。漂移了要回流吗？通道漂移必须回流，供给漂移不必。

不做云中立抽象的理由是成本曲线：没有第二个 provider 时，抽象只换来"每个宿主写一遍 adapter"，把 ADR-101 消灭掉的重复请回来。判据是**换云成本是否为常数**——改几张表算可替换，要改几十个调用点就只是假设。

## 候选方案

| 方案 | 内容 | 结论 |
| --- | --- | --- |
| A 只写清单 | 在模板 README 写"手工把 scripts 与 env.config.json 落到位" | 不采纳：等于把 ADR-101 要消灭的人工步骤写成文档，且每个新宿主都要重新推导一次（自证时就推导了一次） |
| B 模板发 AWS 参考实现 | 一份最小 CFN + UserData（不带 DNS/备份/告警） | 不采纳：模板目前不含任何**云资源创建**词汇，但通道调用是 AWS 写死的（SSM 参数、S3 前缀、环境密钥、ECR 取 token）。发 CFN 越的是另一条线——把"实例怎么来"收进模板；而实例、IAM、DNS 是宿主决策，模板给不出默认值（切法见下一节） |
| C 模板发主机侧入口脚本，身份从调用方传参 | `install-host.sh <env> --app … --region … --secret-id …` | 不采纳为最终形态：参数一多，"UserData 末尾一行"就变成五行；身份写进 UserData 还会踩 `provision.sh` 已记下的坑——UserData 一改就换实例 |
| D 模板发主机侧入口脚本，身份从实例 tag 来 | 发 `deploy/host/install-host.sh`：零参数，从 `App` / `Environment` tag 取身份，取回 host-scripts、校验哈希、落 `env.config.json`、`exec deploy.sh --apply` | **采纳** |
| E apply 端自举 | apply 作业发现主机没有 `scripts/` 时，先从 backend 镜像 `docker cp` 出脚本经 SSM 装上去再 apply | 不采纳（保留为 D 的退化路径）：身份能从 tag 推之后这条路技术上可行，但它把写盘塞进"已批准的 apply"，违反 ADR-098 D3 的动词划分，且引导逻辑只在"主机缺脚本"时才触发，等于把它藏进发布路径 |
| F 把引导内联回 UserData | 宿主在自己那份 UserData 里内联 1–4 步 | 不采纳为模板形态：模板不发 UserData（ADR-009）；但这是宿主侧的合法用法（见 D3 第一行） |
| G 把引导并进 `provision.sh` | 不新增文件，provision 时顺手装脚本 | 不采纳：provision 发生在任何 release 之前，而引导要读 `host-scripts` 参数里的 releaseId；且 `provision.sh` 是 byte-identical 的框架文件，引导要跟随宿主身份 |
| H 只发"快速开始"文档 | 文档 + 手工命令 | 不采纳：文档不能执行，自检与 fail-closed 都需要代码 |

## 决策

采用**方案 D**：模板新增一个宿主入口脚本，只做"把框架已经存在的东西落到主机上"这一件事，**不创建任何基础设施**。

### D1 身份只有一个真源：实例 tag

`env.config.json` 的五个字段没有一个是新的输入：

| 字段 | 来源 |
| --- | --- |
| `appName` | tag `App`（ADR-105 D9 已强制） |
| `environment` | tag `Environment`（同上） |
| `secretId` | 约定 `<appName>/<environment>/env`（README 与 `deploy.yml` 注释里的既有示例形状） |
| `region` | IMDS `placement/region`（`resolve_region` 已用同一路径） |
| `approvalRequired` | `true`（只用于收紧；模板 CI 生成的渲染身份恒为 `true`，bundle 只能更严） |

`secretId` 是这里唯一新引入的约定：apply 作业今天从 `vars.SECRET_ID_STAGING` / `SECRET_ID_PRODUCTION` 取它，一个宿主完全可以把密钥叫成别的名字。不按约定的宿主预写一份 `env.config.json` 即可——收敛的代价只落在"想偏离约定的人"身上，且不需要新增 flag。

这条选择解决的是**同一事实的两个消费者不一致**：apply 作业按 tag 选机器（ADR-105 D9），主机自己按文件认身份。两者分家时，一台 tag 写 `staging` 而文件写 `production` 的机器会被 staging 的发布命中、然后按 production 的身份去读密钥。收敛到 tag 之后，脚本自己写的那份不可能与 tag 分叉，剩下的分叉只可能来自宿主预写的文件——D4 的交叉校验只守这一处。

覆盖方式是**文件已存在即不重写**：宿主想把身份写成别的取值（例如复用一枚不按约定的 secret），自己预写一份 `env.config.json` 即可——不需要为此加 flag。

### D2 `deploy/host/install-host.sh` 零参数，只做四步

脚本由 apply 作业经 SSM 投递（D3），因此它运行时 `host-scripts` 参数必然已存在。

1. 读身份（D1），自检（D4）；
2. 读 `/<appName>/<environment>/host-scripts` 参数（ADR-101 D3 的形状：`{releaseId, s3Key, sha256}`），从 `s3://<RELEASE_BUCKET>/host-scripts/<releaseId>.tar.gz` 取回并校验 `sha256`（不符即拒绝）；
3. 解包到 `$INSTALL_ROOT/scripts`，`chmod 0755`；`$INSTALL_ROOT/env.config.json` 缺席时按 D1 写一份；
4. `exec $INSTALL_ROOT/scripts/deploy.sh --apply <releaseId>`。

第 2–3 步与 `deploy/scripts/lib.sh` 的 `install_scripts_from_channel` 是同一份参数契约、同一套校验。字节不同是有意的：那段代码只能在一个已经有 `lib.sh` 的主机上跑，而引导脚本必须在"主机上什么脚本都没有"时跑。判据是两者对同一条参数的校验口径一致（`releaseId` 相等、`sha256` 相符、缺参 fail-closed），不是把代码抽成一份——抽出来就要把 `lib.sh` 一起引导上机，回到起点。

不做的事（明确写进脚本头部）：

- 不建实例、不写 IAM、不配 DNS/证书、不装 docker（docker 是 `provision.sh` 的事，两者可各自跑一次）；
- 不自己挑版本：`releaseId` 与脚本字节都来自发布角色写的那条参数，与 ADR-101 D3 的信任边界一致；
- 不引入新通道：读的仍是 SSM 参数 + S3 前缀 + 环境密钥，与 `lib.sh` 的通道同源（ADR-105 D4）。

### D3 触发只有一个：apply 作业投递，阻塞用的守卫因此消失

不是"宿主在 apply 之前触发引导"，而是**apply 作业把引导脚本本身作为 SSM 载荷发下去**：

```
ssm send-command --targets "Key=tag:Environment…" "Key=tag:App…" \
  --parameters commands=file://deploy/host/install-host.sh
```

原因是时序而不是偏好：`host-scripts` 参数只在该作业内、批准之后才写（`deploy.yml` 的「Publish the approved bundle」步）。任何宿主侧触发者（UserData 开机、运维手工）都**早于**参数存在，virgin host 上必然读到空；而批准之后到 apply 之间没有人会再回头重跑一次。作业内投递是唯一"参数已存在"的时刻。

这样 `no `__INSTALL_ROOT__/scripts/deploy.sh` on the host; apply a release with `--apply` support first` 这条守卫就没有存在必要了：它的作用被引导脚本接管——脚本在，就跑；脚本不在，就先装再跑。apply 期间写脚本也不是新类别：`deploy.sh` 每次 apply 都会用 `install_scripts_from_bundle` 刷新 `scripts/`，生成代际不匹配时还会用 `install_scripts_from_channel` 覆盖并 re-exec。

三条手动路径退为**破窗**，不再承担首次落地：

- `aws ssm send-command --parameters commands=file://…`——主机已存在、SSM 可达，但流水线不可用；
- 登录主机 `scp` 后手工跑一次——只有一台、且人已经在机器上；
- UserData 内联（宿主自己的 CFN/Terraform）——宿主希望机器起来即自愈。`provision.sh` 的既有判断是 UserData 一改就换实例，所以只放脚本字节、不放身份。

零参数让"投递一次"就够，也让这三条不需要记参数。nightwatch 的 `bootstrap.sh` 与此等价（它把职责直接内联在 UserData 里），不要求它改用本脚本。

### D4 前置条件写在脚本里，不写在手册里

脚本启动即自检，缺一样就指名报错，而不是让 `docker compose pull` 或 `ssm` 自己失败：

- 两个 tag 都能读到（缺时报"实例缺 `App` / `Environment` tag"，并指出 ADR-105 D9 为什么要求它们）；
- 实例角色能 `ec2:DescribeTags`、读该 SSM 参数与该 S3 前缀（缺权限时报具体 action，不报"发布不存在"）；
- `region` 能从 IMDS 解析；
- `INSTALL_ROOT` 定为 `/opt/<appName>`（与 `deploy.yml` 的 `INSTALL_ROOT: /opt/${{ vars.APP_NAME }}` 同一约定；脚本独立运行，不继承 `lib.sh` 的推导）；
- `docker` 存在（缺则提示先跑 `provision.sh`）；
- `env.config.json` 已存在时，其 `environment` 必须等于 `Environment` tag（预写文件的宿主也要满足这条交叉校验）。

### D5 判据

1. 一台带两个 tag 的 virgin 实例上，一次批准后的 apply 即可让站点可服务（引导在作业内投递）；模板不再缺"第一半"。
2. 身份零输入：脚本不接受任何参数，`env.config.json` 的五个字段全部来自 tag / 约定 / IMDS / 常量。
3. 脚本零**资源创建**词汇：不出现 CloudFormation / Terraform；读 tag 是读身份，不是建资源。
4. 重跑幂等：第二次运行不重写 `env.config.json`、不重复装脚本内容、apply 是重放。
5. `host-scripts` 参数缺席、`releaseId` 不符或 `sha256` 不符时 fail-closed，报错指名原因（这是 ADR-101 D3 的 `host-generation` 在模板侧的唯一落点）。

## 边界（不是缺陷，是范围）

- **不覆盖脚本的后续升级**：`install-host.sh` 只负责第一份脚本；之后的换代由 apply 里的 `install_scripts_from_bundle` 负责（ADR-012 的镜像即分发通道），两者不重叠。
- **不替宿主决定实例形态**：不发 CFN / Terraform / UserData，不假设实例大小、网络、IAM 的具体写法；只新增一条最小权限要求（`ec2:DescribeTags`）。
- **不做迁移**：一个已经有 `bootstrap.sh` 的宿主（nightwatch）不需要切换到本脚本；等价即达标。
- **两份 `env.config.json` 不合并**：仓库里那份是渲染身份（CI 生成、随发布演进），主机上这份是主机身份（写一次、永不重写）。同名不同物，本 ADR 不把两者统一命名，因为改名的动作面在 compose 渲染与 README，与本缺口无关。

## 跨宿主 / 演进检验

| 维度 | 框架层（devbie / newbie-starter） | 宿主层（nightwatch 等） |
| --- | --- | --- |
| 入口脚本 | `deploy/host/install-host.sh` 的实现与自检 | 决定用 UserData / SSM / 手工触发一次 |
| 身份来源 | 实例 tag + 约定 + IMDS（零参数） | 给自己的实例打 `App` / `Environment`（ADR-105 D9 已要求） |
| 基础设施 | 不发 | 实例、IAM、安全组、DNS、证书 |
| 身份文件 | 只在缺席时写，永不覆盖 | 拥有 `env.config.json` 的全部取值，可预写覆盖 |
| 脚本来源 | `host-scripts` 参数 + S3 前缀（ADR-101 D3） | 写这条参数的角色（发布角色） |
| 通道 | SSM + S3 + 环境密钥 | 同一份（ADR-105 D4） |

## 影响

- **newbie-starter**：新增 `deploy/host/install-host.sh`；`deploy.yml` 把 `no __INSTALL_ROOT__/scripts/deploy.sh …` 那条守卫换成"投递引导脚本"（D3），两阶段审批与 SSM 目标谓词不变；`README.md` 的"模板发什么"补一行，并把"操作者写 `env.config.json`"改为"引导脚本按 tag 写一次，宿主可预写覆盖"；`ci.yml` 的 driver syntax 步骤覆盖它（`bash -n`）。
- **宿主的 IAM**：实例角色补 `ec2:DescribeTags`（读身份），这是宿主侧的取值，模板不发 IAM（ADR-009）。
- **框架文件的注释要同步**：`deploy/scripts/lib.sh` 头部把 `env.config.json` 描述为"written once by the operator"，`deploy/scripts/provision.sh` 的首启 runbook 也这么写——写入者变成引导脚本后，这两处必须改口，否则代码注释与事实相反。
- **`@devbie/newbie-cli`**：`TEMPLATE_FILES` 增一条 `template-shipped-host-owned`（`deploy/host/install-host.sh`），需发版；`newbie create` 分发是整树复制，无需改分发逻辑（ADR-105 已核对）。
- **nightwatch**：不受影响（它已有 `bootstrap.sh`；本 ADR 只把等价物补进模板）。
- **文档**：`AGENTS.md` 的 framework 块补一行"宿主引导入口是模板一次性发放、宿主拥有"。

## 待办（按序）

1. ~~用户确认方案 D、"身份只从 tag 来"、"触发在 apply 作业内"与"不发基础设施"的边界。~~（2026-12-24 已采纳）
2. ~~`newbie-starter` 落地脚本、`deploy.yml` 的守卫替换、README 两处、`lib.sh` / `provision.sh` 的注释改口、`ci.yml` 语法门，`format:check` 与 `bash -n` 绿。~~（2026-12-24 完成，见「落地记录」）
3. ~~`@devbie/newbie-cli` 登记 ownership 并发版，模板锁到新版本，`check:template` 绿。~~（2026-12-24 完成：CLI 1.37.0，受管文件 37 → 38）
4. ~~自证 D5 的五条：virgin 实例上走一次真实批准后的 apply（不先手工铺脚本），产物（`scripts/` 内容、`env.config.json`、`deployed.json`）与 2026-12-24 手工补齐的结果逐项等价；再验一次"预写文件不被覆盖"与"tag 与文件冲突时拒绝"；清理后把取证写进本 ADR。~~（2026-12-24 完成，见「取证」）

## 落地记录（2026-12-24）

- **`newbie-starter`**：新增 `deploy/host/install-host.sh`（零参数、身份取 `App` / `Environment` tag、五条自检、`env.config.json` 缺席才写、`exec deploy.sh --apply`）；`deploy.yml` 删掉 `no __INSTALL_ROOT__/scripts/deploy.sh` 守卫，改为 `actions/checkout` + 把该脚本作为 SSM 载荷投递（两个审批变量以 `export` 前置，投递字节与仓库文件一致）；`README.md` 补「宿主入口」类目与一段引导说明；`lib.sh` / `provision.sh` 的 `env.config.json` 注释改口为"引导脚本写一次、宿主可预写"；`ci.yml` 增 `Host entry script syntax` 步骤（`deploy/host/*.sh` 与 `deploy/scripts/*.sh` 全部 `bash -n`）；`AGENTS.md` 框架块补一条宿主入口归属。
- **`@devbie/newbie-cli` 1.37.0**：`TEMPLATE_FILES` 增 `deploy/host/install-host.sh`（`template-shipped-host-owned`），受管文件 37 → 38、host-owned 21 → 22，测试断言同步；干净重建后 277 测试全绿、`prettier --check` 与 `npm audit`（0 漏洞）通过后发布。newbie-starter 锁升 `^1.37.0`，`check:template` → `✓ Ownership registry is complete for every template file.`。
- **验证证据**：starter 侧 `prettier --check .` 绿；`test:deploy` 四个用例全绿（新增 `registry-login.test.sh` 19 条断言）；CI 的 driver 语法门在本地产出 `24 run block(s) parse as bash`（1.36.0 时 23 个）。
- **补记（同日，随 ADR-107 自证）**：`install-host.sh` 的自检项从 ADR-107 初版的"半个键对"改为"`DOCKER_AUTH_CONFIG` 必须是 JSON 对象"（键对形态已在 ADR-107 补记中删除）。

## 取证

2026-12-24，真实全链路（临时 AWS 资源 + `newbie-starter` 的 staging environment，跑完已清理）。资源形状：CFN 栈 `bdrill-20261224`（VPC `10.99.0.0/16` + 公网子网 + no-inbound SG、AL2023 `t3.medium` 实例 `i-0e4090534f5a6a350`、tag `App=bdrill` + `Environment=staging`、实例角色 `bdrill-instance` 带 `AmazonSSMManagedInstanceCore` + `ec2:DescribeTags` + `ssm:GetParameter` on `/bdrill/staging/host-scripts` + `s3:GetObject` + `secretsmanager:GetSecretValue` + CloudWatch agent 三项）、S3 `bdrill-20261224-release`、密钥 `bdrill/staging/env`、CI 角色 `bdrill-ci`（OIDC `sub` = `repo:worldzhy/newbie-starter:environment:staging`）。

**同批顺带闭合了 ADR-107**：仓库临时切 private、GHCR 包临时 Private，取证见该 ADR「取证」；下文的主机同时是 ADR-107 正路径的那台机器。

- **virgin 状态（判据 1 的前提）**：主机只跑过模板的 `provision.sh`（从 S3 取到 `/opt/bdrill/scripts/provision.sh` 后执行），此后 `/opt/bdrill` 下只有 `data/` 与 `scripts/provision.sh`；`env.config.json` **ABSENT**、`scripts/deploy.sh` **ABSENT**，docker 已就绪。没有手工铺任何框架脚本。
- **批准前什么都没发生**：run 的 apply job 停在 environment 门时，SSM 无任何 `/bdrill/*` 参数、S3 只有 `provision.sh`（`host-scripts/` 与 `releases/` 均未出现）。批准（`worldzhy` 在 UI 点 Approve）后 90 秒内 apply `Success`。
- **一次真实批准后的 apply 即让站点可服务（判据 1）**：release `c1a7909b3cfde5adae5961359e0d892d09a768cf11ad02ced37256faae9bf3fb`（变化清单 10 项，`coverage.baseline=none`、`approvalRequired=true`）。主机侧按序出现：

  ```
  [install-host] installed host-scripts/c1a7909b….tar.gz at /opt/bdrill/scripts for release c1a7909b…
  [install-host] wrote /opt/bdrill/env.config.json from tags App=bdrill Environment=staging
  [install-host] handing over to /opt/bdrill/scripts/deploy.sh --apply c1a7909b…
  readiness gate passed: backend caddy db-seed postgres postgres-migrate
  ```

  产物：`scripts/` 四件（`backup.sh` / `deploy.sh` / `lib.sh` / `provision.sh`）、`env.config.json`（`region=us-east-1`、`secretId=bdrill/staging/env`、`appName=bdrill`、`environment=staging`、`approvalRequired=true`）、`deployed.json`（五个服务的容器与 digest 引用）、`events.jsonl`（`kind=apply`、`approval.by=worldzhy`、`approval.ref=<run url>`）；三个常驻容器 `Up (healthy)`、两个 one-shot 退出 0、边缘对 `http://127.0.0.1/` 答 `308`。
- **身份零输入（判据 2）**：投递的载荷只有两个 `export`（批准人与批准链接）+ 仓库里那份脚本原文，脚本自身零参数；`env.config.json` 五个字段全部来自 tag / 约定 / IMDS / 常量。
- **零资源创建词汇（判据 3）**：`grep -inE 'cloudformation|terraform|create-stack|run-instances' deploy/host/install-host.sh` 无命中（185 行脚本）。
- **重跑幂等（判据 4）**：同一份载荷再投一次 → `keeping the existing /opt/bdrill/env.config.json`；`env.config.json` 的 sha256 `5cddd34f…` 与 mtime `2026-12-24 06:08:10.770034905` 均未变；`scripts/*.sh` 四个 sha256 不变（同一 tarball 原地覆盖）；`deploy summary` 为 `kind=replay`、`recreated=[]`、`no service changes`。
- **预写文件不被覆盖（判据 4 / D1 覆盖机制）**：宿主预写一份单行 `env.config.json`（含额外 `owner` 字段，sha256 `de409d9e…`）→ 重跑：`keeping the existing …`，该文件逐字节不变，apply 仍成功（读取方忽略未知字段）。
- **tag 与文件冲突时拒绝（D4）**：把 `env.config.json` 预写成 `environment=production` → 重跑直接拒绝，且未装脚本、未 apply：

  ```
  ERROR: /opt/bdrill/env.config.json says environment 'production' but this instance is tagged Environment=staging; refusing to run a host with two identities (ADR-106 D4)
  ```

- **fail-closed 三例（判据 5）**：参数缺席 → `could not read /bdrill/staging/host-scripts … AWS said: ParameterNotFound`；`sha256` 不符 → `host-scripts/….tar.gz hashes to 6d977f0c…, but /bdrill/staging/host-scripts claims 000…0; refusing to run scripts nobody authorized (ADR-101 D3)`；把记录里的 `releaseId` 换成没有发布的 `aaaa…` → 脚本照装，`deploy.sh --apply aaaa…` 在拉 bundle 时 `could not fetch members.json of release aaaa… from s3://bdrill-20261224-release/releases/aaaa…/; the stack is untouched`。
- **清理**：CFN 栈 `DELETE_COMPLETE`、空桶删除、密钥与两条 SSM 参数删除、`Project=bdrill-20261224` tag sweep 无残余、GitHub 侧 vars / secret / environment 归零、仓库可见性恢复 public；同区 nightwatch 的 prod / staging 主机全程未动。

## 更新记录

- 2026-12-24 — 起草。起因是 ADR-105 全链路自证的收尾：驱动自证跑通，但"主机上先有 `scripts/` 与 `env.config.json`"这一步是手工补的，属于模板缺口而不是驱动缺陷。
- 2026-12-24 — 细化：身份改为只从实例 tag（`App` / `Environment`）来，脚本零参数；`secretId` 走既有约定、`region` 走 IMDS、`approvalRequired` 恒为 `true`。原稿写"输入 `<environment>`"，与"要写五个字段"对不上，这一版把输入收敛成一个真源，`env.config.json` 的存在本身成为唯一覆盖机制。
- 2026-12-24 — 触发收敛：由"宿主在 apply 之前触发"改为"apply 作业把引导脚本作为 SSM 载荷投递"，`no scripts/deploy.sh` 的守卫随之删除。原稿的触发时序不成立——`host-scripts` 参数只在该作业内、批准之后才写，宿主侧的任何触发者都早于它，virgin host 的第一次 apply 必然失败。三条手动路径降为破窗。
- 2026-12-24 — 补一节「这条线划在哪」：AWS 事实按"形状归框架、取值归宿主"切，修正原稿"模板零云厂商词汇"的错误说法（通道调用本来就写死 AWS，不中立的是**资源创建**）。
- 2026-12-24 — 采纳。用户确认方案 D 与四条边界：身份只从实例 tag 来（零参数）、触发在 apply 作业内投递、不发任何基础设施、`env.config.json` 已存在即不重写。落地按「待办」第 2 项起执行。
- 2026-12-24 — 落地（待办 2–3）：模板脚本、驱动守卫替换、README/注释/语法门全部完成，`@devbie/newbie-cli` 1.37.0 登记该文件并发布；细节与证据见「落地记录」。自证（待办 4）未做。