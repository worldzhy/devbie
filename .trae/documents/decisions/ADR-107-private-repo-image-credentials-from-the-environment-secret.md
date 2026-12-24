# ADR-107：私有仓库的镜像凭证走环境密钥，一条登录路径

状态：已采纳
日期：2026-12-24
关联：ADR-105（发布驱动进模板；D4 定"镜像仓库是宿主替换项"，本文补的是它自证暴露的缺口之一）、ADR-101 D3（主机脚本经 `host-scripts` 分发）、ADR-012（镜像即分发通道）、ADR-099（运行期镜像也是发布内容）、ADR-106（模板发宿主引导入口、身份只取实例 tag；其「这条线划在哪」一节是本文归属判断的依据）

## 背景

模板默认把镜像推到 GitHub Container Registry（ADR-105 D4），两端凭证不同源：

| 端 | 凭证 | 现状 |
| --- | --- | --- |
| CI 推（`release.yml`） | `GITHUB_TOKEN` | 已工作 |
| CI 拉（apply 端打包 host-scripts） | `github.token` 显式 `docker login` | 已工作 |
| 主机拉（`deploy.sh --apply` 后的 `compose pull`） | **无** | 只对公开仓库成立 |

主机侧靠的是"包从公开仓库继承 public 可见性"，所以匿名 `docker compose pull` 能成——2026-12-24 的自证正是这样跑通的。换成私有仓库这条路断掉，而模板没有任何凭证入口：

- `lib.sh` 的 `ecr_login`（`deploy/scripts/lib.sh:272`）只处理引用里出现 `.dkr.ecr.` 的情况，其它 registry **直接 `return 0`**（等于不登录，不报错）；
- 失败被推迟到 `compose pull`，报出来的是 `unauthorized` / `manifest unknown`，读者无法区分"镜像是私有"与"镜像是错的"；
- 环境密钥（`/<app>/<env>/env`）里没有给 registry 凭证的键名约定。

ADR-105 D4 把镜像仓库列为"宿主可自由替换的一层"，但"可替换"目前只对 ECR 成立——私有 GHCR 既不在 ECR 分支里，也没有通用的登录入口。

## 候选方案

| 方案 | 内容 | 结论 |
| --- | --- | --- |
| A 宿主自备 | 模板不管，宿主自己往主机塞 `~/.docker/config.json` | 不采纳：这是每台主机的写盘动作，违反 ADR-101（重建后无人值守），且属于"文档里的手工步骤" |
| B 环境密钥里放 registry 凭证 + `lib.sh` 统一登录 | `ecr_login` 扩成 `registry_login`：按引用前缀分派 ECR / 其它 registry；其它 registry 用环境密钥里的通用键登录 | **采纳** |
| C 要求宿主把包设为 public | 私有仓库也把镜像包公开 | 不采纳：业务镜像不该为了"能拉"而公开；且这会让 ADR-105 D4 的"私有仓库宿主"整条路径不成立 |
| D 换宿主的 registry（ECR 等） | 宿主用自己的 registry | 保留为一等替代（现状已可用），不是本 ADR 要新建的分支 |
| E 模板内置 GHCR 专用登录 | 键名直接叫 `GHCR_TOKEN` | 不采纳：把默认 registry 的词汇焊进 `lib.sh`，换 registry 就要改键名与变更清单的形状 |
| F 把 CI 的 `GITHUB_TOKEN` 经 SSM 传给主机 | 复用发布时的那枚 token | 不采纳：短时 token 不能支撑主机上的长期 `compose pull`，等于让主机依赖"每次发布时 CI 还活着" |
| G 主机预置 `~/.docker/config.json` | 镜像或脚本里带上登录文件 | 不采纳：重建后不存在，违反 ADR-101 的"重建到可服务零人工" |

## 决策

采用**方案 B**：一条分派路径，凭证只从环境密钥来（成对的两个键，或 docker 自己的 `DOCKER_AUTH_CONFIG`）；缺凭证在 pull 之前就指名报错。

### D1 `registry_login` 按引用分派，不按宿主意愿分派

`lib.sh` 的 `ecr_login` 改名 `registry_login`，取 `desired_images` 里**每个不同的 registry**（一份 release 可能混用两个 registry），按下面的顺序判定，先命中先返回：

| 顺序 | 引用 / 密钥形态 | 行为 |
| --- | --- | --- |
| 1 | `*.dkr.ecr.*` | 现状不变：实例角色的 `ecr:GetAuthorizationToken` + `docker login --username AWS` |
| 2 | 环境密钥带 `DOCKER_AUTH_CONFIG` | 直接写 `~/.docker/config.json`，覆盖任意 registry（通用逃生口，压过第 3 条） |
| 3 | 其它 registry + `REGISTRY_USERNAME` / `REGISTRY_TOKEN` 两个都在 | `docker login` 该 registry |
| 4 | 其它 registry + 两个键**都不在** | 不登录，直接匿名——这就是今天的公开包路径，"这个包是否私有"只有 pull 能回答 |
| 5 | 其它 registry + 只给了一个键 | **fail-closed**：指名缺哪个键 |

第 4 与第 5 条的分界是本文的关键：把"缺键"一律当成 fail-closed 会把今天的公开包路径打死（`ghcr.io` 的引用在公开仓库下本来就不需要登录）；把第 5 条也放过，则宿主以为自己配了凭证而实际没配上。

改名波及一处调用点：`deploy/scripts/deploy.sh` 在收敛之前调 `ecr_login`，同批改为 `registry_login`。

分派的是**凭证形态**而不是厂商：模板只认"静态对"与"实例角色派生"两种形态，`.dkr.ecr.` 只是后者的一种探测器。换云要改的是探测器，不是每个调用点——这正是 ADR-106「这条线划在哪」在 registry 上的应用。

### D2 登录失败报真因，匿名失败补一句"可能是私有"

第 3 条登录失败时，不再用 `2>/dev/null` 吞掉 `docker login` 的 stderr：若本地已有该 release 要求的全部镜像则继续（离线重放仍应成立），否则退出并指名是哪个 registry 登不上。第 4 条匿名拉取失败时，在 `compose pull` 的错误之后补一句"若该镜像是私有的，环境密钥缺 `REGISTRY_USERNAME` / `REGISTRY_TOKEN`"——今天读者无法区分"镜像是私有"与"引用是错的"。

### D3 键名用 registry 中立的两个，而不是 `GHCR_TOKEN`

环境密钥里放 `REGISTRY_USERNAME` / `REGISTRY_TOKEN`：换 registry 时改值不改键。GitHub 的凭据形态是 PAT（classic 的 `read:packages`，或 fine-grained 的 `Packages: read`），到期日写进宿主 runbook。

两个键**不登记进 `deploy/stack.yml` 的 `env:` 行**，只由宿主机脚本经 `secret_value` 从密钥里读。判据是既有先例：`RELEASE_BUCKET` 就是这么用的——`secret_value RELEASE_BUCKET` 直接读，不入声明、不入容器、不进缺键检查。反过来，登记进 `env:` 行会被渲染成容器的 `environment`（`render-environment.ts` 对每个 env 键产一对 `KEY=${KEY}`），等于把 registry 凭证交给业务容器。

### D4 CI 端不动

`release.yml` 推包用 `GITHUB_TOKEN`、apply 端拉 backend 镜像打包脚本用 `github.token`，都不需要改动。本 ADR 只补主机这一端——三段凭证的**来源**各自不同，但 `lib.sh` 里只有主机端需要一条通用路径。

### D5 判据

1. 公开仓库 + 公开包：零配置，行为与今天逐项一致（第 4 条：不登录、匿名拉取）。
2. 私有仓库 + 私有包：宿主补两个键后 `--apply` 能拉；只给一个键时在 pull 前 fail-closed 并指名缺哪个。
3. ECR 路径不变（nightwatch 不受影响）。
4. `docker login` 的失败原因不再被 `2>/dev/null` 吞掉。

## 边界（不是缺陷，是范围）

- **不管凭证的生命周期**：轮换、到期、吊销都是宿主的事（PAT 到期日写进宿主 runbook）；模板只负责"有键就登录、缺键就指名"。
- **轮换不进变化清单**：两个键不登记进声明，所以轮换不会以 env 条目出现在发布预览里（与 `RELEASE_BUCKET` 同口径）。要它出现就得登记进 `stack.yml`，而那正是 D3 拒绝的做法——轮换的可见性靠宿主 runbook，不靠发布预览。
- **不覆盖 CI 端**：`release.yml` 推包仍用 `GITHUB_TOKEN`（D4）；要换 registry 就换 `REGISTRY` 变量的值与其可见性设置。
- **不做多 registry 的凭证编排**：一份 release 混用多个 registry 时，`DOCKER_AUTH_CONFIG` 是唯一的多凭证入口（一条 JSON 覆盖全部），模板不发明逐 registry 的键名。
- **具体 registry 是宿主的取值**：模板拥有"两种凭证形态"，宿主拥有"用哪个 registry"。换 registry 不改代码，改的是引用前缀与环境密钥的值。
- **公开仓库路径零感知**：没有凭证的主机不会因此多出任何动作或告警。

## 跨宿主 / 演进检验

| 维度 | 框架层（newbie-starter / `lib.sh`） | 宿主层（nightwatch 等） |
| --- | --- | --- |
| 登录分派 | `registry_login` 的判定顺序与报错 | 不写登录逻辑 |
| 凭证来源 | 环境密钥的键名与语义 | 往密钥里放值（PAT / GitHub App token），负责轮换 |
| registry 选择 | 默认 GHCR，按引用分派 | 可换 ECR（现状）或任意 registry + `DOCKER_AUTH_CONFIG` |
| CI 推包 | 不变（`GITHUB_TOKEN`） | 不变 |

## 影响

- **newbie-starter**：`deploy/scripts/lib.sh` 的 `ecr_login` → `registry_login`（分派表 + 失败可见化），以及唯一调用点 `deploy/scripts/deploy.sh` 的同批改名；`README.md` 补一段"私有仓库怎么配"（两个键的语义、PAT 形态与到期轮换）。`deploy/stack.yml` **不动**——理由见 D3：env 行会被渲染进容器的 `environment`。
- **环境密钥**：两个键由宿主自己加进 `/<app>/<env>/env`；模板不发 `env.template`（`README.md` 的 "Not in the template" 已是这个分工），所以模板侧只负责"读了会用、缺了会说"。
- **nightwatch**：不受影响（ECR 路径不改）。
- **`@devbie/deploy-stack`**：不动（镜像引用形状不变）。
- **模板默认行为**：不改——公开仓库仍是零配置。
- **ADR-106（已采纳）**：`install-host.sh` 的自检项补一条"私有镜像需要凭证"。

## 待办（按序）

1. ~~用户确认方案 B、键名（`REGISTRY_USERNAME` / `REGISTRY_TOKEN`）与 `DOCKER_AUTH_CONFIG` 逃生口。~~（2026-12-24 已采纳）
2. ~~`newbie-starter` 落地 `registry_login`、调用点改名、README 一段；`test:deploy` 补两例（只给一个键时 fail-closed、公开镜像零登录）。~~（2026-12-24 完成，见「落地记录」）
3. 自证 D5 的四条：私有仓库临时环境跑一次 `--apply`，取证写进本 ADR（含 `docker pull` 成功与缺键报错的原文），跑完清理。
4. 按取证结果决定是否需要 `@devbie/newbie-cli` 发版（只改模板脚本内容则随模板锁版本即可）。~~本次随 ADR-106 的 1.37.0 一并锁版，`lib.sh` 内容本身不改 CLI 行为。~~

## 落地记录（2026-12-24）

- **`lib.sh`**：`ecr_login` → `registry_login`，按引用分派（D1 五条顺序）：`*.dkr.ecr.*` 走实例角色（`ecr_login_registry`，行为不变）；其余 registry 先看 `DOCKER_AUTH_CONFIG`（写 `~/.docker/config.json`，600，一次运行一次写），否则用 `REGISTRY_USERNAME` / `REGISTRY_TOKEN` 登录；两个键都不在即匿名（公开包路径），只有一个则 fail-closed 并指名缺哪个。登录失败不再吞 stderr：本地已有该发布全部镜像时只告警（离线重放仍成立），否则 `die` 并指名 registry。另加 `registry_of_ref`（无 `.` / `:` / `localhost` 的首段按 Docker Hub）、`all_images_local`。
- **`deploy.sh`**：调用点改为 `registry_login`；`$COMPOSE pull` 包进 `if !`，失败时先补一句"若是私有镜像，环境密钥缺 `REGISTRY_USERNAME` / `REGISTRY_TOKEN`"再 `die`（D2），失败路径仍走 `report_deploy_failure`。
- **`deploy/host/install-host.sh`**：按本文「影响」补一条自检——两个键只出现一个时在下载脚本之前就拒绝（ADR-107 D5）。
- **测试**：新增 `deploy/test/registry-login.test.sh`（19 条断言：公开零登录、半个凭证拒绝且不进 `docker login`、完整对登录、ECR 走实例角色、混合 registry 各登录一次、`DOCKER_AUTH_CONFIG` 压过凭证对并落 600 文件、登录失败在有/无本地镜像时的两种走向、`registry_of_ref` 三例），接进 `npm run test:deploy`。
- **README**：补「Private images（ADR-107）」一段（两种凭证形态、PAT 形态与到期、半个对拒绝、为何不入 `deploy/stack.yml`）。
- **验证**：`deploy/test` 四个套件全绿，`prettier --check .` 绿，`bash -n deploy/scripts/*.sh` 绿。
- **未完成**：自证（第 3 项）需要私有仓库临时环境跑一次 `--apply`，随 ADR-106 的 virgin 实例自证一并执行。

## 更新记录

- 2026-12-24 — 起草。起因是 ADR-105 自证暴露的前提：主机端匿名拉取只在"公开仓库 + 包继承 public"下成立，私有仓库没有任何凭证入口，而 `ecr_login` 对非 ECR 引用静默跳过。
- 2026-12-24 — 收敛：凭证的落点从 `deploy/stack.yml` 的 env 行改为只读环境密钥（D3）。原稿把两个键登记进声明，但声明里的 env 行会被渲染成容器的 `environment`，等于把 registry 凭证交给业务容器；先例是 `RELEASE_BUCKET`——宿主机脚本 `secret_value` 直接读，不入声明、不入容器、不进缺键检查。代价（轮换不进变化清单）写进边界。
- 2026-12-24 — 归属表述：`registry_login` 分派的是凭证形态（静态对 / 实例角色派生），不是厂商；`.dkr.ecr.` 是探测器，换云只改探测器。这条与 ADR-106「这条线划在哪」同源，写进 D1 与边界。
- 2026-12-24 — 采纳。用户确认方案 B、键名 `REGISTRY_USERNAME` / `REGISTRY_TOKEN`、`DOCKER_AUTH_CONFIG` 逃生口，以及"两个键只由宿主机脚本从环境密钥读、不入 `stack.yml` 的 `env:` 行"。落地按「待办」第 2 项起执行。
- 2026-12-24 — 落地（待办 2、4）：`registry_login` 分派与失败可见化、`deploy.sh` 调用点与拉取失败提示、README 段落、`registry-login.test.sh` 全部完成；CLI 随 ADR-106 的 1.37.0 锁版。自证（待办 3）未做，与 ADR-106 的 virgin 实例自证合并执行。