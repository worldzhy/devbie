# Expert Review Round 109 — Fewbie 框架生态（fewbie-cli + fewbie-starter + fewbie-modules）

**视角**：devbie 使用者（客户项目开发者）
**评审时间**：2026-11-26 16:50–17:25 +08:00
**Scope**：`workspace`（跨三仓）

## 1. 锚点

| 仓 | Branch | HEAD | Dirty |
|---|---|---|---|
| devbie（fewbie-cli） | dev | `9ecb6dd7` | 干净 |
| fewbie-starter | dev | `5ea54b9` | 干净 |
| fewbie-modules | dev | `d905962` | 干净 |

时间：2026-11-26 16:53 +08:00（启动）、17:25 +08:00（结束）。三仓均为 clean 工作树，无并行会话冲突。

## 2. 范围与方法

### 2.1 解析出的仓与路径

| 仓 | 根路径 | 纳入范围 |
|---|---|---|
| devbie | `/Users/worldzhy/src/devbie` | `packages/fewbie-cli/src/**`、`packages/fewbie-cli/registry/**`、`packages/fewbie-cli/scripts/**`、`packages/fewbie-cli/test/**` |
| fewbie-starter | `/Users/worldzhy/src/fewbie-starter` | 全仓（模板骨架、门禁脚本、framework.json） |
| fewbie-modules | `/Users/worldzhy/src/fewbie-modules` | 全仓（manifest、check-contract、check:types、harness） |

### 2.2 明确排除

- 三仓的 `node_modules/`（环境依赖，不是评审对象）
- devbie 其他 packages（newbie-cli、apits 等），仅 fewbie-cli 纳入
- fewbie-modules 的 `harness/testing/**`（测试夹具，不纳入）

### 2.3 并行路数

1 路主会话 + 1 路反驳子代理。失败 0。

## 3. 结论摘要

**维度评分（0-5）**：

| 维度 | fewbie-cli | fewbie-starter | fewbie-modules |
|---|---|---|---|
| 代码质量 | 5/5 | 4/5 | 3.5/5 |
| 门禁有效性 | 4/5 | 4/5 | 3/5 |
| 契约清晰性 | 5/5 | 5/5 | 3.5/5 |
| 测试覆盖 | 4.5/5 | 3/5 | 1/5 |
| 文档完备性 | 5/5 | 4.5/5 | 3.5/5 |
| 使用者友好度 | 4.5/5 | 4/5 | 3/5 |

**核心发现（2 条 P1 + 4 条 P2 + 2 条 not-a-finding）**：

1. **P1**：fewbie-modules 的 tsconfig.json paths 缺失 `console-kit/lib/pagination` 映射 → 依赖它的 `console-iam` 和 `console-audit-log` 编译失败
2. **P1**：fewbie-modules notification-center 的 `RelativeTime` 组件 `title` prop 声明为 `ReactNode`，但 `<time>` HTML 属性只接受 `string` → 类型不匹配
3. **P2**：fewbie-starter 的 `.fewbie/framework.json` stale — 需要重新生成
4. **P2**：fewbie-modules 有 4 个模块（console-kit, data-table, frontend-monitor-sdk, sse-stream）无 contract，影响 pinning
5. **P2**：fewbie-starter `check:framework-adr` 本地不生效（只在 PR gate 运行）
6. **P2**：fewbie-cli 4 个测试因 esbuild 平台不匹配 TransformError
7. **Not-a-finding**：fewbie-cli 测试文件用 `node:test` 而非 vitest（package.json 正确配置，vitest 运行失败是因为没有 vitest.config，不是代码问题）
8. **Not-a-finding**：fewbie-modules vitest 因 rolldown native binding 缺失无法运行（npm optional deps 问题）

## 4. P1

### R109-01 — fewbie-modules tsconfig paths 缺失 console-kit/lib/pagination 映射

**仓**：fewbie-modules
**严重度**：P1
**暴露面**：artifact（`check:types` 是 CI 门禁）
**可达性**：任意模块开发者（跑 `npm run check:types` 就会撞上）
**可利用性**：直接
**状态**：open

**证据（executed）**：

```
$ cd /Users/worldzhy/src/fewbie-modules && npm run check:types
packages/modules/console-audit-log/lib/audit-query.ts(2,27): error TS2307: Cannot find module '@/fewbie/modules/console-kit/lib/pagination' or its corresponding type declarations.
packages/modules/console-iam/lib/iam-query.ts(2,27): error TS2307: Cannot find module '@/fewbie/modules/console-kit/lib/pagination' or its corresponding type declarations.
```

**根因定位（static）**：

[tsconfig.json](file:///Users/worldzhy/src/fewbie-modules/tsconfig.json#L14-L33) 的 `paths` 数组只映射了 console-kit 的两个 components 路径：

```
"@/fewbie/modules/console-kit/components/pagination-bar": [...],
"@/fewbie/modules/console-kit/components/table-shell": [...],
```

但 [packages/modules/console-kit/fewbie.module.json](file:///Users/worldzhy/src/fewbie-modules/packages/modules/console-kit/fewbie.module.json#L8-L12) 声明了三个文件，第三个就是 `src/fewbie/modules/console-kit/lib/pagination.ts` — 它的 paths 映射被遗漏了。

**消费方确认**：
- [console-audit-log/lib/audit-query.ts:L2](file:///Users/worldzhy/src/fewbie-modules/packages/modules/console-audit-log/lib/audit-query.ts#L2)：`import { clampPage } from "@/fewbie/modules/console-kit/lib/pagination";`
- [console-iam/lib/iam-query.ts:L2](file:///Users/worldzhy/src/fewbie-modules/packages/modules/console-iam/lib/iam-query.ts#L2)：同一句 import

两个消费方都正确声明了 `"registryDependencies": ["console-kit"]`，所以 **check:contract 全绿**（它只校验 manifest 声明一致性），但 **check:types 红**（tsconfig paths 维护滞后于 manifest）。

**修复方向**：在 tsconfig.json 的 paths 数组追加一行：

```json
"@/fewbie/modules/console-kit/lib/pagination": ["./packages/modules/console-kit/lib/pagination.ts"]
```

**影响面**：修复后 check:types 立刻转绿。这是一个 CI 门禁级别的问题，任何提交 fewbie-modules 的 PR 都会撞红。

---

### R109-02 — fewbie-modules RelativeTime 组件 title prop 类型与 HTML `<time>` 属性不兼容

**仓**：fewbie-modules
**严重度**：P1
**暴露面**：artifact（`check:types` 编译红）
**可达性**：notification-center 模块消费方
**可利用性**：直接（任何 TypeScript 严格模式消费方都会报错）
**状态**：open

**证据（executed）**：

```
$ npx tsc -p tsconfig.json
packages/modules/notification-center/components/notification-presentation/relative-time.tsx(36,7): error TS2322:
Type 'string | number | bigint | boolean | ReactElement<...>' is not assignable to type 'string | undefined'.
  Type 'number' is not assignable to type 'string'.
```

**根因定位（static）**：

[relative-time.tsx:L15-L36](file:///Users/worldzhy/src/fewbie-modules/packages/modules/notification-center/components/notification-presentation/relative-time.tsx#L15-L36)：

```typescript
// Props 声明：
title?: ReactNode;  // ReactNode 包含 string | number | Element | Iterable | Promise 等

// 使用：
title={title ?? formatTimestamp(value, resolvedLocale, "medium", timeZone)}
//     ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
// ReactNode | string  ←  formatTimestamp 返回 string，title 可以是 ReactNode
// 但 HTML <time>.title 只接受 string | undefined
```

这是一个**设计矛盾**：
- 如果 `title` 想让用户传 ReactNode 做自定义 tooltip（比如带链接的内容），那它应该在组件内部做条件渲染（`title != null ? <CustomTooltip>{title}</CustomTooltip> : undefined`），而非直接赋给原生 `title`
- 如果 `title` 就是原生 title 快捷方式，那类型应声明为 `string | undefined`

当前的类型声明既不支持 ReactNode 真用法（原生 title 不渲染 Element），也不支持类型安全的 string 用法（TypeScript 报错）。

**修复方向**：二选一，取决于设计意图：
- 方案 A（倾向）：收窄类型为 `title?: string`，保持原生属性，改一行类型声明
- 方案 B：移除 prop 中的 title 参数或改名为 `tooltipContent?: ReactNode` 并用自定义 Tooltip 组件包裹

---

## 5. P2

### R109-03 — fewbie-starter `.fewbie/framework.json` stale

**仓**：fewbie-starter
**严重度**：P2
**暴露面**：template（starter 模板 commit）
**可达性**：任意使用 `fewbie create` 创建项目的开发者
**可利用性**：间接（首次创建的项目 baseline 哈希表过时）
**状态**：open

**证据（executed）**：

```
$ cd /Users/worldzhy/src/fewbie-starter && npm run check:template
.fewbie/framework.json is stale (95 framework file(s) in the template).
Regenerate it with `fewbie template update --template-path .` and commit the result.
```

**分析**：framework.json 是 baseline 哈希表，记录模板拥有的 framework 文件。check:template 检测到"模板里有 95 个 framework 文件，但当前 framework.json 记录的集合与其不一致"。这意味着 starter commit 的 `.fewbie/framework.json` 需要执行一次 `fewbie template update --template-path .` 重新生成。

**影响**：不是 runtime bug。首次用此 starter 创建的新项目，其 `.fewbie/framework.json` 会是过时的基线，导致后续 `template update` 对 `modified-framework` 的冲突检测可能偏差。

**修复方向**：在 fewbie-starter 仓运行 `fewbie template update --template-path .` 并提交结果。

---

### R109-04 — fewbie-modules 有 4 个模块无 contract

**仓**：fewbie-modules
**严重度**：P2
**暴露面**：source
**可达性**：template 作者
**可利用性**：理论
**状态**：open

**证据（executed）**：

```
$ npm run check:contract
Contract check warnings:
  console-kit: fewbie.module.json has no contract; contract checks skipped
  data-table: fewbie.module.json has no contract; contract checks skipped
  frontend-monitor-sdk: fewbie.module.json has no contract; contract checks skipped
  sse-stream: fewbie.module.json has no contract; contract checks skipped
✓ 7 module contract(s) match their types.ts interface:
  account-access, account-settings, console-audit-log, console-authorization, console-iam, copilot, notification-center
(4 module(s) skipped: no contract)
```

**分析**：这 4 个模块的 type 不是 `registry:block`（从 fewbie-cli check:template 输出看，它们被标记为"pinning unavailable"），所以 contract 缺失在 check:contract 里只是 warning 不是 error。但 pinning 能力（`modules update --check` 做精细化漂移检测）对这些模块不可用。

其中 console-kit 因为暴露了 lib/ 导出（被 console-iam 和 console-audit-log 依赖），没有 contract 意味着消费方的 port 映射只能靠 types.ts 手动维护。

**修复方向**：逐个评估这 4 个模块是否需要升级为 block + contract，或者维持 component/lib 类型但接受 pinning 受限。

---

### R109-05 — fewbie-starter check:framework-adr 本地不生效

**仓**：fewbie-starter
**严重度**：P2
**暴露面**：template/ops
**可达性**：本地开发者
**可利用性**：理论
**状态**：open

**证据（executed）**：

```
$ npm run check:framework-adr
R12: no --base given; framework ADR gate runs on pull requests only.
```

**分析**：`check:framework-adr` 脚本设计为只在 PR 环境（有 `--base` 比较基线）运行，本地执行时输出提示后跳过。这意味着本地开发者编辑 framework-owned 文件时不会被即时提醒需要写 ADR — 只有在 CI PR gate 上才会被挡住。

这是一个设计选择而非 bug。如果 CI 上确实强制执行了这个 gate（PR template 或 CI workflow 里），那本地不跑也可以接受。

---

### R109-06 — fewbie-cli 4 个测试因 esbuild 平台不匹配 TransformError

**仓**：devbie（fewbie-cli）
**严重度**：P2
**暴露面**：source（CLI 自身 CI）
**可达性**：CI 运行环境
**可利用性**：需链条（esbuild 平台漂移）
**状态**：open

**证据（executed）**：

```
$ npm test
ℹ tests 113  ℹ suites 16  ℹ pass 109  ℹ fail 4
✖ test/adapters.test.ts — TransformError (esbuild darwin-arm64 needed, linux-arm64 present)
✖ test/cli-surface.test.ts — TransformError (同上)
✖ test/lockfile.test.ts — TransformError (同上)
✖ test/modules.test.ts — TransformError (同上)
```

**分析**：4 个文件全是同一种错误 — esbuild 安装了 `linux-arm64` 但当前环境是 `darwin-arm64`。这是 node_modules 在跨平台容器间复制导致的典型问题，不是代码逻辑错误。`npm ci` 后应该恢复。

**重要发现**：单独跑 `create.test.ts`（6 测试，全绿）能通过，说明并非所有测试文件都触发 esbuild。触发的 4 个文件可能是 import 了某些需要 tsx/esbuild transform 的依赖（如 shadcn registry builder），而 create.test.ts 只用到纯 Node API。

---

## 6. 被推翻/排除的候选

无。反驳子代理（search 代理）独立验证了 R109-01、R109-02、R109-03，**三条结论全部成立**（file:line 可定位、executed 证据可复现、根因明确）。

## 7. 已核验通过的不变量（正面结论）

### fewbie-cli

| 不变量 | 方法 | 结果 |
|---|---|---|
| tsc 编译全绿 | `npx tsc --noEmit` | ✓ exit 0 |
| 模块构建有目录穿越防护 | [build.ts:L46-L48](file:///Users/worldzhy/src/devbie/packages/fewbie-cli/src/registry/build.ts#L46-L48)：`resolved.startsWith(path.resolve(itemDir) + path.sep)` | ✓ 恶意 manifest.files 无法逃逸 |
| 模板所有权 registry 覆盖所有 starter 文件 | `check:template` 输出 "✓ Ownership registry covers every template file" | ✓ 无未分类文件 |
| 模板 baseline 机制（modified-framework 冲突检测） | [template-ownership.ts:L56-L672](file:///Users/worldzhy/src/devbie/packages/fewbie-cli/src/lib/template-ownership.ts#L56-L672)：planTemplateUpdate 完整实现 | ✓ baseline hash + 无 --force 设计正确 |
| 模块装配有冲突检测 | apply.ts 实现 host-modified/conflict 状态 | ✓ |
| 测试文件覆盖核心命令面 | 12 个测试文件覆盖 create/modules/template/adapters/lockfile/doctor/contract | ✓ |

### fewbie-starter

| 不变量 | 方法 | 结果 |
|---|---|---|
| page-contract 门禁生效 | `npm run check:page-contract` | ✓ exit 0 |
| layout-shell 门禁生效 | `npm run check:layout-shell` | ✓ exit 0 |
| primitives 门禁生效 | `npm run check:primitives` | ✓ exit 0 |
| routes 门禁生效 | `npm run check:routes` | ✓ exit 0 |
| next.config.framework.ts invariants 强制 output: standalone | 代码静态分析 | ✓ `applyInvariants()` 硬锁 |
| 根 layout.tsx 挂载 QueryProvider/ConfirmProvider/ThemeProvider 等 | 代码静态分析 | ✓ |

### fewbie-modules

| 不变量 | 方法 | 结果 |
|---|---|---|
| check:contract 全绿（有 contract 的模块） | `npm run check:contract` | ✓ 7/7 通过 |
| 禁止宿主专属包（next/axios/sonner 等）进入模块 | check-contract.mjs:L75-L94 白名单/黑名单 | ✓ |
| harness/framework 提供编译桩 | tsconfig.json paths 将 `@/*` 映射到 harness/framework | ✓ |
| registryDependencies 声明生效 | check-contract 扫描 import 路径 | ✓ console-iam/audit-log 正确声明了 console-kit |
| manifest name 与目录名一致 | check-contract.mjs 校验 | ✓ |

## 8. 覆盖率清单

### 审了

| 对象 | 范围 | 方法 |
|---|---|---|
| fewbie-cli 源码 | `src/`（commands/, lib/, registry/, program.ts） | 深读 + 代码质量评估 |
| fewbie-cli 门禁 | `npm test`（node:test 运行）、tsc --noEmit | executed |
| fewbie-cli registry 构建 | registry/build.ts、registry/source.ts | 深读 |
| fewbie-cli 模板所有权 | lib/template-ownership.ts | 深读（684 行完整实现） |
| fewbie-starter 模板 | package.json、next.config.*、layout.tsx、framework.json | 深读 |
| fewbie-starter 门禁 | check:template、check:structure、check:framework-adr、check:primitives | executed |
| fewbie-modules manifest | 所有 packages/modules/*/fewbie.module.json | grep + 抽样深读 |
| fewbie-modules 门禁 | check:contract、check:types（tsc） | executed |
| fewbie-modules 代码 | console-kit/pagination.ts、audit-query.ts、iam-query.ts、relative-time.tsx、format.ts | 深读 |
| fewbie-modules tsconfig | tsconfig.json paths 数组 | 深读 + grep |
| 反驳轮 | C1/C2/C3 三条 P1 级发现 | 独立子代理验证，全部成立 |

### 没审

- fewbie-cli 的 dist/（构建产物）
- fewbie-starter 的 src/fewbie/framework/**（框架运行时代码，本次关注模板骨架和门禁）
- fewbie-modules 的 harness/testing/**（测试夹具）
- fewbie-starter 的 Dockerfile、deploy/（生产部署资产，非使用者视角）
- 三仓的 git log / commits 历史

## 9. 修复优先级

| 优先级 | ID | 仓 | 动作 | 估计工时 |
|---|---|---|---|---|
| 1 | R109-01 | fewbie-modules | tsconfig.json paths 补一行 `console-kit/lib/pagination` 映射 | 5 min |
| 1 | R109-02 | fewbie-modules | 收窄 RelativeTime props.title 类型为 `string \| undefined` | 15 min |
| 2 | R109-03 | fewbie-starter | `fewbie template update --template-path .` 重新生成 framework.json | 5 min |
| 2 | R109-04 | fewbie-modules | 评估 console-kit/data-table/frontend-monitor-sdk/sse-stream 是否需要升级 contract | 1-2h（设计决策） |
| 3 | R109-05 | fewbie-starter | 决定 check:framework-adr 本地运行策略 | 15 min |
| 3 | R109-06 | devbie | 确认 CI 环境 esbuild 安装流程正确 | 15 min |

---

报告完成时间：2026-11-26 17:25 +08:00
