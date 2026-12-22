# ADR-100：发布引用镜像本身，而不是镜像索引

状态：已采纳（2026-12-22 用户确认）
日期：2026-12-22
关联：ADR-097（deploy-stack 包边界）、ADR-098（发布契约是身份）、ADR-099（运行期镜像也是发布内容）
Extends：ADR-098 D1（bundle 的镜像取值形态，成员集合不变）、ADR-099 D3（`runtime-images.json` 里 digest 的语义细化为镜像摘要）

## 背景

### 现象

一次只改文档的提交（`9e3c1f03` → `df586ae8`，差异仅 `.trae/documents/backlog.md`）在 staging 上引发：六个自建镜像的引用全部更换、`releaseId` 变化、backend / web-scanner / penetration-runner 被重建、postgres-migrate / clickhouse-migrate / db-seed 三个一次性服务重跑一次，预览与通知均报告「镜像变了」。

其中 web-scanner 与 penetration-runner 的构建上下文（`services/web-scanner`、`deploy/penetration-runner`）根本不含文档，nuclei / sslyze / sqlmap 更不含，它们的引用仍然变了。

### 取证的两次发布

| 镜像 | release `996236d9`（`9e3c1f03`） | release `e7ebcf33`（`df586ae8`） | 变化 |
| --- | --- | --- | --- |
| backend | `218ef1df…` | `9f2cf8d4…` | 变 |
| penetration-runner | `abbbb322…` | `165ca8df…` | 变 |
| web-scanner | `88562d95…` | `6799b932…` | 变 |
| nuclei | `825400173c27` | `1290f26e3993` | 变 |
| sslyze | `ffb195457b7f` | `d9c77acc493c` | 变 |
| sqlmap | `2713ef52c36d` | `44d49e64f63b` | 变 |
| caddy / postgres / redis / mongo / clickhouse / socket-proxy / frontend | 不变 | 不变 | 不变 |

### 根因

`docker/build-push-action` 未显式关闭构建证明，BuildKit 默认附带 SLSA provenance。推送上去的是一份 OCI 镜像索引：

```json
{ "mediaType": "application/vnd.oci.image.index.v1+json",
  "manifests": [
    { "digest": "sha256:2d944071…", "platform": { "architecture": "arm64", "os": "linux" } },
    { "digest": "sha256:5166a102…",
      "annotations": { "vnd.docker.reference.type": "attestation-manifest" } } ] }
```

证明条目本身是 `application/vnd.docker.attestation.manifest.v1+json`，唯一一层是 `application/vnd.in-toto+json` 的 in-toto 声明，`predicateType` 为 `https://slsa.dev/provenance/v1`，其中记录：

```json
"runDetails": { "builder": { "id": "…/actions/runs/50974113436/attempts/1" },
  "metadata": { "invocationId": "qqx5hao3zbanwnwwylu1g5ylf",
    "startedOn": "2026-12-22T04:41:33.224703322Z",
    "finishedOn": "2026-12-22T04:41:34.041240655Z" } }
```

纳秒级起止时间、构建运行编号、调用标识每次构建都不同，于是证明层内容不同、证明 manifest 摘要不同、整个索引摘要不同。bundle 现在引用的正是索引摘要，因此**任何提交都会换引用**，与源码是否变化无关。

同一份 web-scanner 源码的两次构建，索引摘要从 `88562d95…` 变为 `6799b932…`，而内层镜像摘要两次都是 `2d944071…`。镜像本身可复现，变的只有证明。

### 第二个独立缺陷

`Dockerfile` 的 build stage 使用 `COPY . .`，仓库里的文档进入构建层。即使只引用镜像摘要，只改文档仍会改变 backend 的层、进而改变其摘要。这一条与上一条相互独立，必须同时修。

## 决策

### D1 引用镜像摘要，不引用索引摘要

发布 bundle 的 `images.built`、`images.pulled`、`runtimeImages` 一律引用目标平台的镜像摘要（`registry/repository@sha256:<image manifest digest>`），不引用索引摘要。构建证明继续生成并保留在镜像仓库中，可通过索引与标签查询，不进入 bundle。

### D2 换算归框架，取值归宿主

「镜像引用形态」是发布契约的一部分，因此归属 `packages/deploy-stack`：它提供把镜像索引换算为目标平台引用的纯函数与 `image-reference` 子命令，并在渲染时校验引用形态为 `registry/repository@sha256:<64 位十六进制>`。它仍然不访问网络、不持有凭证（ADR-097 保持）。

向镜像仓库索取索引 JSON 的那一步 I/O 与凭证留在宿主流水线：该步绑定具体云厂商（当前是 ECR），属适配器职责。

换算的输入输出：

```
输入  repository = 067174804713.dkr.ecr.us-east-1.amazonaws.com/nightwatch-web-scanner
      index      = { manifests: [
                       { digest: "sha256:2d944071…", platform: { os: "linux", architecture: "arm64" } },
                       { digest: "sha256:5166a102…", platform: { os: "unknown", architecture: "unknown" } } ] }
      platform   = { os: "linux", architecture: "arm64" }
输出  067174804713.dkr.ecr.us-east-1.amazonaws.com/nightwatch-web-scanner@sha256:2d944071…
```

匹配不到唯一的单平台条目时抛错（fail-closed），不做猜测。

平台属于部署形态的事实（实例架构），由调用方按环境身份传入，不写成换算里的常量。当前声明模型没有平台字段，本决策不顺手扩展它。

### D3 构建输入白名单化

`Dockerfile` 的 build stage 由 `COPY . .` 改为逐项拷贝运行与构建所需路径，`.dockerignore` 作为兜底排除文档、编辑器与仓库元数据。目标：非运行内容的变化不改变任何自建镜像的摘要。

### D4 验收判据

1. 同一份源码连续构建两次，目标平台镜像摘要相同；
2. 仅差文档的两个提交分别发布，`releaseId` 相同、预览报告「无变化」、apply 判定为 replay、`docker ps` 无新建容器；
3. 真实代码改动照常更换摘要并重建，不得出现「改了却不更新」；
4. 构建证明仍可从镜像仓库按索引或标签查到。

### D5 适用范围与限制

只适用于单平台构建。多平台镜像没有单平台摘要可引用，一旦构建改为多平台，本决策失效，需重新拍板。

## Cross-host check

| 维度 | 框架层（devbie `packages/deploy-stack`） | 宿主层（nightwatch-backend） |
| --- | --- | --- |
| 引用形态 | 定义并校验 `registry/repository@sha256:<镜像摘要>`；渲染只做 pin | 不得自行拼装引用字符串 |
| 换算 | 纯函数 + `image-reference` 子命令，不联网 | 不复制换算逻辑 |
| 取值 I/O | 不涉及 | 取索引 JSON（ECR）与凭证 |
| 可移植性 | 任意宿主与前端流水线共用同一命令 | 各自只保留几行管道 |
| 目标平台 | 由参数传入，不写死 | 按环境身份的实例架构提供 |
| 构建证明 | 不在 bundle 内，责任留在镜像仓库 | 通过索引或标签查询验证 |
| 构建输入 | 不涉及 | `Dockerfile` 白名单 + `.dockerignore` 兜底 |

## 影响

- 只改文档的提交不再产生新 `releaseId`、不再重建容器、不再出现「镜像变了」的假信号；
- 每个提交仍有自己的镜像标签，追溯不受影响；
- 关闭构建证明的取舍不再需要：证明保留，只是不再是发布引用的对象；
- 引用形态与换算集中在框架，前端流水线只需补一段取索引的 I/O，形态不会在两个仓各解释一遍。

## 未采纳的候选方案

| 方案 | 不采纳的原因 |
| --- | --- |
| 关闭 provenance / SBOM，继续引用索引摘要 | 丢掉镜像的来源证明，供应链可追溯性下降；而内层镜像摘要已证明可复现，无需付出这个代价 |
| 固定构建时间戳让证明稳定 | 证明内含 `startedOn` / `finishedOn` 与运行编号，不由层时间戳决定，实测无法稳定 |
| 在 release 层检测「差异不含运行路径」时跳过构建 | 与「每个提交都有自己的镜像标签」冲突，并让「哪些提交算内容变更」多出第二个真源 |

## 待补证据

- backend 内层镜像摘要在源码未变时的稳定性（本次只对 web-scanner 做了两次对照）。**2026-12-22 宿主侧本地补证**：白名单化后在 linux/arm64 上连构两次 backend，镜像 ID 均为 `sha256:58624f47…`，第二次全部步骤命中缓存；
- 白名单化之后，两个仅差文档的提交的 backend 内层摘要是否相同。**2026-12-22 宿主侧本地补证**：在根 `README.md` 追加一行后重建，28 步全部 CACHED、镜像 ID 仍是 `sha256:58624f47…`；对照在 `src/main.ts` 追加一行注释，镜像 ID 变为 `sha256:ea04438e…`（收敛没有过度）。真实两次发布的对照仍待做；
- 六个镜像解析后的 `releaseId` 与已部署一致、apply 判 replay 的实测输出。**2026-12-22 staging 已完成**：`6ef68bf7` 的 release `9462f914e867…` apply 后，文档-only 提交 `ec80c820` 再发一次 release，`releaseId` 仍是 `9462f914e867…`、预览 `images: []`、apply 摘要 `kind: replay` 且 `recreated: []`；同一次发布里 backend 引用为镜像摘要 `d8e3d483…`，web-scanner 为 `2d944071…`（与两次构建的内层摘要一致）。