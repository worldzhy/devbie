# ADR-080：部署脚本按服务版本钉契约

状态：已采纳（2026-12-05 用户拍板决策点 C1）
日期：2026-12-05
关系：配套 nightwatch-backend ADR-082（模板 `deploy/scripts/*` 的调用方契约）；不改动 ADR-008（compose 三层）、ADR-012（生产拓扑）。

## 背景

newbie-starter 提供的 `deploy/scripts/deploy.sh` 与 `deploy/compose.framework.yml` 用单一 `IMAGE_TAG` 为整套 compose 栈打镜像标签。这个设计假设"所有服务来自同一个仓库的同一个提交"，而实际交付形态是两个仓库各自构建、各自部署：

| 服务 | 构建仓库 | 常见 SHA |
| --- | --- | --- |
| `backend` 及其 sidecar | nightwatch-backend | A |
| `frontend` | nightwatch-frontend | B |

两个 SHA 天然不同。共用一个 `IMAGE_TAG` 的直接后果是：后部署的一方会覆盖前一方写入的目标版本，主机上记录的"当前部署版本"只剩一个值，无法回答"backend 跑的是哪个提交"。

现场已经出现两处事实：

- nightwatch-frontend 的 staging 工作流传入 `NIGHTWATCH_IMAGE_TAG`，而 `deploy.sh` 只识别 `IMAGE_TAG`，变量名不匹配被静默忽略，主机回退到可变的 `staging` 标签，等于没有钉版。
- 两个仓库的 production 工作流都传 `IMAGE_TAG`，先后部署时互相改写，发布记录与真实运行版本可能不一致。

这不是某个宿主的配置错误，而是模板契约把"多服务多来源"这个普遍形态压成了单变量。按宿主归因会推出"每个宿主记得别覆盖"的脆弱约定，因此必须在模板层修。

## 候选方案

### 方案 A：保持单一 `IMAGE_TAG`

要求宿主在部署前自行 `export IMAGE_TAG`，并在部署后另行记录另一个服务的版本。

缺点是把版本一致性责任推给调用方。变量只有一份，第二次 `export` 必然覆盖第一次；"另行记录"没有任何机制保证。什么都不做的方案同样落入此列。

### 方案 B：按服务键钉版（采纳）

`deploy.config.json` 从 `imageTag` 扩展为每服务一键，部署脚本按服务读取：

```json
{
  "backendImageTag": "1.2.3",
  "frontendImageTag": "1.2.3"
}
```

- `deploy.sh backend` 只读写 `backendImageTag`，`deploy.sh frontend` 只读写 `frontendImageTag`。
- 环境变量覆盖按服务：`BACKEND_IMAGE_TAG`、`FRONTEND_IMAGE_TAG`，优先级高于配置文件。
- 服务名与 compose 服务名一致，新增服务时键随之增加。
- 未知服务名 fail-closed，不回退到任何共享标签。
- `IMAGE_TAG` 停止被读取。框架尚无外部消费方，不做兼容层。

### 方案 C：发布清单 `release.json`

用一个 JSON 记录全部服务的目标 SHA，部署脚本读清单。

优点是组合关系显式。缺点是引入第二份状态：清单内容与 ECR 实际是否存在、与主机实际运行版本之间的三方一致性需要额外校验机制；对一个单机 compose 部署，这份校验的成本与收益不匹配。清单还需要解决"谁在什么时候写它"的并发问题，方案 B 的按服务键天然回避了这一点。

## 决策

采纳方案 B。

决定性理由：版本钉必须落在部署接口本身，而不是调用方的纪律上。按服务键让"读到的默认值"与"实际使用的值"是同一个值，未知服务直接失败，因此不存在"变量名写错但看起来部署成功"的静默回退——这一类失败模式正是本次现场问题的成因。

具体契约：

| 项 | 规定 |
| --- | --- |
| 配置键 | `<service>ImageTag`，`service` 取 compose 服务名，camelCase |
| 环境变量 | `<SERVICE>_IMAGE_TAG`，大写下划线，与服务键一一对应 |
| 优先级 | 环境变量 > 配置文件 |
| 缺省 | 缺该服务的键即报错退出，不使用其他服务的值 |
| 未知服务 | 参数校验失败，退出码非零，不写任何标签 |
| 废弃 | `IMAGE_TAG`、`NIGHTWATCH_IMAGE_TAG` 等共享变量不再被读取 |

`deploy/scripts/*` 属于部署脚本关键路径，本次变更必须同时补充行为级测试，至少覆盖：按服务隔离、环境变量覆盖、缺少服务键失败、未知服务失败、不读取共享变量。

## 跨宿主 / 演进检验

| 维度 | 结论 |
| --- | --- |
| 多服务多来源 | 通用。任何采用单机 compose 的 newbie 宿主都会遇到 backend 与 frontend 分仓构建。 |
| 按服务键 | 通用。键名只依赖 compose 服务名，不包含任何业务概念。 |
| 环境变量命名 | 通用。`<SERVICE>_IMAGE_TAG` 是机械映射，不需要为每个宿主单独设计。 |
| fail-closed | 通用。未知服务与缺失键都失败，避免宿主静默部署错误版本。 |
| 方案 C 的清单 | 若将来出现多机或多集群部署，清单可能重新变得必要；届时应以新 ADR 引入，不在本契约上叠加。 |
| 不适用部分 | 具体服务清单（backend、frontend、sidecar）属于宿主 compose 定义，不进入框架契约。 |

## 影响

**变得更容易**

- 两个仓库可以独立部署，互不覆盖，主机上的目标版本真实可读。
- 变量名不匹配这类问题从"静默回退"变成"启动即失败"。
- 发布记录可以按服务追溯，与 ADR-082 的 staging 发布组合记录天然对齐。

**变得困难 / 后续工作**

- newbie-starter 需要修改 `deploy/scripts/deploy.sh`、`deploy.config.json` 样例、`deploy/compose.framework.yml` 的标签引用方式，并补行为级测试。
- nightwatch-backend 与 nightwatch-frontend 的工作流需要改用各自的服务变量；frontend 侧须同时修掉 `NIGHTWATCH_IMAGE_TAG` 这个不存在的变量名。
- 现有宿主的 `deploy.config.json` 需要从 `imageTag` 迁移为两个服务键；框架未发布到外部消费方，迁移只需改模板与工作区内的宿主。
- 未改动 `IMAGE_TAG` 用于一次性任务的场景（如迁移作业）需要显式决定跟随哪个服务的标签，不能默认继承。

## 补记（2026-12-17）：写回翼的契约

本 ADR 的接口包含两半：读（按服务键解析镜像引用）与写（把本次发布用的引用写回配置）。落地只实现了读——`deploy/scripts` 内没有任何写 `deploy.config.json` 的代码路径，主机上因此不存在"当前部署的是哪个镜像"的记录（Round 112 R112-02、R112-04）。本补记把写的语义写清，不改变决策正文：

- **写入方唯一**：`deploy.sh` 在 install 目录锁（`flock`）内写；`start.sh`、`render-env.sh`、`provision.sh`、`backup.sh` 一律只读。
- **写入时机**：解析出最终值之后、调用 `render-env.sh` 之前；写入的是解析后的最终引用（环境变量覆盖生效后的值），不是调用方传入的原始字符串。
- **写入范围**：只写本次发布所属那一侧，其余键逐字节保持。键对应 compose 服务，横杠服务名转 camelCase：`backendImageTag`、`webScannerImageTag`、`penetrationRunnerImageTag`、`frontendImageTag`；环境变量 `BACKEND_IMAGE_TAG`、`WEB_SCANNER_IMAGE_TAG`、`PENETRATION_RUNNER_IMAGE_TAG`、`FRONTEND_IMAGE_TAG`。sidecar 各自成键，是因为它们今天共用 backend 标签只是插值巧合，不是同一个镜像。
- **原子性**：同目录临时文件 + `mv` 替换；失败不留下半写文件；写入前后打印旧值与新值。
- **值形态**：发布流水线注入带 digest 的完整引用（`<repo>@sha256:…`），`deploy.sh` 校验形状不匹配即 fail-closed；整栈收敛读到标签形态时告警并继续（只可能出现在新机首启到第一次真实发布之间）。
- **与 ADR-006 的关系**：ADR-006 的"永不被覆盖"约束模板同步通道，不禁止部署脚本回写自己那一侧的键，澄清见 ADR-006 同日补记。
- **与 ADR-092 的关系**：ADR-092 的整栈收敛以本补记为前置——没有写回，就没有期望状态。ADR-092 D1 同时删除了方案 B 的按服务动词（`deploy.sh <service>`）与「未知服务名 fail-closed」这两条接口约定：只剩无参整栈收敛，服务作用域来自期望状态与运行态的差异。按服务**键**的读（解析）与写（回写）契约不变，仍是本 ADR 的接口；方案 B 的服务动词条目与契约表「未知服务」一行按此理解。
