# ADR-103: 发布变化清单——用「输入变化 → 动作」表达预览

状态：已采纳（D1/D2/D3/D5 由 ADR-104 取代）
日期：2026-12-23
更新：2026-12-23 — 拍板于「按这个方案写进 ADR 并继续第 1 步」；正文保持采纳态，实现偏差见文末更新记录

## 背景

ADR-098 之后，`deploy-stack release` 产出两样东西：`releaseId`（发布身份）与 `ReleasePreview`（批准辅助，读作"相对上一份发布变了什么"）。宿主把预览渲染成飞书通知，操作者据此决定是否 apply。

预览现在有四个互不相干的区块：`images`、`runtimeImages`、`migrations`、`env`，外加 `compose` 的统一 diff。2026-12-23 的 staging 发布暴露三个问题：

1. **上游漂移不可见**。`clickhouse:26.8-alpine` 被上游重推，摘要从 `f45abbed…` 变为 `5552f1ac…`。预览只表现"摘要变了"：既没有版本号（`26.8.39.7 → 26.8.41.3`），也没有说明这不是我们的代码变更。结果是一次只改文档的发布实际完成了数据库引擎升级，审批记录里看不出来。
2. **输入与结果两个维度混在一起**。镜像被重建（输入变化）和容器被重建（结果）分处不同区块：`backend` 一个镜像对应四个容器行；`clickhouse-migrate` 等一次性任务每次 apply 都重跑，与镜像是否变化无关。读者无法把因果对上。
3. **apply 无法回指预览**。apply 侧只报"重建了哪些容器"，与预览条目没有对应关系；失败时说不清"哪一项没成"。

要定的是：预览以什么形状表达变化、版本号从哪里来、apply 如何与预览逐条对上。

## 候选方案

- **A. 不改契约，只调宿主文案**。改动最小，但"哪个上游镜像漂到哪个版本"必须由宿主自己查注册表或自己维护映射；两个宿主（nightwatch、后续 crewbie/knowbie）会各自长出不同的真源，正是 ADR-094 当初要避免的局面。
- **B. 预览只给宿主原始字段，宿主自由组织**。契约退化成字段清单，跨宿主的"变化清单"没有可比性，且 apply 回显无从对齐。
- **C. 预览增 `changes[]`：每条 = 一类输入的身份变化 + 它会影响什么**（推荐）。版本号由发布事实携带，`deploy-stack` 不查注册表（守 ADR-097 的包边界）；apply 按编号回显，编号由归档侧挂持久化。

## 决策

### D1 `changes[]` 取代四个并列区块

`ReleasePreview` 增 `changes: Change[]`，类型定义（`packages/deploy-stack/src/release.ts`）：

```ts
type ReleaseChangeKind = "migration" | "image" | "repository" | "env" | "config";
type ReleaseChangeOperation = "add" | "update" | "remove";

interface ReleaseChange {
  kind: ReleaseChangeKind;
  /** 主体：引擎名 / 镜像短名 / 仓库名 / 环境变量键 / 服务名 */
  subject: string;
  operation: ReleaseChangeOperation;
  /** 身份：版本、提交、迁移名、键名。add 时 from 为 null，remove 时 to 为 null */
  from: string | null;
  to: string | null;
  /** 镜像摘要两侧，仅 image 类携带；版本标签缺失时作为显示回退 */
  digestFrom: string | null;
  digestTo: string | null;
  /** 受影响的产物，两个数组互斥：repository 类给 images，其余给 services */
  targets: { images: string[]; services: string[] };
}
```

命名口径（ADR-103 定稿）：

- 类型统一带 `Release` 前缀，与 `ReleaseManifest` / `ReleasePreview` / `ReleaseBundle` 同族；`Change` 单独出现会与既有 `MigrationChange` 混淆。
- `MigrationChange` 保留：它是预览 `migrations` 里的 `{added, removed}` 明细投影，不是审批清单条目；两者并存，不合并。
- `from` / `to` 在本结构里是**身份**（版本、提交、迁移名、键名），不是摘要。这与既有 `ReleasePreview.images[].from/to`（那两个是摘要）不同，实现时不得沿用旧语义；摘要只在 `digestFrom` / `digestTo`。
- `kind` 用 `repository` 而非 `code`：主体是仓库，且"代码"属于渲染文案（D8），不进契约。
- 不设 `digestMoved` 布尔：摘要是否移动由 `digestFrom !== digestTo` 推导；身份是否移动由 `from !== to` 推导，两者独立，避免同一事实两种表达。
- `operation: "update"` 且 `from === to` 即 D5 的"身份未动、内容变了"。

`from` 侧的身份（旧提交、旧版本）**不来自 bundle**：ADR-098 D1 把提交放在 `source.json` 侧挂里，正是为了让同一份内容重建后 `releaseId` 不变。因此 `from` 只能来自上一份侧挂，见 D4c。

`images` / `runtimeImages` / `migrations` / `env` 保留在预览里（`images` 仍是 `compose.yml` 的投影，`compose` diff 仍是排障入口），但通知只读 `changes[]`。

### D2 五种类型与固定顺序

顺序固定为 `migration → image → repository → env → config`，编号即数组下标 + 1。每一类只在该类确有变化时出现。

排序依据是**影响的对象分档、风险优先**，不是执行时序：

1. `migration` —— 唯一不可回滚的动作（PG 迁移失败需人工 resolve、ClickHouse 只能前向），必须最先被读到；
2. `image` —— 换的是外部组件，含引擎版本与有状态重启，且不属于我们的代码；
3. `repository` —— 我们自己的产物，几乎每次发布都变，信息量最低但动作面最大，放中段既提供上下文又不抢占位置；
4. `env` → `config` —— 运行期配置面，影响面递减（env 一个键可能波及多个服务，`command`/`healthcheck` 通常只影响单个服务）。

因此状态不能由位置推断（见 D7）：按执行时序排会让"未执行"成为连续后缀，但会把每次必变的 `repository` 顶到第一位，牺牲读者的判断效率。

| kind | subject | operation | 身份 from → to | targets |
| --- | --- | --- | --- | --- |
| `migration` | 引擎名 | `add`（前向新增） | `null → <迁移名>` | `services` |
| `image` | 上游镜像短名 | `update` | 旧版本 → 新版本（另带摘要） | `services` |
| `repository` | 仓库名 | `update` | 旧提交 → 新提交 | `images` |
| `env` | 键名 | `add` / `update` / `remove` | 键名或 null（值不入契约） | `services` |
| `config` | 服务名 | `update` | 变更的字段名 | `services` |

### D3 计数由事实推导，不硬编码

预览增 `coverage`，用来回答"范围都查过了"：

```ts
interface ReleaseCoverage {
  codeRepositories: number; // built 行的去重仓库数
  upstreamImages: number;   // pulled 引用数（images + runtimeImages），不含我们自己构建的
  datastores: number;       // 带 backupEngine 的行数
  envKeys: number;          // env 面的键数
  configFields: number;     // 各 shipped 行的非镜像声明字段总数
}
```

`configFields` 的统计口径固定为以下字段在声明中的出现次数之和：`command`、`env`、`volumes`、`healthcheck`、`restart`、`ports`、`labels`、`ulimits`、`read_only`、`profile`。

### D4 发布事实携带来源身份与版本号

`deploy-stack` 不查注册表（ADR-097）。事实文件的类型（扩展 `packages/deploy-stack/src/environment.ts` 里既有的 `ReleaseFacts`，不另建 `facts.ts`）：

```ts
interface ReleaseFacts {
  schemaVersion: 2;
  images: { built: Record<string, BuiltImage>; pulled: Record<string, PulledImage> };
  runtimeImages: { built: Record<string, BuiltImage>; pulled: Record<string, PulledImage> };
  migrations: { postgres: string[]; clickhouse: string[] };
}

interface BuiltImage {
  reference: string; // <repo>@sha256:<64 hex>
  repository: string; // 构建它的源码仓库
  commit: string;
}

interface PulledImage {
  reference: string;
  version: string | null; // org.opencontainers.image.version，缺失为 null
}
```

等价 JSON：

```json
{
  "schemaVersion": 2,
  "images": {
    "built": { "backend": { "reference": "…@sha256:…", "repository": "nightwatch-backend", "commit": "1435147…" } },
    "pulled": { "postgres:16-alpine": { "reference": "…@sha256:…", "version": "16.13" } }
  },
  "runtimeImages": { "…": "同上" },
  "migrations": { "postgres": [], "clickhouse": [] }
}
```

CLI 新增一个参数（`--built` 不变）：

- `--built-source <name>=<repository>@<commit>`：每个 built 名字必须给出来源，缺失即失败（与"缺摘要即失败"同一纪律）。

版本标签不设手工参数：由事实脚本自己解析后写进 `pulled[].version`，CLI 只读不查（ADR-097 的包边界）。缺失时该值为 `null`，渲染回退为声明标签并标注"无版本标签"。

### D4b 兼容口径：瞬时数据硬切，持久数据只增字段

- `release-facts.json` 不持久化（单次 run 内生成与消费），因此**只接受 `schemaVersion: 2`**；读到 `1` 直接失败并提示重新生成。不为它保留解析分支，也不做降级告警。
- `source.json` 长期归档、会被不同版本的 apply workflow 读取，因此**只新增字段**：`backendSha`、`frontendSha`、`runUrl`、`releaseWorkflow` 语义不变，新增 `builds` / `changes` / `coverage`。JSON 读取方忽略未知键，新旧交叉读取都不需要版本嗅探。
- 三仓（devbie CLI、nightwatch-backend 工作流与脚本）在同一发布窗口整批落地，不设"CLI 先兼容一轮"的过渡态。

### D4c `from` 的来源：上一份侧挂，缺失即降级

- CLI 增可选参数 `--previous-source <source.json>`：上一份（被观察的那份）release 的侧挂。`from` 由此取值：`repository` 类取 `facts.images.built[name].commit`，`image` 类取 `facts.images.pulled[ref].version`。
- **缺失即降级，不报错**：首次发布、或上一份由旧流水线产出（侧挂无 `facts`）时，对应条目 `from = null`，渲染只显示新身份。不伪造 `from`，也不为它回查注册表。
- **不采用主机记录**（SSM `/nightwatch/<env>/release` 的 `backendSha`）：那会让同一事实出现两个真源，且逻辑落进宿主脚本、不可单测。侧挂是"来源"的唯一存放处，与 ADR-098 D1 一致。
- **不递增注册表请求**：旧版本由侧挂携带，CLI 仍不联网（ADR-097）。

版本号取镜像的 `org.opencontainers.image.version`，由宿主的事实脚本（`nightwatch-backend/deploy/tools/release-facts.mjs`）解析，与摘要解析同一次 `imagetools inspect`。

### D5 三类"身份没动但内容变了"用同一形状表达

摘要移动而身份未变时，`operation` 仍是 `update`，但 `from === to`：

- 同提交重建：`repository nightwatch-backend 1435147 → 1435147`（`digestFrom !== digestTo`）
- 上游重推同版本：`image clickhouse-server 26.8.41.3 → 26.8.41.3`（`digestFrom !== digestTo`）

不新增类型，也不新增字段：两个事实各自推导（身份是否动看 `from`/`to`，内容是否动看 `digestFrom`/`digestTo`），渲染层据此加"摘要已变"尾注。这样 ADR-094 D4「方案不含代码变更」被精确修正为：**清单记录代码来源身份（仓库 + 提交），不记录提交明细**——提交消息、文件列表仍在 CI run summary。

### D6 变化清单不进身份，随侧挂持久化

`changes[]` 与 `coverage` 不参与 `releaseId`（ADR-098 D1 不变）。它们写进 `source.json` 侧挂，与 `backendSha` / `frontendSha` 同处。类型 `ReleaseSidecar`：

```ts
interface ReleaseSidecar {
  schemaVersion: 1;
  /** 当次传给 CLI 的 release-facts.json 原样：供下一版读取 from 侧身份，不另设结构 */
  facts: ReleaseFacts;
  builds: BuildSource[];
  changes: ReleaseChange[];
  coverage: ReleaseCoverage;
  backendSha: string; // 由 builds[] 派生，保留以维持门禁口径
  frontendSha: string;
  runUrl: string;
  releaseWorkflow: string;
}

interface BuildSource {
  repository: string;
  commit: string;
  images: string[];
}
```

等价 JSON：

```json
{
  "schemaVersion": 1,
  "facts": { "schemaVersion": 2, "images": { "…": "当次 release-facts.json 原样" } },
  "builds": [{ "repository": "nightwatch-backend", "commit": "1435147…", "images": ["backend", "web-scanner"] }],
  "changes": [
    {
      "kind": "image",
      "subject": "clickhouse-server",
      "operation": "update",
      "from": "26.8.39.7",
      "to": "26.8.41.3",
      "digestFrom": "sha256:f45abbed…",
      "digestTo": "sha256:5552f1ac…",
      "targets": { "images": [], "services": ["clickhouse"] }
    }
  ],
  "coverage": { "codeRepositories": 2, "upstreamImages": 6, "datastores": 4, "envKeys": 87, "configFields": 9 },
  "backendSha": "…",
  "frontendSha": "…",
  "runUrl": "…",
  "releaseWorkflow": "…"
}
```

`backendSha` / `frontendSha` 在 `builds[]` 就位后由它派生，保留字段是为了不改 `staging-verified` 与 prod 门禁的比较口径（ADR-082 A1）。

### D7 apply 只读回显，宿主只报事实

宿主 `deploy summary` 的一行 JSON 把 `recreated[]` 由字符串数组改为 `{ service, cause }` 数组，`cause` 取 `"image"`（镜像摘要变了）或 `"config"`（镜像未变，因 env/配置模型变化而重建）。宿主不认识变化编号；编号映射与文案由 apply 侧 workflow 依据 `source.json:changes[]` 完成。

状态由实测事实决定，不由位置推断：`已完成` = 该条目对应的动作在 apply 输出中有事实（容器出现在 `recreated`、迁移出现在 `applied`）；`失败` = 对应 one-shot 非零退出；`未执行` = 输出中完全没有该条目的事实。

### D8 通知措辞不进契约

本 ADR 固定的是字段与顺序，不是文案。宿主渲染参考如下（nightwatch 现行形态）：

```
【Nightwatch · 预发 · 发布产物待确认】
releaseId：70eb889a…

变化清单（2 项；已盘点 2 个代码仓库、6 个镜像、4 个数据存储、87 个环境变量、9 个配置字段）
变化1（镜像）: clickhouse-server 26.8.39.7 → 26.8.41.3
  动作：换用新镜像，重建容器 clickhouse（数据卷保留）
变化2（代码）: nightwatch-backend 9c1e113 → 1435147
  动作：重建镜像 backend、web-scanner、penetration-runner、nuclei、sslyze、sqlmap
```

```
【Nightwatch · 预发 · 应用发布成功】批准人：worldzhy
releaseId：70eb889a…

变化1（镜像）已完成：容器 clickhouse（数据卷保留）
变化2（代码）已完成：镜像 backend、web-scanner、penetration-runner、nuclei、sslyze、sqlmap
容器合计：重建 7 个；保持 6 个
```

## 跨宿主 / 演进检验

| 维度 | 框架层（deploy-stack 契约） | 宿主层（nightwatch 实施） |
| --- | --- | --- |
| 变化类型 | 固定五类：`migration`/`image`/`repository`/`env`/`config` | 不新增类型；不把宿主服务写进类型 |
| subject 取值 | 仓库名、镜像短名、引擎名、键名、服务名 | `web-scanner`、`penetration-runner` 等只作为 `subject` / `targets` 的值出现 |
| 版本来源 | 由事实携带，`null` 允许 | 事实脚本解析镜像版本标签，不写死任何版本 |
| 编号 | 顺序固定，下标 + 1 | 不重排、不重编号，apply 只读 |
| 持久化 | `source.json` 侧挂，不进 `releaseId` | 归档位置由宿主决定，字段形状不变 |
| 通知 | 不给文案 | 文案、颜色、群聊目标属宿主 |

换一个宿主消费时：其事实脚本按 D4 提供仓库/提交/版本，预览与侧挂即可生成同形状的清单；通知措辞自行决定。

## 影响

- **`packages/deploy-stack`**：`ReleasePreview` 增 `changes` / `coverage`；新增 `changes.ts`（`ReleaseChange` 分类、排序、编号、`operation` 与摘要两侧判定、`from` 取自 `--previous-source` 的降级处理）；扩展 `environment.ts` 里既有的 `ReleaseFacts`（`schemaVersion: 2` 校验、`BuiltImage` / `PulledImage`），不另建 `facts.ts`。测试覆盖五类分类、顺序、`operation` 推导、`coverage` 计数、缺来源失败、v1 被拒、无上一份侧挂时 `from = null`。
- **`packages/newbie-cli`**：`deploy-stack release` 输出不变（最后一行仍是预览 JSON），新字段为增量；`--built-source` / `--previous-source` 参数解析与校验。
- **`nightwatch-backend`**：`deploy/tools/release-facts.mjs` 增来源与版本采集；`release.yml` 的核对/通知步改为读 `changes[]`；归档步写 `source.json` 的 `schemaVersion` / `builds` / `changes` / `coverage`；`deploy-apply.yml` 读回并按编号回显；`deploy/scripts/lib.sh` 的 `deploy_summary_json` 把 `recreated` 改为 `{ service, cause }`；runbook 增"如何读变化清单"一节。
- **不改变**：`releaseId` 的计算、审批语义与两阶段 dispatch、`--apply` 的逐项校验、无参收敛、`deploy-events.jsonl` 的唯一写入者。

## 未定项

- 同一发布内 `changes[]` 是否设上限（当前决定：不设，编号连续；通知侧自行折叠）。

## 取证

待落地后补：staging 一次含上游漂移的发布，验证预览、`source.json`、apply 回显三者编号一致；一次仅 env 值变化的发布，验证 `image` 类为空而 `recreated` 中出现 `cause: "config"` 的条目。

## 更新记录

- **实现与正文的四处偏差，正文不予改动，待 ADR-104 承接**：`fc77937e` 曾在采纳后就地改过正文，2026-12-23 已全部撤销，正文回到采纳态。被撤销的内容是——D3 的 `configFields` 列清单（正文写 `labels`、`profile`，而声明里并没有这两列）、D5 的 `repository` 摘要括注（正文说靠 `digestFrom !== digestTo` 判断重建，与 D1"摘要仅 image 类携带"矛盾）、D2 的两条判定口径（`config` 类比较两个 bundle 各自的 `compose.yml`；新产物 `from = null`，`repository` 类只在"已发布过的摘要这次移动"时写旧提交）。代码仍按这四处实现，因此文档与实现暂不一致，以 ADR-104 的裁定为准。
- **落地进度**：第 1 步完成（`fc77937e`，deploy-stack 1.7.0 / newbie-cli 1.34.0：facts v2、`changes.ts`、`previewRelease` 新入参、`--built-source` / `--previous-source`）。第 2 步完成（2026-12-23）：deploy-stack 1.8.0 + newbie-cli 1.35.1 已发布，nightwatch-backend `dc1ecbf8` 落地 `release-facts.mjs` v2、流水线新参数、侧挂字段、apply 按编号回显、`lib.sh` 的 `recreated` 形状与 runbook 一节；清单条目形状以 ADR-104 为准。通知文案按 D8 的两行式落地后又按运维习惯微调（动作写全为"重建镜像/重建容器"、批准人并入标题、去掉合计行）——D8 已声明文案不进契约，故不动正文。
- **已知表达能力缺口（未修；要改契约需另开 ADR）**：`image` 类命中的是 `runtimeImages:` 条目时 `targets.services` 为空——那类镜像由行的代码在运行时创建，compose 里没有对应服务行，通知会出现"某镜像变了但影响面为空"的读法。
- **两处事实性笔误，正文按本仓纪律不改，以本节为准**：D1 括号里写类型定义在 `packages/deploy-stack/src/release.ts`，实际在 `src/changes.ts`（`release.ts` 只是再导出并把类型挂到 `ReleasePreview` 上）；D4b 说 `source.json` 新增 `builds` / `changes` / `coverage`，漏了 D6 定义的 `facts`。
- **ADR-104 已起草（2026-12-23，提议中）**，承接上述四处偏差，并把 `ReleaseChange` 从宽行改成「两侧快照」：`from`/`to`/`digestFrom`/`digestTo`/`targets` 五个并列字段由 `before`/`after` 取代，`operation` 退回派生量，`coverage` 增 `baseline`。因此修订 D1、D2、D3、D5；D4（发布事实携带来源身份与版本号）与 D6（清单随侧挂持久化）不变。ADR-104 采纳时本 ADR 的状态行改为「已采纳（D1/D2/D3/D5 由 ADR-104 取代）」。
- **同提交重建的构建与渲染约束见 ADR-109（2026-12-29 采纳并落地）**：D8 文案不进契约不变；宿主/模板在正常发布不重建未变提交的镜像、钉死构建输入，并在同提交摘要漂移时显式告警、渲染摘要差（不再以 `A → A` 作为信号）。