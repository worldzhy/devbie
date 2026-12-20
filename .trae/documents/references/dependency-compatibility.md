# 依赖兼容矩阵（@devbie 包）

ADR-093 把三个数据存储适配器拆成独立 npm 包后，`@devbie/newbie`、`@devbie/newbie-cli` 与三个引擎包各自独立发版，版本不再同步走。本表是消费方升级前查的唯一入口：哪条组合是"声明范围"，哪条组合是"实测可用"，写清楚。

规则：只写有出处的行。peer 与依赖范围抄自各包 `package.json`；"实测"列只写有运行证据的组合，没有证据就明确标注，不用推断填充。

## 当前版本与声明范围

| 包 | 版本 | 依赖主包 | NestJS peer | 运行时依赖 |
| --- | --- | --- | --- | --- |
| `@devbie/newbie` | 1.22.0 | — | `@nestjs/axios` `^4 \|\| ^12`、`common` `^11 \|\| ^12`、`config` `^4 \|\| ^12`、`core` `^11 \|\| ^12`、`platform-express` `^11 \|\| ^12`、`swagger` `^11 \|\| ^12`、`throttler` `^6` | Prisma 7（`@prisma/client`、`@prisma/adapter-pg`）、`express` `^5`、`reflect-metadata` `^0.1.12 \|\| ^0.2`、`rxjs` `^7` |
| `@devbie/newbie-cli` | 1.28.0 | 独立（devDependency） | — | 模板装配与 `doctor` 校验 |
| `@devbie/newbie-redis` | 1.0.0 | `^1.22.0` | `common` `^11 \|\| ^12`、`config` `^4 \|\| ^12` | `ioredis` `^6` |
| `@devbie/newbie-mongo` | 1.0.0 | `^1.22.0` | `common` `^11 \|\| ^12`、`config` `^4 \|\| ^12` | `mongoose` `^7.8.12`、`@nestjs/mongoose` `^12.0.2` |
| `@devbie/newbie-clickhouse` | 1.0.0 | `^1.22.0` | `common` `^11 \|\| ^12`、`config` `^4 \|\| ^12` | `@clickhouse/client` `^1.24.1` |

## 实测组合

| 宿主 | 组合 | 证据 |
| --- | --- | --- |
| nightwatch-backend `dev@238c9d48` | `@devbie/newbie` 1.22.0 + `@devbie/newbie-cli` 1.27.0 + 三个引擎包 1.0.0 | 2026-12-19 用 CLI 1.27.0 跑 `newbie doctor`：0 error（registry 检查因容器无 GitHub 通路跳过，仅有 1 条提示） |
| newbie-starter `main@351eed11` + `@devbie/newbie-cli` 1.28.0 | 模板自带 `deploy/stack.yml` + `deploy/stack.schema.json` | 2026-12-21 用 CLI 1.28.0 跑 `npm run check:template`：`✓ Ownership registry is complete for every template file.`；`format:check` 绿；合并 main 后 `check:template-deps -w @devbie/newbie-cli` 输出 `No drift` |

其余组合（例如主包升到 1.23 后的搭配）目前**只有声明范围、没有实测证据**，不要当作已验证。

## CLI 能力门槛

| 能力 | 最低 CLI 版本 | 低于门槛的后果 |
| --- | --- | --- |
| 识别 `requires.resources` 并校验 datastore env 白名单（ADR-093 D4/D5） | 1.27.0 | 1.26.0 把带 `resources` 的模块判为 `requires.resources is not supported` 并跳过校验（2026-12-19 在 nightwatch-backend 实测），datastore 层不被检查 |
| 安装三个引擎包（`newbie modules add` 写依赖） | 1.26.0 | 旧 CLI 不认识引擎包，宿主需手工加依赖 |
| 模板归属登记 `deploy/stack.yml` / `deploy/stack.schema.json`（ADR-096） | 1.28.0 | 1.27.0 把这两个文件判为未登记，`npm run check:template` 报 `Template repository defect: template file(s) missing from the ownership registry`（2026-12-21 在 newbie-starter 实测） |

## 已知风险

- `@devbie/newbie-mongo@1.0.0` 实际装 `mongoose@7.8.17`（`mongodb@5.9.2`），命中 SRV 重定向 critical。豁免理由见 [RELEASE_CHECKLIST.md](../../../RELEASE_CHECKLIST.md) 的「Waived audit findings」，修复里程碑登记在 [backlog.md](../backlog.md) 的「@devbie/newbie-mongo 的 mongoose 驱动 CVE」。在里程碑落地前，任何一次本仓发布都按该豁免处理。

## 维护规则

- 发布上表任一包后同步更新本表，并在「实测组合」补一行带日期的证据。
- 新增行必须来自真实依赖声明或真实运行记录；不得写"应该兼容"。
- 与 `RELEASE_CHECKLIST.md` 的交叉引用保持单一事实来源：范围写这里，发布步骤写清单。