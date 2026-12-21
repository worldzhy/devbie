# ADR-096: 部署发布的终极形态——单表声明、CI 渲染、方案执行与首发口径

状态：已采纳（2026-12-20 用户拍板 D1–D6 与首发口径）；D6 的四种拒绝（只保留"批准缺失"）、D9 阶段 3 的"无参收敛落盘"、D11 由 ADR-098 取代（2026-12-21），D1 的"两个顶层键"由 ADR-099 扩为三个（2026-12-21，新增 `runtimeImages:`），D1–D4、D7、D8、D10 继续生效
日期：2026-12-20
关联：论证过程与逐条取证见 `.trae/documents/designs/deploy-release-target-form-design.md`
Supersedes: ADR-090（全文）、ADR-008 D1 的文件所有权编码、ADR-092 D3 的镜像键布局、ADR-093 D2 的 compose 文件形态
Extends: ADR-091（部署身份仍单一真源）、ADR-092 D1/D2（整栈收敛唯一动词、plan/report）、ADR-094（方案契约）、ADR-095（两段式审批）

## 背景

现状用一个事实回答了三个问题：**文件位置**既表示"这一行是什么"，又表示"谁能改"，还表示"属于哪个环境"。三份职责叠在同一处，导致五类可取证缺陷：

| 现象 | 取证 |
| --- | --- |
| 同一服务散落多处 | `backend` 同时在 `compose.framework.yml`（形状）、`compose.application.yml`（宿主侧）、`compose.datastores.yml`（只有 `depends_on`）；`frontend` 跨两个文件 |
| 依赖边被迫搬离定义处 | `compose.datastores.yml` 的 `backend: depends_on` 上方写着"compose 拒绝一个没有任何文件定义的 depends_on 目标" |
| 环境是第三套文件 | `compose.override.dev.yml` 重写 13 个服务（ADR-090） |
| 实际态只有四行有记录 | `deploy.config.json` 只有四个 `<service>ImageTag`；postgres、redis、mongo、clickhouse、caddy 的实际 digest 无真源，只能上机 `docker inspect` |
| 镜像引用被迫伪装成环境变量 | `.env.example` 是密钥完整性检查的声明真源，未落地的四个 PT 引擎镜像键声明后即阻塞整仓部署（2026-12-20 staging 首次打版实测） |

## 决策

### D1 一份声明：服务表 + 关系表

`deploy/stack.yml` 只有两个顶层键：`services:`（键是服务名，映射键天然禁止重复）与 `relations:`（`after`、网络、激活组归属之外的边）。属性按"是否随发布变化"分组：发布事实只有 `image`（完整 digest 引用）与 `migration`（`prisma` / `forward-sql` / `none`）；其余为形状事实，不进方案。

**列清单即白名单，声明里出现未知属性直接校验失败**，不设 raw compose 片段列。

### D2 两个维度

- `owner: framework | host`——唯一职责是"谁能改"。框架不拥有文件，只提交**行的变更补丁**（PR）。
- `environment`：`dev`、`staging`、`production`。环境身份（域名、审批要求、AWS 区域与实例标识、激活组清单）放在 `environments/<env>/env.config.json`。`dev` 不参与发布：不经过 plan/apply、不写 `deployed.json`、不写事件。
- 环境差异写在白名单列上，取值形如 `{ dev: …, staging: …, production: … }`，三个环境必须全给值；不设行内覆盖块，也不设独立环境表。

### D3 激活组替代 profile

行的 `activationGroup`（至多一个）声明"我属于哪个可选组"，环境的 `activeGroups` 声明"我激活哪些组"；未归属或未激活的行不参与本次部署。compose 的 `profiles` 是外部系统标识符，只在渲染器内映射一次；声明层、脚本与文档不使用 `profile` 一词。

### D4 四个事实，四个家

| 事实 | 家 | 写者 |
| --- | --- | --- |
| 期望态 | 仓库 `deploy/stack.yml` | 人，经 PR |
| 实际态 | 实例 `deployed.json`（每行 digest + 上线时间 + planId + 环境） | 只有 `apply` |
| 变更方案 | 实例 `plans/<planId>.json`，内容寻址、不可变 | 只有 `plan` |
| 历史 | 实例 `events.jsonl` | 只有 `apply`；拒绝不写 |

`deploy.config.json` 一分为二：环境身份进 `env.config.json`，实际态进 `deployed.json`。备份只读环境身份，不再依赖实际态文件。

### D5 渲染在 CI，产物随发布包落地

`render` 在 CI 内执行，产物（compose、Caddyfile、各服务 env 键名清单）随发布包落地；实例不持有渲染器，只做三件事：读实际态、比差值、执行。判据是"被批准的产物必须与执行的产物字节一致"：现场渲染会让期望态同时依赖实例上的声明版本与渲染器版本，而实例侧若只能用 bash + jq，等于自己实现 YAML 解析器。渲染必须确定性（键排序、无时间戳），两次渲染字节一致。

### D6 三个动作，四种拒绝

`render` → `plan`（`planId = sha256(规范化 JSON)`）→ `apply <planId>`。没有第四个写入口；无参收敛只允许用于故障恢复，且产出的方案同样落盘。`apply` 必须拒绝：方案过期、重放已执行方案、当前状态与方案生成时不符、批准凭据缺失。`plan` 任一解析或查询失败即失败，不得降级为空方案。

### D7 env 判据

进 env 的充要条件是"必须由人在每个环境显式给出，且不随一次部署改变"。镜像引用（含上游镜像与 PT 引擎镜像）进行的 `image` 列；迁移方式进 `migration` 列；卷路径、限额、激活组进形状列。派生检查：方案里的 `env[]` == 声明键集与各服务 env 面之交集，多一个少一个都失败，不设"可选键"。

### D8 one-shot 是完整行

`postgres-migrate`、`clickhouse-migrate`、`db-seed` 与长驻行同一套列，不引入行类型字段；"一次性"由 `restart: "no"` 与关系表的完成条件表达；`db-seed` 归 `seed` 激活组，仅 staging 激活。判据：方案按服务计算，不成为行的运行单元无法被批准、回滚与归因。

### D9 三阶段交付与首发口径

| 阶段 | 内容 | 验收 |
| --- | --- | --- |
| 1 表化 | 声明、schema、CI 渲染、plan/apply、deployed/events、七条不变量；渲染产物先在重建后的空实例上用手工 `docker compose up` 验证栈起得来 | 不变量与四种拒绝各有测试；渲染幂等；每环境产物过 `docker compose config`；产物与声明同一 PR；apply 幂等 |
| 2 首发 | 拆毁环境栈（`delete-stack` → `create-stack`）、新实例空机自举、plan/apply 一次全量收敛 | `deployed.json` 覆盖全部行；事件日志有且仅有一条首发记录；站点与健康检查正常；`/opt/<app>` 无旧文件 |
| 3 补齐 | 按行回滚、故障恢复路径、文档五桶 | 按行回滚由旧方案该行 `from` 生成新方案；无参收敛落盘并写事件 |

**首发口径**：当前无生产数据，所有资源可销毁重建。首发**拆毁环境栈**——`delete-stack` 再 `create-stack`（不是 `update-stack`），新实例空机自举后按新模型全量收敛，不保留并存版本、不需要首发时的回滚保证；`deployed.json` 的首份内容由首次收敛写入，不依赖任何预先存在的基准；首发失败即重建重来。

**拆毁范围**：`deploy/aws/environment.yml` 的每个环境栈（staging、production）各拆一次，两者结构相同，流程相同，staging 先拆作为演练、production 沿用同一流程。`deploy/aws/shared.yml` **不拆毁**：CI 的 OIDC provider 与 deploy role、四个 ECR 仓都在该栈内，拆掉会同时失去"重建所需的身份"和"首次自举要拉的镜像"，形成自举循环；它由人工凭据创建，从不由流水线管理，也不持有需要清空的运行时状态。

拆毁带来的三条人工代价随首发流程一并执行，不作为留栈的理由：SNS 邮件订阅需重新确认（不确认则告警静默）、EIP 换新（A 记录随 `!Ref` 自动更新，TTL 300）、旧根卷 `DeleteOnTermination: false` 留下的孤儿卷需手动删除。

### D10 不变量

每个服务只出现一次；每行有 `owner` 且至多属于一个激活组；每行有 `image` 来源；长驻行必须有 `healthcheck`、one-shot 行不得有 `restart`；关系表的每条边指向存在的行且完成条件只挂在 one-shot 上；环境维度只出现在白名单列且三环境全给值；声明 env 键集等于密钥键集与各服务 env 面之交集。

### D11 差异由 CI 计算，实例按方案执行并记账

一句话：**"这次该改成什么样"这个判断在 CI 里做出，并写成一份改了哪些行的方案；实例拿到的就是这份已批准的方案，它只做三件事——照着改容器、把改完的结果记进 `deployed.json` 与 `events.jsonl`、发现方案不合法就拒绝。**

一次发布的顺序：

1. 人改 `deploy/stack.yml` → PR 合入 dev。
2. CI 构建镜像拿到 digest，用 `@devbie/deploy-stack` 渲染出三份产物（compose、Caddyfile、各服务 env 键清单）。
3. CI 通过 SSM 让实例跑只读的 `deploy.sh --observe`，取回实际态（每行现在的镜像 digest、配置哈希、迁移状态、secret 键集），这一步不改任何东西。
4. CI 拿期望态与实际态算出**方案**——哪些行要重建、镜像从哪个 digest 换到哪个、需要哪些 env 键——写成 `plans/<planId>.json`，`planId` 是方案内容的 sha256。
5. 人看方案并批准。
6. CI 把方案连同渲染产物一起下发到实例（随发布包或 S3，超过 SSM 参数上限即失败，不降级）。
7. 实例执行 `deploy.sh --apply <planId>`：核对方案未过期、未被执行过、当前实际态与方案生成时一致、批准凭据存在，然后 `docker compose up -d`，把新的实际态写进 `deployed.json`，往 `events.jsonl` 追加一条。

与 D4 的关系：`plans/<planId>.json` 的家仍在实例、唯一写者仍是 `plan` 这一个动作——只是这个动作由 CI 执行、产物下发过去，而不是实例本地生成。`apply` 的"当前状态与方案生成时不符就拒绝"必须在实例上判，因为从批准到执行之间实际态可能已经变了。

被判据否掉的是"实例自己算方案"：实例只有 bash 与 jq，要算差异就得自带渲染器与 YAML 解析器（D5 已否）；更要紧的是，那样一来"被批准的产物"与"被执行的产物"不是同一份字节，批准就成了形式。

## 被否方案

| 方案 | 否决理由 |
| --- | --- |
| 维持多文件分层 | 文件位置同时承担三份职责；有效取值要心算合并顺序；被上层覆盖的改动在 diff 里不可见 |
| 把镜像键声明为可选 | 门禁从"缺即失败"退化为建议 |
| 把 dev 做成独立 overlay 文件 | 同一行两个家，环境差异无法机械列举 |
| 用 TypeScript 写声明 | 声明与方案要在 CI 与实例间流转，类型保证由 schema 在 CI 侧完成 |
| 一次性行用 `kind: job` 行类型 | 分支 schema 给非法状态留位置；把"一次性"从取值提升成类型 |
| 迁移藏进主服务行 | 迁移容器有独立的失败、日志与重建范围，方案无法指向它 |
| 行内 `byEnvironment` 覆盖块或独立环境表 | 重新引入 override，同一属性两个家 |
| raw compose 片段（`extra` 列） | 全表唯一不被 schema 校验的格子，拼错键不报错 |
| 渲染器跑在实例 | 期望态同时依赖声明版本与渲染器版本；bash + jq 等于自研 YAML 解析器 |
| 实例上现场算方案（`deploy.sh --plan`） | 与上一条同因，且会拆开"被批准的字节"与"被执行的字节"：批准的是方案文件，执行的是现场重算的结果，二者可以不同（D11） |
| 用"补实际态记录"当表化前置基准 | 首发即首次收敛，为不存在的基准增设阶段是虚设 |

## Cross-host check

| 维度 | 契约 / 框架层（devbie + newbie-starter） | 宿主层（nightwatch-backend / frontend） |
| --- | --- | --- |
| 声明 schema | `stack.schema.json`：列白名单、维度列白名单、`owner` 与 `activationGroup` 枚举 | 只提供行内容与 owner=host 的行 |
| 渲染器与校验 | 渲染器、确定性约束、`docker compose config` 断言、不变量检查 | 不持有渲染器；渲染产物随发布包落地 |
| 方案与执行 | `plan`/`apply` 契约、四种拒绝、`plans/`、`deployed.json`、`events.jsonl` 的格式与唯一写者 | 只提供批准凭据与镜像 digest |
| 身份 | 环境身份字段定义（ADR-091 命名真源不变） | `environments/<env>/env.config.json` 取值 |
| 镜像来源 | 自建镜像由 CI 产出 digest；上游镜像解析后写同一列 | 上游镜像与引擎镜像的选择 |
| 迁移 | `migration` 列语义、有迁移必须人工批准 | Prisma 迁移目录、ClickHouse 前向 SQL |
| 可移植性 | 任意宿主填自己的行与激活组即可装配 | 行集合、激活组集合是宿主事实 |

## 与既有 ADR 的关系

| ADR | 关系 |
| --- | --- |
| ADR-008 | D1 的文件所有权编码由本 ADR 的行 `owner` 列取代；分层依据已由 ADR-093 取代，不重复处理 |
| ADR-090 | 全文被取代：dev 由覆盖层文件改为环境维度取值 |
| ADR-091 | 继续生效：部署身份仍单一命名真源，只是落位到 `env.config.json` |
| ADR-092 | D1（整栈收敛唯一动词）、D2（plan/report）继续生效；D3 的 `<service>ImageTag` 键布局由行级 `image` 取代 |
| ADR-093 | D1/D3/D4/D5 继续生效；D2 的"一个 compose 文件、四段同构"由本 ADR 的行表取代 |
| ADR-094 | 方案契约继续生效并被扩展：方案增加渲染产物摘要，`images[]` 覆盖全部行 |
| ADR-095 | 继续生效：审批仍是两段式派发，不由本 ADR 改变 |

## 影响

- **newbie-starter**：新增 `deploy/stack.yml` 与 `deploy/stack.schema.json`、CI 渲染步骤、渲染产物随发布包落地、`plan`/`apply` 增加渲染产物摘要校验、`.env.example` 移除四个引擎键。
- **nightwatch-backend / frontend**：声明行迁入 `stack.yml`、环境身份迁入 `env.config.json`、删除 `deploy.config.json` 的镜像键、首发按新模型重建。
- **devbie**：本文档与 design 记录；发布两段式 runbook 更新（看方案、批准、首发重建）。

**声明文件的分发语义（2026-12-21 用户拍板）**：`deploy/stack.yml` 采用 `template-shipped-host-owned`——`newbie create` 首装一份**完整可部署**的声明，克隆新仓即可直接部署，之后文件归宿主所有；框架对行的改动仍按 D2 走 PR 补丁，不经模板同步。`deploy/stack.schema.json` 是列契约，采用 `framework-whole-file`，各宿主保持字节一致，否则同一份声明在不同宿主上有不同的合法性。此选择不改变 D2 的"框架不拥有文件"，只是明确"框架不拥有"不等于"框架不提供"。

## 不做

- 不改 ADR-091 的命名真源、ADR-094 的方案字段语义、ADR-095 的派发形态。
- 不做按行回滚的 UI，不做方案的跨环境比较工具（阶段 3 只交付命令行能力）。
- 不为旧 `deploy.config.json` 提供兼容读写；部署产物可重建，不设迁移层。

## 更新记录（2026-12-20）：实施前提改为纯从零

用户拍板：实施按"从零开始"推进，**不继承任何现有实例状态，不处理任何遗留**。据此调整 D9，D1–D8 与 D10 不变：

- **阶段 0「恢复通道」取消**。它存在的唯一理由是"现有生产部署通道被四个引擎镜像键拦着"，属遗留问题；现在改为在首发时按新声明的 env 面**整体重写密钥集**，四个键随旧键集一起消失，不做增删式迁移。
- **阶段改为三步**：① 表化（渲染产物先重建后的空实例上用手工 `docker compose up` 验证，再接入 plan/apply）→ ② 首发（拆毁环境栈、新实例自举后 plan/apply 全量收敛）→ ③ 补齐（按行回滚、故障恢复、文档五桶）。
- **数据不迁移**：PostgreSQL 首发 `migrate deploy` 建空库；ClickHouse 重建库、按前向 SQL 从零执行；不写 backfill、不做双写。
- **实例状态全部丢弃**：`/opt/<app>` 下既有 compose、`deploy.config.json`、`release-notes/`、`deploy-events.jsonl` 与数据卷。
- **环境栈拆毁重建、账号级单例栈不动**（2026-12-20 用户拍板）：`environment.yml` 的 staging 与 production 两个栈各做一次 `delete-stack` → `create-stack`，EC2 实例随之新建、空机自举；`shared.yml` 不拆毁，理由是自举循环（CI 身份与 ECR 镜像都在该栈内）而非"省事"。
- **不写任何兼容分支**：旧 `.env.example` 引擎键、`deploy.config.json` 读写、dev 覆盖层文件一律删除，不做双读双写。

## 更新记录（2026-12-21）：关系表的编码定为边表

用户拍板：`relations:` 的每条边写 `{ from, to, when }`，`from` 等待 `to` 的 `when`（`started` / `healthy` / `completed`）。D1 中"行间关系"的措辞由 `after` 改读为这条边的表达——`when: completed` 即 D8 所说的完成条件，方位不反转（`from` 依赖 `to`）。理由：同一份声明里行间关系只有一种住法，边表把"谁等谁、等什么"压在一行里，网络连接与激活组之外的边将来按同一形状扩展，不必在服务行里再开一个 `after` 键。D1–D10 的其余内容不变；newbie-starter 的 `deploy/stack.yml` 与 `deploy/stack.schema.json` 已按此编码，并为每行补上 `owner`。
## 更新记录（2026-12-21）：表的边界、同一键一个取值、one-shot 的命名

宿主侧表化（nightwatch）落地时暴露三处需要写住的判据，D1–D10 不变：

- **表只装发布单元**。"一次容器起过就必须有行"约束的是 `up -d` 管理的整栈；由脚本按需起的工具容器（`clickhouse-backup`、扫描引擎容器）不进行——它们不参与发布、无法被方案批准或回滚，硬塞进行会让每次收敛都跑一次备份。工具容器由启动它的脚本直接 `docker run`，其镜像引用仍在环境身份或脚本里，不进 `image` 列。
- **一把键只有一个取值**。环境 secret 是"每环境一份键值"，因此两行声明同名键必然拿到同一个值。两个容器需要不同取值（API 3000 / UI 3001）时，该端口不是环境变量而是镜像的形状事实：`PORT` 两行都不声明——API 走框架默认 `int(env.PORT, 3000)`，UI 由镜像 `ENV PORT` 烘死，各自在行内注明理由。出现无处安放的同名键时再加"字面量取值"列，不让镜像默认值承担语义。
- **"哪些环境激活某组"是环境身份的事实，不是框架规则**。D8 原文"`db-seed` 仅 staging 激活"与 D3 的分工矛盾：行只说"属于哪个组"，环境身份说"激活哪些组"。nightwatch 的 production 同样激活 `seed`——自助注册只产出 `PENDING_APPROVAL`，没有首管账号就没有人能批准注册，production 会变成无人可管；种子本身幂等（已存在的 ADMIN 跳过、非 ADMIN 原位升级并清掉 `PENDING_APPROVAL`），每次发布重放无副作用；凭据为空时 seed 直接失败而不是静默跳过，于是"站点已在线但无人可管"这个状态不可表达——不想要首管的环境用"不激活该组"表达，而不是用空值表达。
- **one-shot 的名字按作用域取，不按引擎取**。`db-seed` 写 Postgres（角色、权限组、首管、自观测站点、应用模板）与 Mongo（frontend-monitor `systems` 文档）两处，所以叫 `db-seed` 而不叫 `postgres-seed`；`postgres-migrate`、`clickhouse-migrate` 各自只作用于一个引擎，名字才带引擎。判据看这一行写哪里，不看前缀整齐。

## 更新记录（2026-12-21）：方案由 CI 计算，实例按方案执行并记账

新增 D11，回答此前 D4/D6 与 ADR-097 D3 之间悬空的一问："谁在什么时候执行 `plan`"。

- **谁**：CI。`plan` 是发布流水线里的一个步骤（`newbie deploy-stack plan --observed <file>`），不是实例上的命令；实例上只有 `apply`。
- **实际态怎么来**：实例跑只读的 `deploy.sh --observe` 导出（镜像 digest、配置哈希、迁移状态、secret 键集），经 SSM 回传 CI；这一步不写任何东西。
- **方案怎么到实例**：随发布包或 S3 下发到 `plans/<planId>.json`，超限即失败，不降级、不现场重算。
- **为什么拒绝判在实例**：从批准到执行之间实际态可能变，只有执行方能看到当下状态；四条拒绝因此留在 `apply`。
- **D4 措辞澄清**：`plans/` 的家与唯一写者不变（`plan` 这个动作），改的只是执行地点。
- **对脚本的影响**：`deploy.sh` 提供 `--observe`（只读导出）与 `--apply <planId>`，不提供 `--plan`；`lib.sh` 的 compose 拼装与四层合并随之删除。

## 更新记录（2026-12-21）：doctor 的数据存储校验改读声明行

ADR-093 D5 让 `doctor` 校验宿主自有的 `deploy/compose.datastores.yml`（七项齐全、`environment` 与引擎白名单相等、拒绝 `env_file`）。该文件随 D1 的行表退役，`newbie-cli` 的扫描器（`core/datastore-compose.ts`）随之删除，校验改写在声明的行上：

- **行存在**：`resources[]` 里的每个引擎必须有同名 `services` 行；`postgres` 是框架行，在所有宿主校验（与退役前"postgres 恒需"同口径）。
- **备份目标**：行必须写 `backupEngine`，`backup.sh` 由它发现备份目标（ADR-093 D5 保留的那半条）。
- **退场的部分**：七项齐全与 `env_file` 拒绝由列 schema 与跨行不变量接管（`healthcheck` 长驻必填、one-shot 禁填）；`environment` 白名单相等与 `env_file` 同源，行只声明键名、值来自环境 secret，声明了 secret 缺的键会让发布在键面校验处失败（D2 行 `env` 列），所以不再由 `doctor` 二次扫描。
