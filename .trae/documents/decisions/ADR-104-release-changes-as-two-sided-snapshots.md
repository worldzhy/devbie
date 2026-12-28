# ADR-104：变化清单是两侧快照，不是一个宽行

状态：已采纳
日期：2026-12-23
更新：2026-12-23 — 用户拍板采纳并开工；ADR-103 的 D1/D2/D3/D5 由本文取代
关联：ADR-094（清单记录代码来源身份）、ADR-097（deploy-stack 的包边界）、ADR-098（发布契约是身份）、ADR-099（运行期镜像随发布）、ADR-100（发布引用镜像本身）、ADR-102（镜像身份写进 OCI label）
Amends：ADR-103 的 D1、D2、D3、D5
Supersedes：ADR-103 的 `ReleaseChange` 形状——`from` / `to` / `digestFrom` / `digestTo` / `targets` 五个并列字段被「两侧快照」取代；ADR-103 D1「`from`/`to` 是身份」与「`null` 兼表不存在与取不到」两处读法；ADR-103 D2 表按 kind 固定 `operation` 的写法

## 背景

ADR-103 把发布预览收成一张变化清单（`changes[]`），读作"哪类输入的身份变了、它会影响什么"。落地后有三处读不对，且都不是文案问题：

1. **`null` 一词多义**。`from = null` 同时表示"这一侧不存在（新增）"、"上一份侧挂没留记录"、"上游镜像没有版本标签"。最后一种会产出 `image: X，null → null`，按 D1 的约定（`to === null` 即删除）读起来就是"删掉了"。上游不打 `org.opencontainers.image.version` 是常态（`postgres:16-alpine` 就没有），所以这不是边角。
2. **身份没动、内容动了只有 image 类看得出**。D5 要求渲染层加"摘要已变"尾注，D1 又规定摘要只随 image 类携带，于是 `repository` 类的同提交重建表现为 `A → A`，与"什么都没变"无法区分。
3. **清单只记"还在的东西变了什么"**。删除一个 compose 服务、让一个 runtime image 不再运行，清单没有一行；`runtimeImages` 预览块会报 `to: null`，而清单沉默。

第一版修订（同日草稿，未采纳）是在原来的宽行上补两列：加 `field`、加身份三态 `string | "unknown" | null`、把 `targets.images` 的元素加宽成 `{name, digestFrom, digestTo}`。它把三处读法修对了，但字段从 8 个变成 9 个、规则从 3 条变成 3 条、还引入了一个保留字 `"unknown"`（上游真把版本标签写成 `unknown` 时与缺失不可区分，契约里得写一句免责声明）。那是补丁，不是收口。

根因只有一句：`from` / `to` 被要求同时承担"四类的身份"和"第五类的值"，每类于是都得带一堆别人用不上的字段。本决策换掉形状本身。

## 决策

### D1 每条 = 一个输入的两侧快照

```ts
type ReleaseChangeKind = "migration" | "image" | "repository" | "env" | "config";

/** 每一类自己的快照：只写这类有的事实，不写别人用不上的字段 */
interface ChangeSide {
  migration: { engine: "postgres" | "clickhouse"; services: string[] };
  image: { version: string | null; digest: string; services: string[] };
  repository: { commit: string | null; images: { name: string; digest: string; services: string[] }[] };
  env: { readers: string[] };
  config: { field: string; value: string };
}

type ReleaseChange = {
  [K in ReleaseChangeKind]: {
    kind: K;
    /** 展示用主体：引擎名 / 上游镜像短名 / 仓库名 / 键名 / 服务名 */
    subject: string;
    /** null = 这一侧不存在 */
    before: ChangeSide[K] | null;
    after: ChangeSide[K] | null;
  };
}[ReleaseChangeKind];
```

读法固定为三句：

- **存在性由结构表达**：`before === null` 就是"上一份没有它"，`after === null` 就是"这份不再有它"。`null` 不再兼职表示"不知道"，因此不需要 `"unknown"` 之类的保留值。
- **身份缺失由字段为 `null` 表达**：`image.version === null` = 这一侧存在、但上游没给版本标签；`repository.commit === null` = 这一侧存在、但上一份侧挂没留下提交。二者与"这一侧不存在"在结构上不可能混淆。
- **内容证据始终可读**：`image.digest` 与 `repository.images[].digest` 就是这份发布实际 pin 的摘要（`release.json` 里现成），不需要另设 `digestFrom` / `digestTo` 两个旁挂字段。

几处具体口径：

- `migration` 的 `before` 恒为 `null`，条目只表达"新增"（ADR-103 的理由不变：迁移只前向应用，写"删除"会提示一个不存在的撤销动作）；`subject` 是迁移名，引擎在 `after.engine`，作者不再靠 subject 重复区分。
- `repository.images[]` 是该仓库这次的全部产物（按名排序），含 `runtimeImages:` 构建的那些；后者的 `services` 为空，因为它们没有 compose 行。
- `image` 的 `subject` 是上游镜像短名的展示值，`services` 是引用它的行；由 `runtimeImages:` 引用时 `services` 为空——这个空是事实，不是缺口。宿主若要区分"运行期镜像"与"没有影响面"，用自己手上的 `facts` 对照即可，契约不再为此加字段。
- `config.value` 是字段在渲染产物里的 `canonicalJson` 单行短写，截断与排版属渲染层。
- 受影响的服务随快照走，不再有顶层 `targets`：一次 update 的两个侧面各自带着自己的影响面，读者想看"会动哪些容器"取存在的那一侧。

### D2 配对与条目判据：两侧快照不相等

```
条目出现 ⇔ canonicalJson(before) !== canonicalJson(after)
```

就这一条，五类共用。逐类落进去自然得到想要的结果：

| 场景 | before | after | 条目 |
| --- | --- | --- | --- |
| 无变化 | 两侧相等 | | 不出现 |
| 新增 | `null` | 有值 | 出现，读作 add |
| 删除 | 有值 | `null` | 出现，读作 remove |
| 上游重推同版本 | `{version:"26.8.41.3", digest:"f45…"}` | `{version:"26.8.41.3", digest:"5552…"}` | 出现，身份相同、摘要不同 |
| 同提交重建 | `{commit:"1435147", images:[…A]}` | `{commit:"1435147", images:[…B]}` | 出现，同上，仓库级 |
| 没有版本标签 | `{version:null, digest:"f45…"}` | `{version:null, digest:"5552…"}` | 出现，读作"无版本标签" |

`operation` 不再进契约。它是派生量：`before === null` → add、`after === null` → remove、否则 update。ADR-103 D1 自己写过"不设 `digestMoved` 布尔，因为同一事实不要两种表达"——`operation` 违反的正是同一条原则，而且正因为写进契约、按 kind 写死，才出现"首次出现的镜像标成 update"。

**配对键与 `subject` 分开**：配对按输入在声明/事实里的稳定标识（镜像用声明里的 `pull:` 引用，仓库用仓库名，迁移用迁移名，环境变量用键名，配置用 `服务 + 字段`），`subject` 只用于展示。两个不同引用撞出同一个短名时，两条条目并存、`subject` 相同，靠位置与 `digest` 区分——不为了显示好看去牺牲配对的正确性。

### D3 消失的产物进清单

比较改为两侧并集：一份发布不再包含的 compose 服务、不再运行的 runtime image 各出一条 `after: null` 的条目，`before` 取上一份的快照。

- 已消失的摘要用**上一份的事实**归因（当前事实里已经没有它）。
- 语义边界：`after: null` 表示"这份发布不再运行它"，不表示"有人删了它"。文案属宿主。
- 迁移不在此列（D1 已说明）。

### D4 没有可比基线时，清单整体降级而不是逐条伪装

`coverage` 增 `baseline: "previous-release" | "none"`。

- `none`：没有任何上一份可读，全部条目的 `before` 为 `null`。读者一眼就知道"以下全部按新增列出"，不会把一次首次发布误读成"什么都被改了一遍"。
- 有上一份 bundle、但侧挂里没有 `facts`：`baseline` 仍是 `previous-release`，只是身份字段为 `null`（`version` / `commit` 取不到），摘要照样可比。ADR-103 D4c「缺失即降级、不伪造 `from`」的意图保留，但降级从此落在字段上，而不是把"旧值未知"伪装成"这一侧不存在"。

### D5 `coverage` 与 `config` 共用一套词汇

- `configFields` 统计的集合 = `config` 类比较的集合：渲染产物的 compose 服务键，排除 `image`、`environment`、`labels`。不再维护"声明列清单"——ADR-103 正文写的 `labels` / `profile` 既不是声明列也不是这条集合，正是两套词汇并存的产物。
- 同一事实只计一次：`backupEngine` 只计 `datastores`（它渲染成 `labels`，已从 `configFields` 排除），`env` 只计 `envKeys`。
- 范围统一为"本环境实际 ship 的行与镜像"：`codeRepositories`、`upstreamImages` 也按 ship 后的集合统计。事实文件本身仍覆盖全部声明（ADR-099 D7），过滤发生在计数处。
- 五个计数与 `baseline` 一起回答"这份清单一共盘点了什么、拿什么当基准"。

### D6 不变的部分

五类与固定顺序（`migration → image → repository → env → config`）、编号 = 下标 + 1、类内按 `subject` 排序、`changes[]` 与 `coverage` 进 `source.json` 侧挂而不进 `releaseId`、apply 只读回显、`source.json` 的 `facts` 用于下一版读旧身份——全部沿用 ADR-103。

## 边界（不是缺陷，是范围）

清单记录**发布的输入**，不记录**主机上的动作**，因此有两类事实天然不在清单里，由 apply 侧的实测事实承担（ADR-103 D7 的 `recreated[].cause`）：

- 环境变量的**值**变化：值不进契约（ADR-103 D2 明确），`changes[]` 里不出现；宿主通知按渲染层自由补一条 `变化N（环境变量）: 变更 KEY、KEY`（只列键名），因为它确实改变了运行内容。契约不为它增字段。
- 一次性任务**每次都会重跑**：与镜像是否变化无关，属执行面事实。

通知要把这两类讲清楚，靠的是 apply 回显与宿主自己的 `cause` 语义，不是把秘密或时序塞进清单。

## Cross-host check

| 维度 | 框架层（deploy-stack / newbie-cli） | 宿主层（nightwatch） |
| --- | --- | --- |
| 形状 | 两侧快照 + 每类自己的 side，宿主不重算 | 通知与 apply 都只读 `changes[]` |
| 未知身份 | 契约只用 `null`，由 facts 映射时留空 | 事实脚本只管"取不到就留空"，不发明取值 |
| 条目判据 | 两侧快照不相等，宿主不参与判定 | — |
| add / remove | 派生自 `before` / `after` 是否为空 | 文案自行决定如何表述 |
| 消失项 | 契约给出 `after: null` 的条目 | 表述"不再运行"属渲染 |
| 基线 | `coverage.baseline` 声明清单以什么为基准 | 通知开头据此说明"首次发布"或"相对上一份" |
| config 值 | 契约给字段名与两侧短写 | 截断、换行、遮挡属渲染 |

换宿主时：其事实脚本按 ADR-103 D4 提供仓库/提交/版本，取不到的留空；预览与侧挂自动得到同形状的清单。

## 影响

- **`packages/deploy-stack`**：`ReleaseChange` 改为映射类型 + `ChangeSide`；`changes.ts` 改为"按配对键取两侧快照、逐对比较"，删掉 `operation` / `digestFrom` / `digestTo` / `targets` / `field` 的构造分支，补"上一份独有"的反向遍历；`ReleaseCoverage` 增 `baseline`，`configFields` 改用 compose 键集合。测试改：六种场景（无变化、新增、删除、上游重推同版本、同提交重建、无版本标签）+ 基线降级 + coverage 单一口径。
- **`packages/newbie-cli`**：`readPreviousFacts` 缺失 `facts` 时不再报错也不需要伪造身份；其余参数不变。
- **`nightwatch-backend`**：`release-facts.mjs` 的 `pulled[].version` 缺失留空；通知模板改读 `before` / `after` 与 `coverage.baseline`；`deploy-apply.yml` 的编号回显不变。
- **不改变**：`releaseId` 的计算、排序与编号、侧挂持久化、审批语义与两阶段 dispatch、`--apply` 的逐项校验。

## 取证

2026-12-23 staging 首发（release `c82f2bc3…`，宿主 `15c55c35`）：

1. 首次带清单的发布读到旧流水线写的侧挂（无 `facts`）→ `coverage.baseline: "previous-release"`，11 条全部 `before: null`。D4 的降级按预期落在结构上，摘要与影响面仍可比；通知加了一句"上一份侧挂未留身份，条目里的新增只表示上一份没留身份"，避免被读成"这些镜像刚被加进来"。
2. apply 逐条回显同一套编号：镜像 1–9、代码 10–11，`nightwatch-backend` 一条点名重建的六个容器（`backend` / `clickhouse-migrate` / `db-seed` / `penetration-runner` / `postgres-migrate` / `web-scanner`），`nightwatch-frontend` 一条"容器均未重建"；同一 `releaseId` 重放 → 重建 0 个、保持 13 个，与 D7 的幂等一致。
3. `pulled[].version` 实测有值（`caddy v2.11.9`、`mongo 24.04`、`docker-socket-proxy 0.2.0`），`clickhouse-server` / `postgres` / `redis` / `squid` / `zap-stable` 为 `null`——上游确实没打该标签，D1 的"字段为 null"读法成立。

仍待自然发生：删除一个 compose 服务（`after: null`）与上游重推同版本（`version` 相同、`digest` 不同）。

## 更新记录

- 2026-12-23 — 起草。承接 ADR-103 更新记录里登记的四处实现偏差（`configFields` 列清单、`repository` 摘要括注、`config` 比较基线、新产物的 `from`），并把三处契约缺陷（`null` 兼表不存在与未知、清单不含消失项、`operation` 按 kind 固定）一并收口。
- 2026-12-23 — 重写为两侧快照。第一版在原有宽行上补 `field`、身份三态与加宽的 `targets.images`，正确性够但字段更宽、规则未减、还引入 `"unknown"` 保留字。改为快照后：顶层字段 5 个、判定规则 1 条、无保留字，`operation` 退回派生量。本文仍为提议中，按本仓纪律（ADR-054/055 先例：采纳前就地覆盖，不另起新 ADR）整体重写而非另开一份。
- 2026-12-23 — staging 首发取证完成（见上节）。顺手补了两处通知可读性：所有 `before` 为空时声明"上一份侧挂未留身份"，以及把 apply 通知正文同时写进 run summary 与日志（此前只发飞书，事后无法核对）。
- 2026-12-23 — 通知排版按 ADR-103 D8 的参考形态重做（此前落地成了一行式，与约定不符）：条目恢复两行（身份行 + `动作：` 行）、盘点计数回到标题行括号内、apply 侧改为 `变化N（类）已完成：…（数据卷保留）`。顺带两处实现事实：runner 的 `jq` 对"插值后紧跟全角标点"的写法会整程序编译失败，改成字符串拼接；渲染失败原本被 `|| true` 吞掉导致通知静默缺段，现在缺失会打 `::warning`。第二份发布的清单只剩一条 `代码`，说明归档侧挂的归一化 `facts` 已被下一份读到（`before` 有提交）。
- 2026-12-23 — 通知文案微调（渲染层，不动契约）：动作行与身份行齐平；`未变` 的环境变量不占行；取值有变化时改为一条 `变化N（环境变量）: 变更 KEY、KEY` 追加在清单末尾（只列键名，值仍不外传），边界节据此改写。
- 2026-12-23 — 发版与宿主落地完成。deploy-stack 1.8.0 + newbie-cli 1.35.1 已发布（1.35.0 因仍声明 `deploy-stack ^1.6.0` 被标 deprecated，指向 1.35.1）；nightwatch-backend `dc1ecbf8` 落地 v2 事实、`--built-source` / `--previous-source`、侧挂 `facts`/`builds`/`changes`/`coverage`、apply 按编号回显、`recreated` 带 `cause`、runbook §1.8。**落地时暴露一处本文未写明的接缝**：侧挂的 `facts` 是 CLI 内部形状（built 条目带 `repository` / `commit`，由 `--built-source` 注入），不是 `release-facts.json` 原文；宿主归档时做这个 join，否则下一份发布的 `before` 恒为 `null`（D4 的"降级"会退化成永久缺身份）。取证：发布出去的 CLI 对宿主真实声明与事实跑通 —— 无上一份时 `baseline: none` 且全部 `before: null`；给上一份侧挂时 `repository` 条目两侧都有提交，同提交重建只出一条。上游漂移、删除 compose 服务两项仍待 staging 首发取证。
- 2026-12-29 — 同提交重建的语义补充见 ADR-109（已采纳）：契约不变（两侧快照仍带 `images[].digest`，同提交摘要不同仍成条），但正常发布不再重建未变提交的镜像，同提交摘要漂移按异常显式告警并渲染摘要差。