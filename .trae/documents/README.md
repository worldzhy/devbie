# Devbie 框架设计文档

本工作区包含 newbie（后端框架）、fewbie（前端框架）、apits（codegen 工具）的设计文档。

nightwatch 项目通过各工作区内的 `devbie-docs-index.md` 关联引用本文档集。

文档按性质分桶组织：Living 设计文档在 `designs/`、ADR 在 `decisions/`、交付规格在 `specs/`、跨仓评审报告在 `reviews/`（`expert-review-*.md`）。

## 模板

- [adr-template.md](file:///Users/worldzhy/src/devbie/.trae/documents/adr-template.md) — ADR 模板

## 待办登记

- [backlog.md](file:///Users/worldzhy/src/devbie/.trae/documents/backlog.md) — 已确认但未排期的遗留项（只保留未办事项）

## 时点快照（reviews/）

跨仓评审（框架 + registry + 宿主）的报告落在 `reviews/`；单仓评审落该仓 `.trae/documents/reviews/`。文件名统一为 `expert-review-<日期>-roundN.md`。

规则：

- 报告是时点快照，只留结论与位置；某项是否还开着，以各仓 `backlog.md` 为准。
- 未修项在每个仓的 `backlog.md` 各记一行（不含报告正文），办结即删。
- 某轮全部关闭后报告不删除，也不移入 `specs/`。

已收录：

- [expert-review-2026-10-30-round2.md](file:///Users/worldzhy/src/devbie/.trae/documents/reviews/expert-review-2026-10-30-round2.md) — 第二轮全仓评审（14 P0 / 12 关键 P1 已复核）

## 设计文档（design/）

1. [newbie-framework-split-plan.md](file:///Users/worldzhy/src/devbie/.trae/documents/designs/newbie-framework-split-plan.md) — 框架包拆分与中心化管理（设计决议）
2. [fewbie-framework-design.md](file:///Users/worldzhy/src/devbie/.trae/documents/designs/fewbie-framework-design.md) — fewbie 前端框架设计决议（已随 packages/fewbie-cli 并入本仓）
3. [devbie-framework-roadmap.md](file:///Users/worldzhy/src/devbie/.trae/documents/designs/devbie-framework-roadmap.md) — v1 之后开发计划
4. [module-hub-design.md](file:///Users/worldzhy/src/devbie/.trae/documents/designs/module-hub-design.md) — module-hub 控制面设计（Phase C1，框架侧真源）
5. [harness-skill-layer-design.md](file:///Users/worldzhy/src/devbie/.trae/documents/designs/harness-skill-layer-design.md) — LLM 调用装配层（技能层）设计讨论（讨论中，D1/D3 未拍板）

## 架构决策记录（decisions/）

- [decisions/](file:///Users/worldzhy/src/devbie/.trae/documents/decisions) — ADR 目录（ADR-001 ~ ADR-107，编号取本仓序列，不复用不回填）

## 已归档工作产物（../specs/）

- [newbie-framework-split/implementation-plan.md](file:///Users/worldzhy/src/devbie/.trae/documents/specs/newbie-framework-split/implementation-plan.md) — 拆分计划实施记录（已交付，时点快照）
- [backend-monitor-nit/input.md](file:///Users/worldzhy/src/devbie/.trae/documents/specs/backend-monitor-nit/input.md) — backend-monitor 上报实现评审要点（历史输入）
