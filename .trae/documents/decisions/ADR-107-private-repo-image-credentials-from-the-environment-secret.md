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

采用**方案 B 的收敛形态**：宿主侧只有一种凭证形态——docker 自己的 `DOCKER_AUTH_CONFIG`；登录按引用分派（ECR / 其它），但登录不是门，`compose pull` 才是裁判；缺凭证在 pull 失败时点名要补的那个键。最初的“静态键对”形态已于同日删除，原因见「补记（2026-12-24）：删掉键对」。

### D1 `registry_login` 按引用分派，不按宿主意愿分派

`lib.sh` 的 `ecr_login` 改名 `registry_login`，取 `desired_images` 里**每个不同的 registry**（一份 release 可能混用两个 registry），按下面的顺序判定：

| 顺序 | 引用 / 密钥形态 | 行为 |
| --- | --- | --- |
| 1 | `*.dkr.ecr.*` | 实例角色的 `ecr:GetAuthorizationToken` + `docker login --username AWS`（行为不变） |
| 2 | 其它 registry + 环境密钥带 `DOCKER_AUTH_CONFIG` | 直接写 `~/.docker/config.json`（600，一次运行一次写），覆盖该 release 命名的**所有** registry |
| 3 | 其它 registry + 无该键 | 不登录，直接匿名——这就是今天的公开包路径，"这个包是否私有"只有 pull 能回答 |

`DOCKER_AUTH_CONFIG` 是 docker 自己的格式，不是为某个 registry 发明的键名：一份值天然覆盖多 registry，所以模板不新增任何逐 registry 的键，也不需要知道“这对凭证属于谁”。这同时消掉了原稿的注册表分派表——混用 registry 的发布（模板默认栈就是）只需一个值，不再产生“拿 GHCR 的 token 去登录 docker.io”这类失败。

改名波及一处调用点：`deploy/scripts/deploy.sh` 在收敛之前调 `ecr_login`，同批改为 `registry_login`。

分派的是**凭证形态**而不是厂商：模板只认"静态文件"与"实例角色派生"两种形态，`.dkr.ecr.` 只是后者的一种探测器。换云要改的是探测器，不是每个调用点——这正是 ADR-106「这条线划在哪」在 registry 上的应用。

### D2 登录不是门：pull 判决，失败时点名要补的键

`registry_login` 不因登录失败中止；`compose pull` 的失败由 `deploy.sh` 接管：若密钥里根本没有 `DOCKER_AUTH_CONFIG`，在 compose 的错误之后补一句"若该镜像是私有的，环境密钥缺 `DOCKER_AUTH_CONFIG`"。今天读者无法区分"镜像是私有"与"引用是错的"，这句补语把两者分开。

原稿写的是"登录失败即退出并指名 registry"。实测这条路会杀掉本可成功的发布——发布混用私有 GHCR 与公开 Docker Hub 时，一对凭证会被拿去登录 docker.io（见「补记」）。登录失败只说明"这枚凭证对那个 registry 无效"，不说明"拉不下来"，所以判决权交回 pull。

`DOCKER_AUTH_CONFIG` 自身若是 docker 读不了的形态（非 JSON 对象），在写盘前就拒绝并指名该键；`install-host.sh` 的同一条校验让它在引导阶段就失败，而不是拖到 pull。

### D3 只登记一种宿主侧形态，且不入 `deploy/stack.yml`

环境密钥里放 `DOCKER_AUTH_CONFIG`（完整的 `~/.docker/config.json` 内容）。GitHub 的凭据形态是 PAT（classic 的 `read:packages`，或 fine-grained 的 `Packages: read`），到期日写进宿主 runbook。

这个键**不登记进 `deploy/stack.yml` 的 `env:` 行**，只由宿主机脚本经 `secret_value` 从密钥里读。判据是既有先例：`RELEASE_BUCKET` 就是这么用的——`secret_value RELEASE_BUCKET` 直接读，不入声明、不入容器、不进缺键检查。反过来，登记进 `env:` 行会被渲染成容器的 `environment`（`render-environment.ts` 对每个 env 键产一对 `KEY=${KEY}`），等于把 registry 凭证交给业务容器。

### D4 CI 端不动

`release.yml` 推包用 `GITHUB_TOKEN`、apply 端拉 backend 镜像打包脚本用 `github.token`，都不需要改动。本 ADR 只补主机这一端——三段凭证的**来源**各自不同，但 `lib.sh` 里只有主机端需要一条通用路径。

### D5 判据

1. 公开仓库 + 公开包：零配置，行为与今天逐项一致（第 3 条：不登录、匿名拉取、不写凭证文件）。
2. 私有仓库 + 私有包：宿主补 `DOCKER_AUTH_CONFIG` 后，**一台没有任何本地镜像的主机**上 `--apply` 仍能拉起来（这是原稿一对键没能做到的场景）。
3. ECR 路径不变（nightwatch 不受影响）；ECR 与私有 GHCR 混在同一份 release 里时，前者走实例角色、后者靠凭证文件。
4. 登录不再是门：`compose pull` 判决，失败文案点名要补的键；`DOCKER_AUTH_CONFIG` 形态非法时在写盘前拒绝（`install-host.sh` 在引导阶段就拒绝）。
5. apply 的投递通道（SSM `AWS-RunShellScript`，没有 `HOME`）上凭证文件仍能落盘。

## 边界（不是缺陷，是范围）

- **不管凭证的生命周期**：轮换、到期、吊销都是宿主的事（PAT 到期日写进宿主 runbook）；模板只负责"有值就用、缺了 pull 会点名"。
- **轮换不进变化清单**：`DOCKER_AUTH_CONFIG` 不登记进声明，所以轮换不会以 env 条目出现在发布预览里（与 `RELEASE_BUCKET` 同口径）。要它出现就得登记进 `stack.yml`，而那正是 D3 拒绝的做法——轮换的可见性靠宿主 runbook，不靠发布预览。
- **不覆盖 CI 端**：`release.yml` 推包仍用 `GITHUB_TOKEN`（D4）；要换 registry 就换 `REGISTRY` 变量的值与其可见性设置。
- **不做多 registry 的凭证编排**：`DOCKER_AUTH_CONFIG` 是唯一入口（一条 JSON 覆盖全部），模板不发明逐 registry 的键名，也不追问"这枚凭证属于谁"。
- **具体 registry 是宿主的取值**：模板拥有"两种凭证形态"，宿主拥有"用哪个 registry"。换 registry 不改代码，改的是引用前缀与环境密钥的值。
- **公开仓库路径零感知**：没有凭证的主机不会因此多出任何动作或告警。

## 跨宿主 / 演进检验

| 维度 | 框架层（newbie-starter / `lib.sh`） | 宿主层（nightwatch 等） |
| --- | --- | --- |
| 登录分派 | `registry_login` 的判定顺序（ECR / 凭证文件 / 匿名） | 不写登录逻辑 |
| 凭证来源 | 环境密钥里 `DOCKER_AUTH_CONFIG` 的语义 | 往密钥里放值（docker config JSON 或由 PAT 生成），负责轮换 |
| registry 选择 | 默认 GHCR，按引用分派 | 可换 ECR（现状）或任意 registry + `DOCKER_AUTH_CONFIG` |
| CI 推包 | 不变（`GITHUB_TOKEN`） | 不变 |

## 影响

- **newbie-starter**：`deploy/scripts/lib.sh` 的 `ecr_login` → `registry_login`（ECR / 凭证文件 / 匿名三条）；唯一调用点 `deploy/scripts/deploy.sh` 的同批改名与 pull 失败提示；`README.md` 补一段"私有仓库怎么配"（`DOCKER_AUTH_CONFIG` 的取法、PAT 形态与到期、为何没有第二个键名）。`deploy/stack.yml` **不动**——理由见 D3：env 行会被渲染进容器的 `environment`。
- **环境密钥**：`DOCKER_AUTH_CONFIG` 由宿主自己加进 `/<app>/<env>/env`；模板不发 `env.template`（`README.md` 的 "Not in the template" 已是这个分工），所以模板侧只负责"读了会用、缺了会说"。
- **nightwatch**：不受影响（ECR 路径不改）。
- **`@devbie/deploy-stack`**：不动（镜像引用形状不变）。
- **模板默认行为**：不改——公开仓库仍是零配置。
- **ADR-106（已采纳）**：`install-host.sh` 的自检项校验该键是 JSON 对象（读不了的形态在引导阶段就拒绝）。

## 待办（按序）

1. ~~用户确认方案 B、键名（`REGISTRY_USERNAME` / `REGISTRY_TOKEN`）与 `DOCKER_AUTH_CONFIG` 逃生口。~~（2026-12-24 已采纳；其中键对形态已于同日删除，见「补记」）
2. ~~`newbie-starter` 落地 `registry_login`、调用点改名、README 一段；`test:deploy` 补两例（只给一个键时 fail-closed、公开镜像零登录）。~~（2026-12-24 完成，见「落地记录」）
3. ~~自证 D5 的五条：私有仓库临时环境跑一次 `--apply`，取证写进本 ADR（含 `docker pull` 成功与缺键报错的原文），跑完清理。~~（2026-12-24 完成，见「取证」；正是这次自证暴露了键对形态的死路与 `HOME` bug，两者已修）
4. 按取证结果决定是否需要 `@devbie/newbie-cli` 发版（只改模板脚本内容则随模板锁版本即可）。~~本次随 ADR-106 的 1.37.0 一并锁版，`lib.sh` 内容本身不改 CLI 行为。~~

## 落地记录（2026-12-24）

- **`lib.sh`（初版）**：`ecr_login` → `registry_login`，按引用分派：`*.dkr.ecr.*` 走实例角色；其余 registry 看 `DOCKER_AUTH_CONFIG`，否则用 `REGISTRY_USERNAME` / `REGISTRY_TOKEN` 登录；两个键都不在即匿名，只有一个则 fail-closed。另加 `registry_of_ref`、`all_images_local`。
- **`deploy.sh`（初版）**：调用点改为 `registry_login`；`$COMPOSE pull` 包进 `if !`，失败时补一句缺键提示再 `die`（D2）。
- **`deploy/host/install-host.sh`（初版）**：两个键只出现一个时在下载脚本之前拒绝。
- **测试（初版）**：新增 `deploy/test/registry-login.test.sh`（19 条断言），接进 `npm run test:deploy`。
- **README（初版）**：补「Private images（ADR-107）」一段。
- **`lib.sh`（补记后）**：删 `login_registry_with_pair`、`all_images_local` 与半对分支；`registry_login` 只剩 ECR / 凭证文件 / 匿名三条；`install_docker_auth_config` 用 `getent passwd` 兜底 `HOME`，并在写盘前用 `jq -e 'type == "object"'` 拒绝读不了的形态。
- **`deploy.sh` / `install-host.sh`（补记后）**：pull 失败的 NOTE 只点名 `DOCKER_AUTH_CONFIG`；引导脚本的自检从"半个键对"换成"该键必须是 JSON 对象"。
- **测试（补记后）**：`registry-login.test.sh` 重写为 22 条断言（公开零写入、非法形态拒绝且不落盘、凭证文件逐字节与 600、混用 registry 只写一次且零 `docker login`、ECR 走实例角色、ECR+GHCR 共存、**无 `HOME` 时仍落盘**、`registry_of_ref` 三例）。
- **验证**：`deploy/test` 四个套件全绿（`failure-report` / `apply` / `secret-value-changes` / `registry-login`），`prettier --check .` 绿，`bash -n deploy/{scripts,host}/*.sh` 绿。

## 补记（2026-12-24）：删掉键对形态，登录不再当门

自证跑在真机上时，初版的两条判断被推翻，两条都是设计问题而不是笔误：

1. **一对凭证没有 registry 身份**。`D1` 把这对键按引用套到"每个非 ECR registry"，而模板默认栈本身就混用 registry（backend 来自 GHCR，caddy / postgres 来自 Docker Hub）。真机实测：GHCR 的 PAT 被拿去 `docker login docker.io`，失败后按 D2 退出——**空缓存的主机（=全新的主机）根本走不到 pull**：

   ```
   ERROR: could not log in to docker.io as worldzhy and not every image this release names is local; the pull would fail (ADR-107 D2)
   ```

   本地已有镜像的机器只是侥幸（降级成 WARNING）。也就是说，"宿主补两个键后 `--apply` 能拉"只在"镜像已经在本地"时成立，而这恰恰不是这个决策要解决的场景。
2. **`DOCKER_AUTH_CONFIG` 在投递通道上必崩**。它用 `${HOME}` 拼路径，而 apply 的投递通道是 SSM 的 `AWS-RunShellScript`，那里 `HOME` 未设置（实测 `echo HOME=${HOME-unset}` → `unset`），`set -u` 直接把它变成：

   ```
   ./scripts/lib.sh: line 339: HOME: unbound variable
   ```

   即"推荐的多 registry 方案"在模板自己的通道上不可用。

收敛做法（方案 B 的终态）：**宿主侧只留 docker 自己的凭证文件**，删掉键对、半对规则与"本地镜像"启发式。判据是 ADR 自己的原则——只有 pull 能回答"这个包是否私有"，所以登录不该是门；而没有键对，就不存在"这对凭证属于哪个 registry"的问题，也不存在向 docker.io 误登录。`DOCKER_AUTH_CONFIG` 的 `HOME` 用 passwd 条目兜底，非法形态在写盘前拒绝。

## 取证

2026-12-24，临时私有环境（`newbie-starter` 的 staging 环境自带 AWS 资源，见 ADR-106「取证」；仓库临时切 private、GHCR 包 `worldzhy/newbie-starter/backend` 临时设为 Private，跑完恢复）。release `c1a7909b…f3bf`，主机 `i-0e4090534f5a6a350`。

- **公开路径零感知（初版）**：公开包 + 无凭证，`--apply` 全绿，`registry_login` 不产生任何 `docker login`。
- **键对的死路（初版，即补记的第 1 条）**：`docker login docker.io` 失败 → `could not log in to docker.io … the pull would fail`。同一发布在镜像已在本地时只留 `WARNING: could not log in to docker.io as worldzhy; continuing with the local images` 并成功 replay。
- **`DOCKER_AUTH_CONFIG` 的 HOME bug（初版，即补记的第 2 条）**：`./scripts/lib.sh: line 339: HOME: unbound variable`，`deploy` 直接失败；`echo HOME=${HOME-unset}` 在同一通道上输出 `unset`。
- **半对拒绝（初版）**：`install-host.sh` —— `sets REGISTRY_USERNAME but not REGISTRY_TOKEN; a private registry needs both (ADR-107 D3)`（下载脚本之前）；直接跑 `deploy.sh --apply` —— `refusing to pull from ghcr.io with half a credential pair (ADR-107 D1)`。键对删除后这两条判据由"形态非法即拒绝"取代。
- **匿名失败提示（补记后仍成立）**：无凭证 + 私有包 → `error from registry: unauthorized` 后接 `NOTE: if these images are private, the environment secret is missing DOCKER_AUTH_CONFIG (ADR-107)`，且 `compose pull failed for release …; no container was changed`。
- **正路径（补记后）**：`DOCKER_AUTH_CONFIG`（ghcr 的 `auth` = `base64(worldzhy:PAT read:packages)`）在**已清空镜像缓存**的主机上 `--apply`：`docker credentials written to /root/.docker/config.json from DOCKER_AUTH_CONFIG` → 私有 backend 镜像 `Pulled` → `readiness gate passed: backend caddy db-seed postgres postgres-migrate` → `kind=replay`（同 release 重放）。
- **测试与语法**：`registry-login.test.sh` 22 条断言全绿，其中"无 `HOME` 时仍落盘"是该 bug 的回归测试。

## 更新记录

- 2026-12-24 — 起草。起因是 ADR-105 自证暴露的前提：主机端匿名拉取只在"公开仓库 + 包继承 public"下成立，私有仓库没有任何凭证入口，而 `ecr_login` 对非 ECR 引用静默跳过。
- 2026-12-24 — 收敛：凭证的落点从 `deploy/stack.yml` 的 env 行改为只读环境密钥（D3）。原稿把两个键登记进声明，但声明里的 env 行会被渲染成容器的 `environment`，等于把 registry 凭证交给业务容器；先例是 `RELEASE_BUCKET`——宿主机脚本 `secret_value` 直接读，不入声明、不入容器、不进缺键检查。代价（轮换不进变化清单）写进边界。
- 2026-12-24 — 归属表述：`registry_login` 分派的是凭证形态（静态对 / 实例角色派生），不是厂商；`.dkr.ecr.` 是探测器，换云只改探测器。这条与 ADR-106「这条线划在哪」同源，写进 D1 与边界。
- 2026-12-24 — 采纳。用户确认方案 B、键名 `REGISTRY_USERNAME` / `REGISTRY_TOKEN`、`DOCKER_AUTH_CONFIG` 逃生口，以及"两个键只由宿主机脚本从环境密钥读、不入 `stack.yml` 的 `env:` 行"。落地按「待办」第 2 项起执行。
- 2026-12-24 — 落地（待办 2、4）：`registry_login` 分派与失败可见化、`deploy.sh` 调用点与拉取失败提示、README 段落、`registry-login.test.sh` 全部完成；CLI 随 ADR-106 的 1.37.0 锁版。自证（待办 3）未做，与 ADR-106 的 virgin 实例自证合并执行。
- 2026-12-24 — **补记（D1/D2/D3/D5 改写）**：自证推翻了"一对静态键"的可行性（无 registry 身份，混用 registry 的默认栈会在空缓存主机上死）与"登录失败即退出"的判据（登录失败不等于拉不下来），且 `DOCKER_AUTH_CONFIG` 在 SSM 通道上因 `HOME` 未定义必崩。收敛为只留 `DOCKER_AUTH_CONFIG` 一种宿主侧形态、登录交给 pull 判决；键对、半对规则与本地镜像启发式全部删除。取证与原文见「补记」「取证」。