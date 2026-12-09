# Developer Evaluation：按周/月/季度手动评估重构

## Context

采集器已经持续上报带时间戳的证据，管理员手工创建 COLLECTION / REVIEW Period、维护 UPCOMING / ACTIVE / CLOSED 状态与产品流程不符。本次清理 Period 配置及状态机，将 Settings 收敛为 Rubric 与评估频率；成员详情的 Evaluate 仅评估最近一个已经结束的完整自然周期。

已确认：仅手动触发；默认每月；历史 Period 及关联声明直接清理；固定时区 Asia/Shanghai；不新增自动调度任务，不保留人工 Period CRUD。

## 核心契约

- 新增模块单例设置 `WorkEvaluationSettings`：`cadence = WEEKLY | MONTHLY | QUARTERLY`，默认 `MONTHLY`。
- 周期是服务端按 Asia/Shanghai 自然日历即时计算的值对象，不建 Cycle 管理表：
  - WEEKLY：上一个周一至本周一；
  - MONTHLY：上一个自然月；
  - QUARTERLY：上一个自然季度；
  - 窗口统一为 `[windowStart, windowEnd)`。
- `GET /work-evaluation/settings` 返回 cadence 及当前应评估的窗口；`PUT` 仅修改 cadence。
- `POST /work-evaluation/runs` 只接收 `developerId` 与可选 config，不再接收 `periodId`。服务端重新计算窗口，禁止客户端指定任意时间。
- 窗口的 key/start/end 写入 Run 的 judgmentConfig 供审计和证据查询；不增加调度幂等键，允许管理员对同一完整窗口显式再次评估。
- 每次准入自动选择 developer kind 最新已发布 Rubric，EvaluationRun 继续保存 ruleSetVersionId；无已发布版本时同步拒绝。
- 证据采集只按原始时间戳入库，不在 ingest 时归属 Period；评估时按 Run 窗口过滤。结果 endorse / overrule 审核保持不变。

## 实施步骤

### 1. ADR 与数据清理

- 新增 `nightwatch-backend ADR-087`，记录 cadence、完整窗口、最新 Rubric、无自动调度及旧数据清理决策，并标注被替代的旧 Period 契约。
- 修改 `prisma/models/work-evaluation.prisma`、装配后的 `prisma/schema.prisma`：
  - 新增 Settings 与 cadence enum；
  - 删除 WorkEvaluationPeriod、PeriodType/Status 及 Session.collectionPeriodId 关系；Session 证据本身保留；
  - HomeGround 改为 `developerId` 唯一的持续声明，删除旧 collectionPeriodId 关联及旧声明数据。
- 用 `npx prisma migrate dev --name work-evaluation-cadence` 生成前向迁移并提交 `prisma/migrations/**`；生产只走 migrate deploy，禁止 db push。

### 2. 后端服务与 API

- 用 `WorkEvaluationSettingsService` / 周期窗口计算替换 `work-evaluation-period.service.ts`，集中处理周/月/季度和跨年边界。
- `work-evaluation-run.service.ts`：StartInput 删除 periodId，准入时读取 cadence、计算最近完整窗口并写入 runConfig。
- `work-evaluation-criteria.provider.ts`：从 Period pin 改为确定性选择最新 published Rubric。
- `work-evaluation-run-config.ts`、EvidenceProvider、JudgmentService/Tools、Copilot 工具：periodId 查询全部改为 runConfig 的窗口过滤。
- `work-evaluation-evidence.service.ts`：删除 ingest 的 Period 查询与字段写入；Session 查询按窗口和 developerId 过滤。
- HomeGround DTO/服务去掉 collectionPeriodId，按成员读取和声明；声明仍校验 criterionKey，评分时不把 HomeGround 当作分数。
- Controller/DTO：删除 Period CRUD、状态切换和无效 query 类型，新增 Settings GET/PUT；权限从 WorkEvaluationPeriod 收敛到 WorkEvaluationSettings。
- 不修改通用 evaluation skeleton 的幂等或其他模块运行语义。

### 3. 前端清理

- Settings 导航改为 `Rubric`、`Cadence`；删除 `periods-manager.tsx`、Period badges、相关 query keys 与中英文案。
- 新增轻量 Cadence 表单，仅选择每周/每月/每季度并保存；该路由无 New 按钮，Rubric 的 Header New Rubric Version 保持不变。
- `dispatch-run-dialog.tsx` 不再查询/选择 Period；显示固定成员、Settings 返回的完整窗口，提交仅 developerId。
- Evaluations/结果详情展示 Run 保存的窗口信息；保留原有结果审核。
- 后端启动后运行 `npm run apits`，生成 API 只保留本任务相关的 work-evaluation diff；清理失效 i18n 和引用。

### 4. Registry 同步

- 消费仓全部验证后，将 work-evaluation 模块、Prisma fragment 与测试机械 back-port 到 `newbie-modules/packages/modules/work-evaluation`。
- `diff -rq` 为空为完成；registry 不重复运行测试或格式化。
- 宿主 scheduled-jobs 不新增任务；不回写与本任务无关的生成 API 变化。

## 验证

- 单测：周/月/季度、跨年、闰月、Asia/Shanghai 的 UTC 半开边界；默认 MONTHLY 与 cadence 修改；最新 Rubric 选择和无 published 版本拒绝。
- Run：请求不含 periodId；保存正确窗口；Evidence/Judgment 只读取窗口内数据；同一窗口允许显式再次运行；结果审核不受影响。
- 迁移：旧 Period/enum/外键删除，Session 证据与既有 Run/Result 保留，HomeGround 旧声明清理；`migrate diff --exit-code` 无漂移。
- 后端：相关测试、ESLint、build、permission coverage；前端：TypeScript、ESLint、i18n、Prettier。
- 浏览器：Settings 修改三种频率；Rubric 创建弹窗；成员 Evaluate 显示最近完整窗口且无 Period 选择器；发起测试运行并核对 Run config/窗口，最后清理测试成员与运行数据。
