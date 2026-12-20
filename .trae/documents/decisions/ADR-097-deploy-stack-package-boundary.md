# ADR-097: 渲染与方案的载体包 `@devbie/deploy-stack`

状态：已采纳（2026-12-21 用户授权以"全局层面优雅"为唯一准则判定 D3/D4 的三处细节，结论由代理定夺并全文记录于本文，便于追溯）；`planRelease` 的产出面（D2 表格第 3 行：`ReleasePlan` + `planId`）由 ADR-098 取代（2026-12-21，改为按 bundle 计算 `releaseId` 并产出预览），包边界与校验链继续生效
日期：2026-12-21
Extends: ADR-096（D5「渲染在 CI、产物随发布包落地」、D6「三个动作」、D10「不变量」）
关联：包名与边界由 2026-12-21 会话拍板；论证素材见 `.trae/documents/designs/deploy-release-target-form-design.md` 第 3.5、3.10、3.11 节

## 背景

ADR-096 定了"渲染在 CI 内执行、产物随发布包落地、实例不持有渲染器"，但没有定**这段代码住在哪个包**。仓库里 17 个包（`packages/`）只覆盖运行期框架、命令行工具与上报 SDK，没有任何部署期渲染能力；现有等价逻辑散在宿主的 `deploy/scripts/` 里，由 bash 与 jq 拼装：`lib.sh` 的 compose zone 合并（`install_compose_application`）、容器与镜像比对、健康检查解析。这些拼装不产生类型错误，只产生错文件。

载体选错会同时污染两件事：命令面的依赖面，和渲染产物的版本语义。因此需要在写代码前先定住包的边界与契约。

## 候选方案

| 方案 | 归属 | 否决理由 |
| --- | --- | --- |
| **A. 独立库包 + 命令行薄壳（选定）** | `devbie` `packages/deploy-stack` | — |
| B. 放进 `@devbie/newbie-cli` | `devbie` `packages/newbie-cli` | 渲染路径被迫继承交互式依赖面（`@inquirer/prompts`、`figlet`、`prettier`、`tsx`）；产物契约与命令交互同版本号，宿主无法只信任"渲染器变了"这一个事实；命令行内部的版本语义被两件事共用 |
| C. 继续留在宿主的 bash + jq | 各宿主 `deploy/scripts/` | 等于自研 YAML 解析器（ADR-096 D5 已否）；每个宿主各写一份渲染，产物字节一致性无法跨宿主成立；不可用类型表达不变量 |
| D. 库放进 `@devbie/newbie`（运行期主包） | `devbie` `packages/newbie` | 该包是被装配进 NestJS 应用运行期的框架代码，渲染是构建期行为；混在一起后，应用运行期会为一个不运行的依赖承担版本与审计面 |
| E. 独立可执行程序（自带命令面） | 新仓或 `packages/deploy-stack` 内 `bin` | 与 `newbie` 命令形成两套命令面、两套错误语义；宿主 CI 要在两种入口间选择，违反"一个动作一种入口" |

## 决策

### D1 命名与归属

包名 `@devbie/deploy-stack`，位于 `devbie/packages/deploy-stack`。

- 限定词 `deploy-` 是必要的：本仓文档里 "stack" 已被 CloudFormation 栈占用（ADR-046、ADR-095、`environment-runbook.md`），裸 `stack` 会产生真实歧义；声明文件靠 `deploy/` 目录消歧，包名没有目录上下文。
- 结尾用名词而非动词：仓内包名结尾均为名词性类别（`-sdk`、`-cli`、`-kit`、`modules-state`、`style-guide`），且该库不止渲染（校验、环境解析、方案生成），名字不得窄化为 `render`。

### D2 库无隐藏 I/O

库的每个导出函数只接收参数、只返回值：声明文本、环境身份、发布事实、实际态都作为入参传入；产物以值返回。文件读写、网络、`docker` 调用一律由调用方（命令行或测试）完成。

判据：渲染必须"同输入两次字节一致"，而任何隐藏 I/O 都会把确定性变成运行时属性。副作用留在入口层，库保持纯函数，才可能用黄金样本断言字节。

### D3 三个导出，顺序由类型钉死

| 导出 | 输入 | 输出 |
| --- | --- | --- |
| `validateDeclaration` | 声明文本 + 列 schema 文本 | `ValidatedDeclaration`（带不可伪造的标记类型），或带路径的校验错误列表（跨行七条不变量在此实现） |
| `renderEnvironment` | `ValidatedDeclaration` + 环境身份 + 发布事实 | 该环境的产物文件清单 `{ path, content }[]` |
| `planRelease` | `ValidatedDeclaration` + 环境身份 + 发布事实 + 实际态 | `ReleasePlan`（`planId = sha256(规范化 JSON)`）与产物摘要 |

三个函数的参数类型只接受上一环的产物：`renderEnvironment` 与 `planRelease` 不接受未校验的声明，`apply` 只接受 `planRelease` 产出的方案。因此"先渲染后校验""跳过校验直接出方案""手搓一份方案交给 apply"都不是需要靠文档劝阻的错误用法，而是类型层面无法写出的表达式。

不设第四个导出。`apply` 不在库内：它是实例侧的收敛动作（ADR-092 D1、ADR-096 D6），职责是执行与记录，不是计算。

### D4 命令面是唯一入口

命令行新增命令组 `deploy-stack`，只有两个命令 `newbie deploy-stack render|plan`，只做参数解析、错误呈现与退出码。宿主 CI 一律经命令调用，**禁止**在宿主仓库里 `import` 库直接渲染。

命令组名与包名取同一个词（`deploy-stack`）：同一概念的三种出现位置——npm 包名、命令组名、声明文件所在目录 `deploy/` 与文件名 `stack.yml`——只有一个拼法。不取 `deploy` 是因为它是动词，仓内组名惯例是名词（`modules add`、`template update`）；不取裸 `stack` 是因为该词在本仓已指 CloudFormation 栈（D1）。

- 不设 `validate` 命令：ADR-096 D6 已给语义——`render` 任一步失败即整步失败，不得降级。再加一个 validate，CI 里就会出现"只校验不渲染"与"校验加渲染"两种写法，同一件事两种拼法；校验错误的唯一出口是 `render` 的失败输出（带声明内路径）。
- 不设 `--check` 之类的模式开关：需要"只校验"的场合，调用方把产物目录指向临时目录后丢弃即可，命令本身不引入第二种行为。
- 报告式的校验归 `newbie doctor`：它调同一个 `validateDeclaration` 并把条目汇总成清单，不写文件、不产出方案。`doctor` 是体检报告，不是第三个部署动作，因此不违反"一个动作一种入口"。

判据：一个动作一种入口。若允许直接 import，同一份声明的校验错误会出现两套措辞、两套退出码，CI 日志里无法对照；仓内同构先例是前端只经 `@/api` 消费、禁止手写路径分叉，以及宿主 `src/modules/` 只经 `newbie modules apply` 渲染、禁止手改。"库只被命令行使用"也不构成合并进命令行的理由（见候选方案 B 的否决理由）。

### D5 列清单只有一份真源

库在运行时读取宿主仓库里的 `deploy/stack.schema.json`（ADR-096 已定为 `framework-whole-file`），**不在代码里复制列清单**。schema 能表达的（未知列、枚举、维度列三环境全给值）由 schema 拒绝；schema 表达不了的跨行不变量（每行 `owner`、长驻行必须有 `healthcheck`、one-shot 行不得有 `restart`、关系边指向存在的行、完成条件只挂 one-shot、env 键集等于交集）由 `validateDeclaration` 实现。

判据：列清单若同时存在于 schema 与代码，加一列就要改两处，且"代码认得、schema 不认得"的列会被静默接受——这正是 ADR-096 要消除的那类灰区。

### D6 渲染契约

- 产物按环境产出，内容确定性：键排序、无时间戳、无环境变量插值、无随机量。
- 产物集合由 ADR-096 D5 定：compose 文件、`Caddyfile`、各服务 env 键名清单。具体文件路径由阶段 1 的规格文件固定，本 ADR 只定"产物是 `{ path, content }[]`"这一形状。
- 产物摘要进方案（ADR-094 已预留字段），`apply` 之前用它断言"被批准的产物 == 执行的产物"。

### D7 宿主侧渲染逻辑随表化退役

表化落地后，宿主的 `deploy/scripts/` 不再生成 compose：`lib.sh` 的 `install_compose_application`（`@@newbie-framework` 块合并，ADR-032）与相关 jq 拼装、以及 compose 四文件的合并顺序一起删除；`deploy.sh` 保留执行职责（`docker compose up`、健康检查、收敛），不再有"拼装期望态"的能力。不写兼容分支（ADR-096 已定）。

### D8 测试属交付定义

库的交付包含黄金样本测试：同一份声明 + 环境身份 + 发布事实 → 期望产物字节；七条不变量各一例（正例与反例）；渲染幂等（两次字节一致）；`planRelease` 的镜像与 env 差集。库测试不启动 `docker`；"产物过 `docker compose config`"属命令行与 CI 集成层断言，按环境各跑一次。

判据：渲染与方案是部署的关键路径（画像「关键路径行为覆盖」），没有行为级测试即未交付。

## Cross-host check

| 维度 | 契约 / 框架层（devbie） | 宿主层（nightwatch-backend / frontend、newbie-starter） |
| --- | --- | --- |
| 包边界 | `@devbie/deploy-stack` 的三个导出、纯函数与无 I/O 约束、"参数类型只接受上一环产物"、产物 `{ path, content }` 形状 | 不 import 库；只调用 `newbie deploy-stack …` 命令 |
| 列清单 | 消费宿主仓库的 `deploy/stack.schema.json`，不复制列 | 提供声明文件与 schema（schema 字节由框架同步） |
| 跨行不变量 | 实现于 `validateDeclaration`，错误带声明内路径 | 不实现校验；CI 失败信息指向具体行与列 |
| 环境身份 | 定义字段与激活组语义（ADR-091 命名真源不变） | 提供 `environments/<env>/env.config.json` 取值 |
| 渲染产物 | 决定产物集合与确定性约束 | 产物随发布包落地，实例只读不算 |
| 执行 | 不在库内 | `deploy.sh` 执行收敛与健康检查，不生成 compose |

换一个宿主消费该包，上述划分不变：声明是宿主的事实，渲染与方案计算是框架的能力，执行留在实例。

## 与既有 ADR 的关系

| ADR | 关系 |
| --- | --- |
| ADR-096 | 本 ADR 是其 D5/D6/D10 的载体落地，不改变任何决策内容 |
| ADR-094 | 方案契约继续生效；产物摘要字段由 `planRelease` 填充 |
| ADR-092 | D1「整栈收敛唯一动词」继续生效：`apply` 仍在实例侧，不进库 |
| ADR-032 | `@@newbie-framework` 块合并随 D7 退役，该 ADR 的合并机制不再被使用（文件层面由 ADR-096 D1 的行表取代） |
| ADR-091 / ADR-095 | 不受影响：部署身份真源与两段式审批形态不变 |

## 影响

- **devbie**：新增 `packages/deploy-stack`；`@devbie/newbie-cli` 增加对该包的依赖与 `deploy-stack` 命令组；`RELEASE_CHECKLIST.md` 的包清单加入新包；兼容矩阵记录新包的首发版本与依赖方向。
- **newbie-starter**：CI 用 `newbie doctor` 报告式校验声明（模板没有环境身份，按 ADR-096 D2 的 dev 不参与发布，因此不渲染）；`deploy/scripts/` 的 compose 生成逻辑删除。
- **nightwatch-backend / frontend**：表化后删除 `compose.*.yml` 多文件与对应拼装脚本；CI 在发布流水线内渲染并把产物打进发布包。
- 发布顺序：`@devbie/deploy-stack` 先于 `@devbie/newbie-cli` 发布（依赖方向）。

## 不做

- 不做实例侧渲染；实例仍只做"读实际态、比差值、执行"。
- 不新增第四个写入口，不把 `apply` 的拒绝逻辑搬进库。
- 不设独立的 `validate` 命令与模式开关（见 D4）。
- 不在声明里留 raw compose 片段列（ADR-096 已否）。
- 不在本 ADR 固定产物文件路径与 `deploy/README.md` 的列语义文档——那属阶段 1 的规格文件。

## 更新记录（2026-12-21）：命令组名改为 `deploy-stack`

用户拍板：命令组原写 `deploy`（`newbie deploy render|plan`），改为 `deploy-stack`，使命令组名、包名与声明文件三处只有一个拼法；`deploy` 是动词，既破仓内"名词组 + 动词子命令"的惯例（`modules add`、`template update`），也与包名 `@devbie/deploy-stack` 不一致。正文 D4 与 Cross-host check 已按此改写，其余决策不变。