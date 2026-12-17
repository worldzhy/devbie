# ADR-088: 统一数据表格行为——删除 registry data-table，nightwatch 先行统一后回写

状态：已采纳
日期：2026-12-09
Supersedes: fewbie-modules ADR-002 的 D4（「data-table 保留」决策，其余决策不受影响）

## 背景

fewbie 生态当前存在两种并行且无共享实现的表格行为：

1. registry 的 `data-table` 模块（`registry:component`）：列定义驱动，接收全量数组，在浏览器内自行排序与分页。自 2026-09-27 作为 shadcn 风格物料新建以来，没有任何宿主的 `fewbie.json` 声明它，零消费方。
2. nightwatch-frontend 的实际表格模式：36 个页面文件直接引用 `@/fewbie/ui/table` 手写 Table/TableHeader/TableRow/TableCell，分页与状态壳走 console-kit（pagination-bar 真源在 fewbie-starter 框架层，table-shell 在 registry），排序由页面各自实现（如 backend-monitor 的服务端 sortOrder）。

表格行为只需要一种。需要决定的是：统一后的唯一表格组件在哪里诞生、旧 data-table 如何处置、契约按什么顺序固化。

## 候选方案

- **A. registry 先行重写**：先把 registry 的 data-table 重写为受控组件（分页/排序状态由调用方持有），再装配进 nightwatch 替换 36 处手写表格。
- **B. 消费仓先行统一，验证后回写**：先删除 registry 的 data-table（含 devbie CLI 生成快照中的对应条目），在 nightwatch-frontend 内完成统一受控表格组件并替换全部手写表格页面，验证通过后机械回写到 fewbie-modules registry。
- **C. 维持现状**：保留两种行为，不做统一。

## 决策

选 B。决定性理由：nightwatch 是 fewbie 生态的标杆宿主，承载着全部真实表格场景（服务端分页、服务端排序、状态壳），先在 nightwatch 内完成统一最稳妥——组件契约直接从真实用法中长出，验证通过后机械回写 registry。同时，新设计不应受到从未被任何宿主使用过的旧 data-table 实现影响：它的客户端自分页 API 若保留，会成为新组件的参照系包袱，因此先删除再统一，而不是在旧代码上改造。旧 data-table 零消费方，删除不产生任何兼容负担。

统一组件的契约要求：

- 列定义驱动，分页/排序为受控 props，状态由调用方持有；服务端分页与全量数据场景由同一组件承载，不做双模式 API。
- 分页/排序的互斥与必填关系由类型系统表达（判别联合），不做运行时兜底校验。
- 零宿主词汇，全部文案走 `labels` props；不引入宿主 i18n、router、transport。
- 状态壳（loading/error/empty/ready）与分页条复用 console-kit 既有原语，不另造第二套。

## 跨宿主 / 演进检验

- 统一组件不引用 nightwatch 任何实体、状态或枚举；任意宿主装配后传入列定义与 labels 即可使用。
- 服务端排序/分页的语义（0 基页码、sortOrder 参数）留在调用方，组件不感知数据来源与传输方式。
- 旧 ADR 中 data-table 仅作为物料举例出现（ADR-058/066/069/070），其治理的契约（快照机制、安装树、分类法、目录布局）不因删除一个物料而失效，不做 supersede。
- devbie CLI 快照（ADR-058）由生成脚本同步删除 data-table 条目，禁止手改快照。

## 影响

- fewbie-modules 删除 `packages/modules/data-table/`，README 引用同步清理。
- devbie `packages/fewbie-cli` 快照重新生成，引用 data-table 的测试同步修正。
- nightwatch-frontend 新增统一表格组件并替换 36 处手写表格页面，属宿主内重构，不改变任何后端 wire 契约。
- 回写后 registry 只存在一种表格行为；console-kit 保留分页原语与状态壳。
