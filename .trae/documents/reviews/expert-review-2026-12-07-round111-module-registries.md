# Expert Review Round 111：newbie-modules / fewbie-modules 框架规范与设计

## 1. 锚点

- 补充评审开始：2026-12-07 19:50 CST +0800。
- 评审结束：2026-12-07 20:06:51 CST +0800。
- 用户澄清：本轮“框架标准、框架最优”的对象是两个 registry 本身，不是 Nightwatch OIDC 方案。
- 工作树来源：容器内执行 `git rev-parse --short HEAD`、`git status --short`，随后执行门禁。

| 仓库 | 分支 | HEAD | 工作树 |
| --- | --- | --- | --- |
| newbie-modules | dev | `7af3a8b` | 干净；另有 Git 忽略的本地 SST 生成物，不属于 HEAD |
| fewbie-modules | dev | `1f7ae30` | 干净 |
| devbie（报告主仓与 CLI 规则核对） | dev | `b222e6ae` | 干净 |

本轮没有修改 registry 业务代码。round110 是身份方案专项快照，本报告不改写其 findings，只在末尾汇总对接结论。

## 2. 范围与方法

### 2.1 范围

`scope: workspace`，由用户明确限定为 `newbie-modules` 与 `fewbie-modules` 两个仓。

规范真源：

- `newbie-modules/AGENTS.md:3-12`：无宿主业务词、配置可声明、copy-assemblable、宿主域逻辑留在宿主；外部 API vendor adapter 可以入 registry。
- `fewbie-modules/AGENTS.md:19-60`：无宿主产品/实体/状态/枚举、只依赖框架 surface、安装路径与 target 粒度、contract.layers、依赖方向和安装边界。
- fewbie 的 `scripts/check-contract.mjs`、`scripts/check-paths.mjs` 与对应测试。
- newbie 的 CI 同款 `@devbie/newbie-cli@1.20.0 modules lint`，以及 CLI 当前依赖装配实现。

### 2.2 方法

- 对两个 `packages/modules` 全量做宿主词与禁用依赖检索；对全部 manifest 跑现有结构门禁。
- newbie 深读 account/oauth/security 身份边界，以及 task-management、penetration-testing、security-evaluation、aws-identity、url-check、message-tracker 的风险证据。
- fewbie 深读 account-access 与检查器，依赖全量 contract/type/test 和负向测试覆盖其余模块；不是逐行业务逻辑审计。
- 两轮 Explore 只返回定位片段，未作为 finding 证据；主线程重新读码并执行命令。
- 独立 general-purpose 代理对候选发现做反驳，主线程裁决。复核使用同一基础模型，属于部分独立。
- 证据等级：`executed` / `static` / `inferred`；P1 带环境断言与执行输出。

### 2.3 机械取证

| 对象 | 命令/检索 | 结果 |
| --- | --- | --- |
| newbie manifest/依赖图 | `npx --yes @devbie/newbie-cli@1.20.0 modules lint` | 扫描 `59` 个模块；`1` error、`28` warnings，退出非零 |
| newbie 格式 | `npm run format:check` | 通过 |
| newbie 完整本地 ESLint | `npm run lint` | 被 Git 忽略的 `.sst` 生成物触发错误，退出非零 |
| newbie 已提交源码 ESLint 隔离验证 | `npm run lint -- --ignore-pattern "**/.sst/**" --ignore-pattern "**/dist/**"` | 通过 |
| newbie 浮动依赖检索 | Grep：`pattern='"latest"'`、`glob='newbie.module.json'`、`output_mode='count'` | `94` 处，分布于 `33` 个 manifest |
| fewbie 全量测试 | `npm test` | `18` 个测试文件、`168` 个测试通过 |
| fewbie 路径/契约/类型 | `node scripts/check-paths.mjs && npm run check:contract && npm run check:types` | 通过；输出确认 `7` 个 block contract 匹配，`4` 个 component/lib 按规则跳过 contract |
| fewbie 格式 | `npm run format:check` | 通过 |
| fewbie 宿主包 | Grep 检索 next/next-intl/axios/sonner/swr/@radix-ui 导入 | 无匹配 |
| fewbie 反向层级导入 | Grep 检索 feature/component/lib 向 widget 等上游导入 | 无匹配；检查器负向测试也通过 |

fewbie 没有 `lint`、聚合 `check` 或 `check:paths` npm script；CI 使用真实脚本路径。尝试不存在脚本的命令不计作产品失败，最终证据采用上表的实际 CI 命令。

## 3. 结论摘要与评分

### 总结

- **newbie-modules 当前不满足自身准入标准，也不能称为最优。** 最直接阻断项是模块依赖图门禁为红；此外，消费方实体/枚举和宿主协议名称已进入 registry 的 schema、API 与运行时常量。
- **fewbie-modules 当前整体规范，框架闭环明显更完整。** manifest、安装 payload、层级、依赖、contract、类型、测试和格式形成一致门禁，本轮未发现实质性 P0/P1/P2 缺陷。
- “最优”只按当前规范与可维护性判断。fewbie 更接近可复制的目标形态；newbie 需要先恢复准入一致性，而不是继续堆叠模块能力。

### 分仓评分

| 仓库 | 安全 | 架构 | 契约 | 测试 | 门禁 | 治理 |
| --- | --- | --- | --- | --- | --- | --- |
| newbie-modules | 8/10 | 6/10 | 6/10 | 7/10 | 5/10 | 7/10 |
| fewbie-modules | 9/10 | 9/10 | 10/10 | 9/10 | 9/10 | 9/10 |

newbie 的安全分仅针对本轮看过的身份/模块边界，不代表全部业务模块完成安全审计。

## 4. P0

未发现符合 P0 矩阵的问题。

## 5. P1

### R111-01 — penetration-testing 漏声明 alert-center，registry 模块门禁实际失败

- **仓库/暴露面**：newbie-modules，source/artifact；影响 copy-assemblable 与 dev → main 晋升门禁。
- **可达性**：开发者安装/裁剪模块，或创建目标为 main 的 PR；不是运行时匿名攻击。
- **影响**：契约破坏/关键门禁失败。单独选择 penetration-testing 时，装配器没有声明依据保证 alert-center 同步存在。
- **证据等级**：`executed` + `static`；独立反驳后保留。
- **代码证据**：
  - `newbie-modules/packages/modules/penetration-testing/runs/penetration-testing-run.service.ts:5` 物理导入 `@modules/alert-center/alert-center.service`。
  - `newbie-modules/packages/modules/penetration-testing/newbie.module.json:9-11` 的 `requires.modules` 只有 `evaluation`、`security`。
  - `newbie-modules/.github/workflows/ci.yml:30-36` 要求所有物理 `@modules/<key>` 导入必须声明，并执行固定版本 CLI lint。
- **执行证据环境**：`HEAD=7af3a8b`，`git status --short` 无输出。
- **执行命令**：

```sh
npx --yes @devbie/newbie-cli@1.20.0 modules lint
```

- **实际关键输出**：

```text
Linted 59 registry module(s) in /w
x [penetration-testing] imports '@modules/alert-center' but does not declare it in moduleDependencies
1 error(s), 28 warning(s).
Layer lint found 1 problem(s).
```

- **限定**：CI 只在目标 main 的 PR 触发；Nightwatch 当前同时装配 penetration-testing 与 alert-center，因此本 finding 不宣称 Nightwatch 当前运行时已宕。
- **修复方向**：在 penetration-testing manifest 声明 alert-center，并重跑固定版本 modules lint；保留一个缺依赖必红的回归用例。

## 6. P2

### R111-02 — task-management 将 crewbie 的实体、枚举和业务门禁固化进公共模块

- **仓库/暴露面**：newbie-modules，source/artifact；架构与模块准入。
- **证据等级**：`static`；独立反驳后保留。
- `newbie-modules/packages/modules/task-management/prisma/schema.prisma:136-142` 定义 `ActorKind.CREWMATE`。
- `newbie-modules/packages/modules/task-management/task-actor.controller.ts:43-54` 暴露 `by-crewmate-id` 路由与 `crewmateId` 查询。
- `newbie-modules/packages/modules/task-management/task.dto.ts:168-173,290-335` 将 crewmate 语义写入公开 DTO。
- `newbie-modules/packages/modules/task-management/README.md:19-20,58-67,100-109` 明确以 crewbie-runtime 的交付门禁和身份模型为来源。
- 这不是 Google/Lark 式外部 vendor 名称，而是消费方实体、持久化枚举和宿主流程。它违反“无消费方实体/状态/枚举、宿主域逻辑留宿主”的准入条件。
- **修复方向**：先以 ADR 决定归属。若只服务 crewbie，应回到宿主；若确有跨宿主需求，应把 actor 外部身份改为通用引用，并把专属准入门禁移到宿主 port/策略，而不是只改显示文案。

### R111-03 — 多个 newbie 模块把 Nightwatch/ledger 名称写进公开协议与运行时行为

- **仓库/暴露面**：newbie-modules，source/artifact；可移植性与公开契约。
- **证据等级**：`static`；独立反驳后保留。
- 明确的行为/契约点包括：
  - `newbie-modules/packages/modules/penetration-testing/penetration-testing.constants.ts:214-216`：Nightwatch DNS/well-known 验证前缀。
  - `newbie-modules/packages/modules/security-evaluation/security-evaluation.constants.ts:44-47`：同一宿主验证协议名称。
  - `newbie-modules/packages/modules/url-check/url-check-probe.service.ts:27`：对外发送 `nightwatch-url-check/1.0` User-Agent。
  - `newbie-modules/packages/modules/aws-identity/aws-cross-account-bindings.service.ts:25-26,632-640`：STS session/probe 使用 Nightwatch 前缀。
  - `newbie-modules/packages/modules/oauth/oauth.dto.ts:22-27` 与 `is-oauth-redirect-uri.validator.ts:82-84`：公开 API 示例和错误文案绑定 `ledger://`。
- 这些不是单纯测试 fixture；其中验证前缀和 UA 会跨进程可见。与此不同，account 的 Nightwatch IdP adapter 有 issuer/clientId/callback 配置，属于 AGENTS 允许的外部 vendor adapter，不在本 finding 内。
- **修复方向**：按兼容性分类处理。公开验证协议的改名需要 ADR 与迁移窗口；UA/STS 前缀可配置化或改为模块名；OAuth 示例改为明显中性的 native scheme。

### R111-04 — `latest` 依赖声明使新装配和缺包补装不可复现

- **仓库/暴露面**：newbie-modules，source/artifact；兼容性与供应链可复现性。
- **证据等级**：`executed`（计数检索）+ `static`（CLI 行为）；独立反驳后限定保留。
- 计数来源：`Grep pattern='"latest"' glob='newbie.module.json' output_mode='count'`，输出为 `94 total occurrences across 33 files`。
- 示例：`newbie-modules/packages/modules/account/newbie.module.json:56-76`。
- `devbie/packages/newbie-cli/src/core/dependency-plan.ts:93-134` 会在已启用模块声明的包缺失时生成 `name@latest`；`devbie/packages/newbie-cli/src/assemble/dependencies.ts:54-59,72-99` 对全部启用模块核对并执行 npm install。
- **准确影响**：新消费方、新装配以及中断后缺包补装会随时间解析到不同版本；已经完整写入 package.json/package-lock 的安装不会因该声明自行升级，常规 `npm ci` 不受此问题影响。
- **修复方向**：为 registry 声明明确兼容范围，并为多模块同名依赖保留冲突测试；不要把本项描述成现有 lock 已失效。

### R111-05 — 本地 SST/dist 生成物会使 newbie 根 ESLint 失效

- **仓库/暴露面**：newbie-modules，本地开发工具链；P2，不是已提交产物问题。
- **证据等级**：`executed` + `static`。
- `newbie-modules/package.json:11` 的 lint glob 是 `packages/**/*.ts`；`newbie-modules/eslint.config.mjs:26-31` 只额外排除 node_modules 与 `.trae`。
- `newbie-modules/packages/modules/message-tracker/.gitignore:7-13` 已排除 dist 与 `.sst`；`.prettierignore:1-6` 也排除 dist/`.sst`。
- `git ls-files packages/modules/message-tracker/sst/.sst | wc -l` 输出 `0`；`git check-ignore` 指向模块 `.gitignore:13`。因此这些生成物不在 HEAD，干净 CI checkout 不会携带它们。
- 裸 `npm run lint` 在生成物中失败；增加 `.sst` 与 dist ignore 后，同一 HEAD 的 ESLint 通过。说明问题是本地工具链忽略规则不一致，而不是已提交源码语法失败。
- AGENTS 明示的 pre-commit gate 是 format:check，本 finding 不把 lint 误写成既定提交门禁。
- **修复方向**：让 ESLint 与 Git/Prettier 共用同等生成物排除规则，并补一个“生成 SST 后裸 lint 仍可运行”的工具链用例。

## 7. 误报剔除

- **“.sst 已提交并污染 registry 发布物”不成立。** Git 跟踪数命令输出为零，且模块 .gitignore 明确排除；仅保留本地 ESLint 健壮性问题 R111-05。
- **“account 出现 Nightwatch 就违反无宿主词”不成立。** 它是带标准配置的外部 OIDC Provider adapter，和 GitHub/Lark 一样符合 vendor adapter 例外。
- **“latest 会破坏现有锁定安装”不成立。** 影响仅限新装配和缺包补装；现有 lock 的常规 `npm ci` 不受影响。
- **“modules lint 的同层依赖 warning 都是违规”不成立。** CLI 明确标记 allowed/review recommended；本轮只把漏声明的 error 定为 P1。
- **“fewbie 没有 lint/check npm script，所以 CI 失败”不成立。** 真实 CI 命令直接调用脚本；这些命令已在本轮通过。
- **“fewbie 的宿主历史注释构成实质运行时缺陷”不成立。** `fewbie-modules/packages/modules/console-audit-log/lib/mapping.ts:4-12` 只记录 crewbie/Nightwatch 的历史来源，不影响类型、安装或行为；可作为编辑性清理，不设 finding。

## 8. 已核验通过的不变量

### newbie-modules

1. registry 已有 CLI 侧模块图门禁，且能实际检出未声明的跨模块导入；问题不是“完全无门禁”，而是当前存在未收口 error。
2. 排除本地生成物后，同一 HEAD 的模块源码通过 ESLint；format:check 独立通过。
3. account/oauth/security 的 Registry 身份边界与 round110 聚焦测试一致：第三方上游身份与宿主 Session 分离。
4. round110 已对 Nightwatch、crewbie、JDY 执行 `newbie modules apply --check`，当时三者装配产物均与 registry 一致。

### fewbie-modules

1. **安装边界可执行。** `scripts/check-contract.mjs:404-505` 校验路径、真实 payload、重复项、registryDependencies 与导入；block 无 contract 会失败，component/lib 才允许跳过。
2. **依赖方向可执行。** `scripts/check-contract.mjs:341-401` 拒绝 feature→widget、component/lib→feature/widget、宿主包和未声明 npm 依赖；相应负向测试包含在全量测试中。
3. **跨模块路径可执行。** `scripts/check-paths.mjs` 实际运行通过，且 `check:contract` 也再次调用它。
4. **account-access 依赖注入成立。** manifest 声明 labels/ports/states，payload 不包含 Nightwatch/crewbie/JDY 路由或宿主 API 导入；OAuth 回调状态机由 registry 测试固定。
5. 全量测试、contract、跨模块 paths、TypeScript 和 Prettier 均通过。仅有的 canvas not-implemented 日志没有导致测试失败，不升级为产品 finding。

## 9. 覆盖率清单

### 已审

- 两个 registry 的准入规范、全部 manifest 的现有机械门禁、全量宿主词/禁用导入检索。
- newbie 的完整模块依赖图 lint、源码 ESLint 隔离验证、格式与 CLI 依赖安装语义。
- newbie 身份核心及本报告点名的模块代码。
- fewbie 的全部 contract/type/path 检查、全量测试、格式与检查器负向测试。
- crewbie/JDY/ledger 对接结论引用同一锚点的 round110，不把旧执行结果换写成新测试。

### 未审或未执行

- 没有逐行深读两个 registry 的所有业务模块实现；newbie 业务行为测试按仓库设计仍需在各消费仓执行。
- 本轮未重新运行消费方全量测试、生产 E2E 或 ledger Rust/原生测试。
- 不审 Starter、devbie CLI 的其他命令、通用部署和非 registry 宿主业务。
- 不对“绝对最优”作不可证实的声明；结论是相对当前准入规范和已执行证据。

## 10. 修复优先级

1. **R111-01**：先补 alert-center 声明，使 registry 模块门禁恢复绿色。
2. **R111-02/R111-03**：用 ADR 收敛模块归属和公开协议兼容策略，优先处理 CREWMATE schema/API 与对外验证常量。
3. **R111-04**：把浮动 latest 改为明确兼容范围，优先身份、安全和基础设施依赖。
4. **R111-05**：统一本地 ESLint 的生成物忽略规则。
5. 消费方身份侧仍按 round110 的顺序处理 Nightwatch Consent、JDY seed，再处理 ledger 健壮性。

## 11. 台账指针

本轮保持只读，未修改 findings/backlog。新发现使用 `R111-01` 至 `R111-05`；身份对接发现仍引用 round110 的 `R110-01` 至 `R110-05`。报告仅落 devbie 评审目录，不改写旧报告。

### 对接结论速查

- **crewbie**：round110 未发现 Nightwatch OAuth 对接错误。
- **JDY**：主登录链路正确；`R110-02` 的初始 ADMIN seed 权限恢复仍为 P1。
- **ledger**：直接 OIDC RP 与标准 transport 正确；`R110-04/R110-05` 为 P2，健壮性结论仍是 static。
- **Nightwatch Provider**：`R110-01` Consent scope 二次校验缺口仍为 P1。
