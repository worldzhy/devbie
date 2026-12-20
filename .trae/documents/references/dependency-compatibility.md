# 依赖兼容矩阵（@devbie 包）

ADR-093 把三个数据存储适配器拆成独立 npm 包后，`@devbie/newbie`、`@devbie/newbie-cli` 与三个引擎包各自独立发版，版本不再同步走。本表是消费方升级前查的唯一入口：哪条组合是"声明范围"，哪条组合是"实测可用"，写清楚。

规则：只写有出处的行。peer 与依赖范围抄自各包 `package.json`；"实测"列只写有运行证据的组合，没有证据就明确标注，不用推断填充。

## 当前版本与声明范围

| 包 | 版本 | 依赖主包 | NestJS peer | 运行时依赖 |
| --- | --- | --- | --- | --- |
| `@devbie/newbie` | 1.22.0 | — | `@nestjs/axios` `^4 \|\| ^12`、`common` `^11 \|\| ^12`、`config` `^4 \|\| ^12`、`core` `^11 \|\| ^12`、`platform-express` `^11 \|\| ^12`、`swagger` `^11 \|\| ^12`、`throttler` `^6` | Prisma 7（`@prisma/client`、`@prisma/adapter-pg`）、`express` `^5`、`reflect-metadata` `^0.1.12 \|\| ^0.2`、`rxjs` `^7` |
| `@devbie/newbie-cli` | 1.29.0 | 独立（devDependency）；依赖 `@devbie/deploy-stack` `^1.0.0` | — | 模板装配与 `doctor` 校验；`deploy-stack render|plan` 命令组 |
| `@devbie/deploy-stack` | 1.1.0 | 独立（被 CLI 依赖，CLI 声明 `^1.0.0`，安装时解析到本版） | — | `ajv` `^6.15.0`（列 schema）、`yaml` `^2.9.1`（声明解析）；产物为值，无文件/网络/`docker` I/O（ADR-097 D2）。1.1.0 起渲染 `read_only`、`tmpfs`、`stopGrace`、`ulimits` 四个形状列 |
| `@devbie/newbie-redis` | 1.0.0 | `^1.22.0` | `common` `^11 \|\| ^12`、`config` `^4 \|\| ^12` | `ioredis` `^6` |
| `@devbie/newbie-mongo` | 1.0.0 | `^1.22.0` | `common` `^11 \|\| ^12`、`config` `^4 \|\| ^12` | `mongoose` `^7.8.12`、`@nestjs/mongoose` `^12.0.2` |
| `@devbie/newbie-clickhouse` | 1.0.0 | `^1.22.0` | `common` `^11 \|\| ^12`、`config` `^4 \|\| ^12` | `@clickhouse/client` `^1.24.1` |

## 实测组合

| 宿主 | 组合 | 证据 |
| --- | --- | --- |
| nightwatch-backend `dev@238c9d48` | `@devbie/newbie` 1.22.0 + `@devbie/newbie-cli` 1.27.0 + 三个引擎包 1.0.0 | 2026-12-19 用 CLI 1.27.0 跑 `newbie doctor`：0 error（registry 检查因容器无 GitHub 通路跳过，仅有 1 条提示） |
| newbie-starter `main@351eed11` + `@devbie/newbie-cli` 1.28.0 | 模板自带 `deploy/stack.yml` + `deploy/stack.schema.json` | 2026-12-21 用 CLI 1.28.0 跑 `npm run check:template`：`✓ Ownership registry is complete for every template file.`；`format:check` 绿；合并 main 后 `check:template-deps -w @devbie/newbie-cli` 输出 `No drift` |
| `@devbie/newbie-cli` 1.29.0 + `@devbie/deploy-stack` 1.0.0（2026-12-21 发布） | devbie dev `eec61a77`；newbie-starter dev `4150a6d` 锁 CLI 1.29.0 | 库 25 个行为测试 + CLI 276 个测试全绿；真实二进制对 starter 声明渲染三份产物后 `docker compose config -q` rc=0；`plan` 输出 `planId 7690b02d…` 与摘要行（空实例：images 6、recreated backend/caddy/frontend/postgres、envKeys 10、approvalRequired true）；`NEWBIE_TEMPLATE_PATH=<starter> check:template-deps` 输出 `No drift`（模板 main 合并前属本地核对） |

| `@devbie/newbie-cli` 1.29.0 + `@devbie/deploy-stack` 1.1.0（2026-12-21 发布） | nightwatch-backend dev `aa069a5d`（13 行 + 14 条边）+ newbie-starter dev `936aff0`（schema 四列） | 包级 26 个测试在干净 `node:24-alpine` 容器全绿；nightwatch 两环境 `deploy-stack render` 全通过、二次渲染字节一致（幂等），产物 `docker compose config -q` rc=0；`env.keys.json` 两侧键集相同。发布侧：packument 与 `latest` 约 5 分钟到位，`.tgz` 附件约 20 分钟后才可下载；期间误发过内容完全相同的 `1.1.1`，已 `deprecate`（消息指向 1.1.0）并把 `latest` 移回 1.1.0 |

其余组合（例如主包升到 1.23 后的搭配）目前**只有声明范围、没有实测证据**，不要当作已验证。

## CLI 能力门槛

| 能力 | 最低 CLI 版本 | 低于门槛的后果 |
| --- | --- | --- |
| 识别 `requires.resources` 并校验 datastore env 白名单（ADR-093 D4/D5） | 1.27.0 | 1.26.0 把带 `resources` 的模块判为 `requires.resources is not supported` 并跳过校验（2026-12-19 在 nightwatch-backend 实测），datastore 层不被检查 |
| 安装三个引擎包（`newbie modules add` 写依赖） | 1.26.0 | 旧 CLI 不认识引擎包，宿主需手工加依赖 |
| 模板归属登记 `deploy/stack.yml` / `deploy/stack.schema.json`（ADR-096） | 1.28.0 | 1.27.0 把这两个文件判为未登记，`npm run check:template` 报 `Template repository defect: template file(s) missing from the ownership registry`（2026-12-21 在 newbie-starter 实测） |
| 渲染与方案：`newbie deploy-stack render|plan`、`doctor` 校验声明（ADR-096 D5/D6、ADR-097 D4） | 1.29.0 | 1.28.0 没有该命令组，宿主 CI 无法渲染发布产物，`doctor` 也不检查声明；需同时装 `@devbie/deploy-stack`（1.29.0 起为 CLI 的运行时依赖） |
| 渲染 `read_only`、`tmpfs`、`stopGrace`、`ulimits` 四个形状列 | `@devbie/deploy-stack` 1.1.0 | 1.0.0 的列白名单不含这四列，声明校验直接失败；若绕过校验，渲染产物会丢掉加固项（`read_only` 缺失即容器可写根文件系统），所以这四列是"要么渲染出来、要么明确报错"，没有静默降级 |

## 已知风险

- `@devbie/newbie-mongo@1.0.0` 实际装 `mongoose@7.8.17`（`mongodb@5.9.2`），命中 SRV 重定向 critical。豁免理由见 [RELEASE_CHECKLIST.md](../../../RELEASE_CHECKLIST.md) 的「Waived audit findings」，修复里程碑登记在 [backlog.md](../backlog.md) 的「@devbie/newbie-mongo 的 mongoose 驱动 CVE」。在里程碑落地前，任何一次本仓发布都按该豁免处理。

## 维护规则

- 发布上表任一包后同步更新本表，并在「实测组合」补一行带日期的证据。
- 新增行必须来自真实依赖声明或真实运行记录；不得写"应该兼容"。
- 与 `RELEASE_CHECKLIST.md` 的交叉引用保持单一事实来源：范围写这里，发布步骤写清单。