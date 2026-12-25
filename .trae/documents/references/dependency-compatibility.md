# 依赖兼容矩阵（@devbie 包）

ADR-093 把三个数据存储适配器拆成独立 npm 包后，`@devbie/newbie`、`@devbie/newbie-cli` 与三个引擎包各自独立发版，版本不再同步走。本表是消费方升级前查的唯一入口：哪条组合是"声明范围"，哪条组合是"实测可用"，写清楚。

规则：只写有出处的行。peer 与依赖范围抄自各包 `package.json`；"实测"列只写有运行证据的组合，没有证据就明确标注，不用推断填充。

## 当前版本与声明范围

| 包 | 版本 | 依赖主包 | NestJS peer | 运行时依赖 |
| --- | --- | --- | --- | --- |
| `@devbie/newbie` | 1.25.0 | — | `@nestjs/axios` `^4 \|\| ^12`、`common` `^11 \|\| ^12`、`config` `^4 \|\| ^12`、`core` `^11 \|\| ^12`、`platform-express` `^11 \|\| ^12`、`swagger` `^11 \|\| ^12`、`throttler` `^6` | Prisma 7（`@prisma/client`、`@prisma/adapter-pg`）、`express` `^5`、`reflect-metadata` `^0.1.12 \|\| ^0.2`、`rxjs` `^7`；1.23.0 起 `newbie-factory` 优先读 `NW_*` env-group 键、旧裸名回退（ADR-108 D2）；1.24.0 起 backend-monitor 探针上报 `runtime: "newbie"` 并在优雅停机时经 `BackendMonitoringHandle.stop()` flush 尾批（newbie-modules ADR-097）；1.25.0 起 `HttpExceptionFilter`（5xx）与 `AllExceptionFilter` 调 `observeBackendMonitorException` 补守卫阶段异常（依赖 `@devbie/backend-monitor-sdk` `^1.5.0`，newbie-modules ADR-099） |
| `@devbie/newbie-cli` | 1.37.0 | 独立（devDependency）；依赖 `@devbie/deploy-stack` `^1.8.0` | — | 模板装配与 `doctor` 校验；`deploy-stack render|release|image-reference` 命令组（1.30.0 起 `plan` 退役，1.31.0 起增 `image-reference`，1.32.0 起按清单读回上一版 bundle 并逐文件校验，1.33.0 随 deploy-stack 1.6.0 改读 `members.json`，1.34.0 起 `render`/`release` 增 `--built-source`、`release` 增 `--previous-source`，1.35.0 随 deploy-stack 1.8.0 输出快照式变化清单；1.35.1 修正 1.35.0 仍声明 `deploy-stack ^1.6.0` 的依赖范围；1.36.0 把 `.github/workflows/release.yml` 与 `.github/workflows/deploy.yml` 登记为 `template-shipped-host-owned`，受管文件 35 → 37，ADR-105；1.37.0 把 `deploy/host/install-host.sh` 登记为 `template-shipped-host-owned`，受管文件 37 → 38，ADR-106） |
| `@devbie/deploy-stack` | 1.8.0 | 独立（被 CLI 依赖，CLI 声明 `^1.8.0`） | — | `ajv` `^6.15.0`（列 schema）、`yaml` `^2.9.1`（声明解析）；产物为值，无文件/网络/`docker` I/O（ADR-097 D2）。1.1.0 起渲染 `read_only`、`tmpfs`、`stopGrace`、`ulimits` 四个形状列；1.2.0 起按 ADR-098 产出四成员 bundle 与 `releaseId`（`planRelease` / `planId` 删除）；1.3.0 起按 ADR-099 增 `runtimeImages` 段与第五个成员；1.4.0 起按 ADR-100 提供索引换算（`imageReferenceFromIndex`）并校验渲染引用的摘要形态；1.6.0 起按 ADR-101 增 `members.json`（第六个成员，列出其余五个的 `path` + `sha256`；1.5.0 曾名 `manifest.json`，因与 `release.json`、备份清单同名而改），`releaseId` 改为该清单的摘要，`computeReleaseId` 的入参从文件数组变为清单，新增 `bundleMembersOf` / `verifyBundle`；1.7.0 起按 ADR-103 输出 `changes[]` / `coverage` 并把发布事实升到 `schemaVersion: 2`（built 带仓库与提交，pulled 带版本标签）；1.8.0 起按 ADR-104 把每条改成两侧快照 `{kind, subject, before, after}`、`coverage` 增 `baseline`、`configFields` 改用 compose 键集合 |
| `@devbie/newbie-redis` | 1.0.0 | `^1.22.0` | `common` `^11 \|\| ^12`、`config` `^4 \|\| ^12` | `ioredis` `^6` |
| `@devbie/newbie-mongo` | 1.0.0 | `^1.22.0` | `common` `^11 \|\| ^12`、`config` `^4 \|\| ^12` | `mongoose` `^7.8.12`、`@nestjs/mongoose` `^12.0.2` |
| `@devbie/newbie-clickhouse` | 1.0.0 | `^1.22.0` | `common` `^11 \|\| ^12`、`config` `^4 \|\| ^12` | `@clickhouse/client` `^1.24.1` |
| `@devbie/backend-monitor-sdk` | 1.5.0 | — | 可选 peer：`@nestjs/common` `^11 \|\| ^12`、`@nestjs/core` `^11 \|\| ^12`、`express` `^5`、`rxjs` `^7`（仅在用 `/nest` 适配器时需要） | 零运行时依赖（原生 `fetch`，Node >= 20）；1.4.0 起采集 `uncaughtException`（含默认模式 unhandled rejection）并以 `AsyncLocalStorage` 关联 `requestId`、`stop()` 异步排空队列、每批携带 `droppedEvents` / `failedBatches` 累计计数、支持 `runtime` 选项、错误事件带 `cause` 链（newbie-modules ADR-097）；1.5.0 起未匹配路由的 `route` 归一化（数字/UUID 段 → `:id`）并导出 `observeBackendMonitorException` 观测钩子（按异常对象去重，newbie-modules ADR-099） |

## 实测组合

| 宿主 | 组合 | 证据 |
| --- | --- | --- |
| nightwatch-backend `dev@dc1ecbf8` | `@devbie/newbie-cli` 1.35.1 + `@devbie/deploy-stack` 1.8.0（宿主 devDependency 升 `^1.35.1`） | 2026-12-23 用发布出来的 CLI 跑 `deploy-stack release --env staging`（宿主 `deploy/tools/release-facts.mjs` 现产 `schemaVersion: 2`，七个 built 镜像各带 `--built-source`，上一份侧挂经 `--previous-source` 读入）：`baseline: previous-release`，`before` 侧取到上一份的提交与摘要，同提交重建只出一条 `repository` 条目；无上一份时 `baseline: none`、全部条目 `before: null`。`npx --no-install newbie --version` = 1.35.1 |
| `@devbie/newbie-cli` 1.36.0（2026-12-23 发布，ADR-105） | devbie dev `8a7208c0` + newbie-starter dev `b14f531`（模板锁 CLI 1.36.0） | 干净重建（删 `dist` 与 tsbuildinfo）后 newbie-cli 277 个测试全绿，`prettier --check` 通过，`npm audit --omit=dev --workspaces` 报 `found 0 vulnerabilities`；starter 用发布出来的 1.36.0 跑 `npm run check:template` → `✓ Ownership registry is complete for every template file.`（1.35.1 时同一条命令报两条 workflow 未登记），`format:check` 绿。`check:template-deps -w @devbie/newbie-cli` 仍报模板 main 锁 1.35.1——该脚本克隆默认分支，dev→main 合并后才会绿。发布侧：`latest` 约 +105 秒指向 1.36.0，`.tgz` 同期 200 且可解压 |
| `@devbie/newbie-cli` 1.37.0（2026-12-24 发布，ADR-106） | devbie dev（本次提交）+ newbie-starter dev（模板锁 CLI 1.37.0） | 干净重建（删 `dist` 与 tsbuildinfo）后 newbie-cli 277 个测试全绿，`prettier --check` 通过，`npm audit --omit=dev --workspaces` 报 `found 0 vulnerabilities`；starter 用发布出来的 1.37.0 跑 `npm run check:template` → `✓ Ownership registry is complete for every template file.`（`npx newbie --version` = 1.37.0），`prettier --check .` 绿，四个 deploy 行为测试（含新增 `registry-login.test.sh` 19 条断言）全绿，24 个 workflow `run` 块与 `deploy/host/*.sh`、`deploy/scripts/*.sh` 全部 `bash -n` 通过。发布侧：`latest` 约 +2 分钟指向 1.37.0，`.tgz` 约 +5.5 分钟才 200（附件滞后，与 1.1.0 事故同型），期间未重发。`check:template-deps` 仍报模板 main 锁 1.36.0——dev→main 合并后才会绿 |
| `@devbie/newbie` 1.23.0（2026-12-25 发布，ADR-108 D2） | devbie dev `d7b94b95`；newbie-starter dev 与 nightwatch-backend dev 的 pin 升 `^1.23.0` | 干净重建（删 `dist` 与 tsbuildinfo）后 newbie 70 个测试全绿，`npm audit --omit=dev --workspaces` 报 `found 0 vulnerabilities`；发布 tarball 的 `dist/newbie-factory.js` 含 `NW_HEARTBEAT_ENDPOINT` 等 `NW_*` 双读（grep 命中）。发布侧：`latest` 约 +3 分钟指向 1.23.0，`.tgz` 附件约 +6 分钟才 200（附件滞后，按清单等待、未重发），解包 `dist/newbie-factory.js` 的 `NW_HEARTBEAT_ENDPOINT` grep 命中。`check:template-deps` 仍报模板 main 锁 `^1.22.0`——newbie-starter dev→main 合并后转绿 |
| `@devbie/backend-monitor-sdk` 1.4.0 + `@devbie/newbie` 1.24.0（2026-12-26 发布，newbie-modules ADR-097） | devbie dev `099dc085`（发布提交）；newbie-starter dev `4c67ac1` 与 nightwatch-backend dev `293d833a` 升 `^1.24.0` 并锁 newbie 1.24.0 / sdk 1.4.0；nightwatch-backend 装配 registry `bb24fa0a` + PG 迁移 `20261226040000_backend_monitor_agent_self_observability`（本地 48 迁移 up to date） | 干净重建（删 `dist` 与 tsbuildinfo）后 sdk 37 个测试 + newbie 70 个测试全绿，`prettier --check` 通过，`npm audit --omit=dev --workspaces` 报 `found 0 vulnerabilities`。nightwatch-backend：`tsc --noEmit` 干净、模块 5 个测试通过、`nest build` 通过、`newbie doctor` 0 error（registry 离线 1 notice）、`modules apply` 的 provenance 核对通过。发布侧：`latest` 约 +105 秒指向 1.4.0 / 1.24.0，两个 `.tgz` 约 +6 分钟才 200（附件滞后，按清单等待、未重发）；解包 tarball 核对 SDK 含 `dist/request-context.js`、newbie 含 `runtime: "newbie"` 与 `onBeforeExit` 钩子。`NEWBIE_TEMPLATE_PATH` 本地核对 starter dev：`No drift`；默认克隆模板 main 仍锁 `^1.23.0`——newbie-starter dev→main 合并后转绿 |
| nightwatch-backend `dev@238c9d48` | `@devbie/newbie` 1.22.0 + `@devbie/newbie-cli` 1.27.0 + 三个引擎包 1.0.0 | 2026-12-19 用 CLI 1.27.0 跑 `newbie doctor`：0 error（registry 检查因容器无 GitHub 通路跳过，仅有 1 条提示） |
| newbie-starter `main@351eed11` + `@devbie/newbie-cli` 1.28.0 | 模板自带 `deploy/stack.yml` + `deploy/stack.schema.json` | 2026-12-21 用 CLI 1.28.0 跑 `npm run check:template`：`✓ Ownership registry is complete for every template file.`；`format:check` 绿；合并 main 后 `check:template-deps -w @devbie/newbie-cli` 输出 `No drift` |
| `@devbie/newbie-cli` 1.29.0 + `@devbie/deploy-stack` 1.0.0（2026-12-21 发布） | devbie dev `eec61a77`；newbie-starter dev `4150a6d` 锁 CLI 1.29.0 | 库 25 个行为测试 + CLI 276 个测试全绿；真实二进制对 starter 声明渲染三份产物后 `docker compose config -q` rc=0；`plan` 输出 `planId 7690b02d…` 与摘要行（空实例：images 6、recreated backend/caddy/frontend/postgres、envKeys 10、approvalRequired true）；`NEWBIE_TEMPLATE_PATH=<starter> check:template-deps` 输出 `No drift`（模板 main 合并前属本地核对） |

| `@devbie/newbie-cli` 1.29.0 + `@devbie/deploy-stack` 1.1.0（2026-12-21 发布） | nightwatch-backend dev `aa069a5d`（13 行 + 14 条边）+ newbie-starter dev `936aff0`（schema 四列） | 包级 26 个测试在干净 `node:24-alpine` 容器全绿；nightwatch 两环境 `deploy-stack render` 全通过、二次渲染字节一致（幂等），产物 `docker compose config -q` rc=0；`env.keys.json` 两侧键集相同。发布侧：packument 与 `latest` 约 5 分钟到位，`.tgz` 附件约 20 分钟后才可下载；期间误发过内容完全相同的 `1.1.1`，已 `deprecate`（消息指向 1.1.0）并把 `latest` 移回 1.1.0 |

| `@devbie/newbie-cli` 1.30.1 + `@devbie/deploy-stack` 1.2.0（2026-12-21 发布，ADR-098） | devbie dev `faaef889`（1.30.1 依赖收窄）+ newbie-starter dev `5cb0bec`（锁 CLI 1.30.1 / deploy-stack 1.2.0）；包级测试 31（deploy-stack 全量）+ 277（newbie-cli 全量） | 干净重建后 `npm test -w` 两个包全绿，`prettier --check` / `eslint` / `tsc` 通过；bundle 契约行为测试覆盖四成员与 `releaseId` 复算、`release.json` 镜像投影与 `compose.yml` 一致、预览 diff（含无上一版与自身对比）；预览产出的统一 diff 逐 hunk 回放可精确重建新 `compose.yml`。发布侧：两个 `.tgz` 在约 6 分钟后可下载并成功解压；`1.30.0` 的 `latest` 发布后与 tarball 同步到位，但依赖仍写 `^1.0.0`，故补发 `1.30.1`（收窄为 `^1.2.0`），其 metadata 约 3 分钟、tarball 约 6 分钟到位。`1.1.1` 的 deprecate 消息仍在位 |

| `@devbie/newbie-cli` 1.31.0 + `@devbie/deploy-stack` 1.4.0（2026-12-22 发布，ADR-100 框架侧） | devbie dev `1e5f9624` + newbie-starter dev 锁 CLI 1.31.0 / deploy-stack 1.4.0；包级测试 49（deploy-stack）+ 274（newbie-cli） | 干净重建（删 `dist` 与 tsbuildinfo）后两包 build 与全量测试全绿，`prettier --check` / `eslint` / `tsc` 通过，`npm audit --omit=dev --workspaces` 只剩已豁免的 mongoose/mongodb 链；CLI 冒烟：ECR 形状的索引 JSON 经 stdin 输出 `…nightwatch-web-scanner@sha256:2d944071…`（exit 0），多平台索引与非 JSON 输入均 exit 1 并点名原因。发布侧：`latest` 与两个 `.tgz` 在约 +90 秒到位并成功解压。宿主流水线接入（阶段 2–5）尚未开始 |

| `@devbie/newbie-cli` 1.33.0 + `@devbie/deploy-stack` 1.6.0（2026-12-22 发布，ADR-101 框架侧） | devbie dev `0bae2a5e`；宿主接入（newbie-starter / nightwatch-backend）尚未开始 | 干净重建（删 `dist` 与 tsbuildinfo）后两包 build 与全量测试全绿（deploy-stack 51、newbie-cli 275），`prettier --check` / `eslint` 通过，`npm audit --omit=dev --workspaces` 只剩已豁免的 mongoose/mongodb 链；bundle 行为测试覆盖清单摘要自证、逐文件哈希校验、篡改成员与未知 `schemaVersion` 的报错、CLI 拒绝缺 `manifest.json` 的旧档与目录名不符的 bundle。发布侧：`latest` 约 +150 秒指向 1.5.0 / 1.32.0，两个 `.tgz` 在该时点仍 404（附件滞后），按清单等待 |

其余组合（例如主包升到 1.23 后的搭配）目前**只有声明范围、没有实测证据**，不要当作已验证。

## CLI 能力门槛

| 能力 | 最低 CLI 版本 | 低于门槛的后果 |
| --- | --- | --- |
| 识别 `requires.resources` 并校验 datastore env 白名单（ADR-093 D4/D5） | 1.27.0 | 1.26.0 把带 `resources` 的模块判为 `requires.resources is not supported` 并跳过校验（2026-12-19 在 nightwatch-backend 实测），datastore 层不被检查 |
| 安装三个引擎包（`newbie modules add` 写依赖） | 1.26.0 | 旧 CLI 不认识引擎包，宿主需手工加依赖 |
| 模板归属登记 `deploy/stack.yml` / `deploy/stack.schema.json`（ADR-096） | 1.28.0 | 1.27.0 把这两个文件判为未登记，`npm run check:template` 报 `Template repository defect: template file(s) missing from the ownership registry`（2026-12-21 在 newbie-starter 实测） |
| 模板归属登记 `deploy/host/install-host.sh`（ADR-106） | 1.37.0 | 1.36.0 把该宿主入口判为未登记，`npm run check:template` 同样报 `Template repository defect`，宿主 CI 红 |
| 渲染与方案：`newbie deploy-stack render|plan`、`doctor` 校验声明（ADR-096 D5/D6、ADR-097 D4） | 1.29.0 | 1.28.0 没有该命令组，宿主 CI 无法渲染发布产物，`doctor` 也不检查声明；需同时装 `@devbie/deploy-stack`（1.29.0 起为 CLI 的运行时依赖） |
| 渲染 `read_only`、`tmpfs`、`stopGrace`、`ulimits` 四个形状列 | `@devbie/deploy-stack` 1.1.0 | 1.0.0 的列白名单不含这四列，声明校验直接失败；若绕过校验，渲染产物会丢掉加固项（`read_only` 缺失即容器可写根文件系统），所以这四列是"要么渲染出来、要么明确报错"，没有静默降级 |
| 发布身份：`newbie deploy-stack release`（四成员 bundle + `releaseId`，ADR-098 D1/D2） | 1.30.1（`@devbie/deploy-stack` `^1.2.0`） | 1.29.0 只有 `plan`：`--observed` / `--issued-at` / `--ttl` 已随 1.30.x 删除，旧脚本调用 `plan` 会报未知命令；1.30.0 声明的是 `^1.0.0`，锁在旧版 deploy-stack 的消费者会拿到缺 `assembleRelease` 的 1.x，1.30.1 起收窄为 `^1.2.0`，按 ADR-098 切流水线必须用 1.30.1+ |
| 镜像索引换算：`newbie deploy-stack image-reference`（ADR-100 D2） | 1.31.0（`@devbie/deploy-stack` `^1.4.0`） | 1.30.x 没有该子命令，流水线无法把注册表返回的索引换成镜像摘要；1.4.0 之前的渲染层也不校验引用形态，`ghcr.io/app:1` 或短摘要会被直接写进 `compose.yml` 与 `release.json`，apply 时才在 `docker compose` 处失败 |
| 变化清单：`preview.changes[]` / `preview.coverage`（ADR-103 / ADR-104） | 1.35.1（`@devbie/deploy-stack` `^1.8.0`；1.35.0 已 deprecated） | 1.34.0 及以前没有 `changes` / `coverage`，通知只能读五轴投影；1.35.0 的 CLI 依赖仍写 `^1.6.0`，锁在旧 deploy-stack 的消费者会拿到缺该契约的 1.6.x，因此按 ADR-098 的 1.30.0 先例把 1.35.0 标 deprecated、改走 1.35.1；1.35.0 起发布事实只认 `schemaVersion: 2`（v1 直接失败），`release` 对每个 built 镜像要求 `--built-source <name>=<repository>@<commit>`，缺一条就拒绝组装。宿主侧必须同窗口落地：事实脚本产 v2、流水线补 `--built-source` / `--previous-source`、归档侧挂的 `facts` 写成 CLI 归一化后的形状（built 条目带 `repository` / `commit`），否则下一份发布的 `before` 恒为 `null` |

## 已知风险

- `@devbie/newbie-mongo@1.0.0` 实际装 `mongoose@7.8.17`（`mongodb@5.9.2`），命中 SRV 重定向 critical。豁免理由见 [RELEASE_CHECKLIST.md](../../../RELEASE_CHECKLIST.md) 的「Waived audit findings」，修复里程碑登记在 [backlog.md](../backlog.md) 的「@devbie/newbie-mongo 的 mongoose 驱动 CVE」。在里程碑落地前，任何一次本仓发布都按该豁免处理。

## 维护规则

- 发布上表任一包后同步更新本表，并在「实测组合」补一行带日期的证据。
- 新增行必须来自真实依赖声明或真实运行记录；不得写"应该兼容"。
- 与 `RELEASE_CHECKLIST.md` 的交叉引用保持单一事实来源：范围写这里，发布步骤写清单。