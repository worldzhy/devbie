# ADR-108: env group 的消费端——部署期拉取注入与 NW_ 键名切换

状态：已采纳
日期：2026-12-25
归属：devbie（SDK 读取与部署链契约）；starter 模板实施随 `template update` 承接
Supersedes: 无（落地 registry `aws-secrets-manager` README 的部署契约段落；对应 2026-11-09 D1 拍板 A 的上线后里程碑）
采纳记录（2026-12-25）：D2 已实施——`packages/newbie` 的 `newbie-factory.ts` 与 fewbie-starter 模板的 `instrumentation.ts` 改为 `NW_*` 优先、旧裸名回退（模板测试补 NW_ 优先用例；两个 starter 的 `.env.example` 注明）。D1 的部署期拉取注入暂缓：被监控应用的部署链（一键部署 ADR-038）仍搁置，没有可注入的消费端；落地时在部署脚本里按 `{ ...__platform, ...customEnv }` 扁平化注入（`__rotation` 永不注入）。B 方案的 `newbie secrets export-env` 回退命令未实现，随 D1 一起落地。

## 背景

- 写入侧已上线：`aws-secrets-manager` 的 env group（`nw/<projectId>/<groupId>/env`）文档形状 `{ customEnv, __platform, __rotation }`，PUT 拒绝与平台键同名的自定义键（409），平台键命名空间 `NW_*`（`PLATFORM_ENV_KEYS`：`NW_HEALTH_TOKEN/ENDPOINT`、`NW_HEARTBEAT_*`、`NW_FRONTEND_MONITOR_*`、`NW_MODULE_HUB_*`、`NW_BACKEND_MONITOR_*`）。README 的部署契约写明"部署扁平 `{ ...__platform, ...customEnv }` 注入进程环境"，但标注 documented, not implemented。
- 消费侧仍按旧裸名读取：`devbie/packages/newbie/src/newbie-factory.ts:213-295` 读 `BACKEND_MONITOR_ENDPOINT/TOKEN`、`HEARTBEAT_ENDPOINT/TOKEN`、`MODULE_HUB_ENDPOINT/TOKEN`、`HEALTH_ENDPOINT/TOKEN`；`fewbie-starter/src/instrumentation.ts:9-10` 读 `HEARTBEAT_ENDPOINT/TOKEN`；浏览器端用 `NEXT_PUBLIC_FRONTEND_MONITOR_*`（build-time）。
- 没有任何进程读取 env group 并注入：组 secret 写了无人消费，安装凭证（token/endpoint）不会到达被监控应用。

要决定的是：组 secret 如何到达应用（部署期拉取注入 vs 导出 .env），以及平台键（`NW_*`）与 SDK 旧裸名如何切换。

## 候选方案

| 方案 | 做法 | 判定 |
| --- | --- | --- |
| A | 部署期拉取注入：部署脚本/主机入口在容器启动前从 AWS 拉组 secret，按 `{ ...__platform, ...customEnv }` 扁平化写 env 文件，容器以它启动 | **采纳** |
| B | 导出 .env：`newbie secrets export-env` 生成 .env 供操作者手动放置 | 作为离线/回退工具保留，不作为主路径 |
| C | 进程内 SDK 拉取：应用启动时经 API 拉取 | 否决：应用需平台凭据、启动依赖网络、每个 collector 都要改 |

键名切换：

| 方案 | 做法 | 判定 |
| --- | --- | --- |
| 1 | 直接切 `NW_*`（SDK/模板一次性改，旧名不再读） | 否决：自托管/其他宿主仍设旧名，升级即断监控 |
| 2 | SDK 双读：`NW_*` 优先、旧裸名回退（过渡期）；模板改 `NW_*`；一个发布周期后另立 ADR 删旧名 | 采纳 |

## 决策（提案）

### D1. 部署期拉取注入（主路径）

- 部署链在容器启动前读取目标应用的 env group（由部署脚本按项目凭证解析），扁平化 `{ ...__platform, ...customEnv }` 写临时 env 文件（权限 0600，不落镜像/不进 git），容器以 `env_file` 启动；`__rotation` 永不注入。
- 失败回退：拉取失败时 **fail closed**——默认报错并保留上次 env 文件；`customEnv` 缺失可空，`__platform` 缺失则监控关闭但应用可启动（与 SDK 的 no-op 语义一致）。
- 缓存/刷新：部署期一次拉取；轮换后需重新部署或重启（不在本 ADR 内做定时刷新）。
- 审计：拉取动作写部署日志（不含值）；平台侧读取已有 `env_group.value_read` 审计（若经 API 读）。

### D2. 键名切换（SDK 双读）

- SDK（`@devbie/newbie`、`@devbie/fewbie-cli` 模板的 instrumentation）读取优先级：`NW_<KIND>_ENDPOINT/TOKEN` → 旧裸名 `<KIND>_ENDPOINT/TOKEN`；两者都缺失则 no-op（既有语义）。
- 模板（newbie-starter / fewbie-starter）的 `.env.example` 与 instrumentation 改为 `NW_*`。
- 浏览器端 `NEXT_PUBLIC_FRONTEND_MONITOR_*` 是 build-time 内联，不参与运行时注入；env group 的 `NW_FRONTEND_MONITOR_*` 供服务端使用或经运行时配置下发——实施时定（提案：前端沿用 `NEXT_PUBLIC_*`，env group 的 `NW_FRONTEND_MONITOR_*` 保留给服务端 SDK）。
- 旧裸名读取在双读过渡后另立 ADR 清理（不在此删除）。

### D3. 宿主侧不变

nightwatch-backend 的 `PLATFORM_ENV_KEYS` 与 env group 写入路径已就位；本 ADR 只定消费端契约（部署脚本 + SDK + 模板），不改写入侧。

## 跨宿主 / 演进检验

- 契约在 devbie（SDK 与部署链模板），starter 模板随 `template update` 承接；`NW_` 前缀与组 secret 形状是模块契约（aws-secrets-manager README），无宿主专属概念。
- 任意宿主按"部署期拉取 + 扁平注入"实现即可，不绑定 nightwatch 的 AWS 账号结构（项目凭证由宿主提供）。

## 影响

- devbie：`packages/newbie/src/newbie-factory.ts`（双读）、fewbie 模板 `instrumentation.ts`、两个 starter 的 deploy 脚本/env 文件生成、`newbie secrets export-env` 回退命令（可选）。
- starter：`.env.example` 键名、instrumentation、部署脚本；nightwatch-backend 的 `deploy/` 与 compose 承接注入（如走其部署链）。
- 验证：双读单测、模板 `check:template`、nightwatch 部署窗口内 staging 验证（组 secret 注入后 collector 上报成功）。
