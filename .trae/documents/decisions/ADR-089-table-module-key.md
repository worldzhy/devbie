# ADR-089: 统一表格模块 key 命名为 table

状态：已采纳
日期：2026-12-09
Extends: ADR-088（统一数据表格行为与消费者先行交付路线不变）

## 背景

ADR-088 完成后，统一表格组件已经命名为 `Table`，文件为 `components/table.tsx`，但 registry 模块仍沿用旧物料的 `data-table` key。它是 fewbie-modules 中唯一使用 `data-` 前缀的模块，没有形成命名系列。

保留 `data-table` 原本用于区分复合数据表格与 `@/fewbie/ui/table` 基础原语，但两者的安装路径已经分别为 `@/fewbie/modules/table/...` 与 `@/fewbie/ui/table`，路径本身足以表达层级；统一组件内部也已经通过 `TablePrimitive` 消除符号冲突。继续保留 `data-` 前缀只会增加命名不一致。

## 决策

将统一表格模块的 key 从 `data-table` 改为 `table`：

- registry 目录改为 `packages/modules/table/`，`fewbie.module.json` 的 `name` 改为 `table`，安装目标改为 `src/fewbie/modules/table/`。
- 所有 `registryDependencies`、跨模块 import、tsconfig / vitest 别名和宿主 `fewbie.json` 声明同步改名。
- 宿主通过 fewbie CLI 移除旧 `data-table` 并安装 `table`，不保留双模块 key、重导出别名或兼容层。
- 组件名 `Table`、文件名 `table.tsx`、组件 props 和运行时行为均不变；`@/fewbie/ui/table` 基础原语不变。
- devbie CLI 生成快照在 fewbie-modules 改名合入 main 后重新生成，禁止手改快照。

这是纯结构改名，不改变 ADR-088 确定的列定义驱动、受控排序/分页、console-kit 状态壳复用及消费者先行验证路线。

## Cross-host check

| 维度 | 框架 / registry 层 | 宿主层 |
| --- | --- | --- |
| 模块身份 | 唯一 key 为 `table`，manifest 与目录一致 | `fewbie.json` 声明 `table`，由 CLI 更新 lockfile |
| 引用方式 | 跨模块依赖写 `table`，导入 `@/fewbie/modules/table/components/table` | 业务调用方只更新导入路径，组件用法不变 |
| 原语边界 | 复合模块位于 `modules/table` | 基础原语仍位于 `fewbie/ui/table`，不合并、不改名 |
| 可移植性 | 不包含任何宿主业务词汇，任意宿主均可安装 | 宿主无手写给 adapter 或兼容导出 |
| 快照 | fewbie-modules main 是唯一内容真源 | devbie 仅运行生成脚本并验证 snapshot / dist |

## 影响

- fewbie-modules：目录、manifest、依赖与测试解析别名改名，运行 contract、类型、测试和格式验证。
- nightwatch-frontend：更新业务 import 与模块声明，CLI 重装后确认旧 `data-table` 安装树移除、新 `table` 与 registry diff 为空，并运行类型、lint、测试、build 和格式验证。
- devbie：main 落地后重同步 CLI 快照，运行 snapshot、CLI 测试、build、dist 和格式验证。
- 无后端 wire 契约、数据库、路由或表格行为变化。
