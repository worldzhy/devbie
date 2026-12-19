# Expert Review round113 — ADR-094 三条待修项的修复批次

scope：plan / changeset（`newbie-starter` dev `13bbfb5`、`devbie` dev `55a8e84b`）
评审类型：对抗式复核（含 1 轮独立代理反驳 + 主会话独立复现）
日期：2026-12-20（Asia/Shanghai）

## 1 锚点

| 仓 | branch | HEAD | 工作树 | 说明 |
| --- | --- | --- | --- | --- |
| newbie-starter | dev | `13bbfb5` | 0 dirty | 被审代码仓；remote dev 同 SHA（`ls-remote` 实测） |
| devbie | dev | `55a8e84b` | 0 dirty | ADR-094 / runbook / backlog；remote dev 同 SHA |

- 评审开始 `2026-12-20T02:01:17+0800`，结束 `2026-12-20T02:12+0800`。
- git 客户端：`/usr/bin/git` 2.39.5（Apple Git-154）。
- 评审期间无并行会话改动被审域（两仓 dirty=0），结论不需 provisional 标记。
- 运行环境：macOS 宿主，`docker compose` 2.40.0-desktop.1，bash 3.2.57；`npm run test:deploy` 在 `devbie-node:24` 容器（bash 5）内执行。
- **本会话与被审改动由同一会话完成**（用户即席要求复核）。按 §10.7 的补偿要求：所有关键结论升级为 `executed`，单凭 static 的判断不定 P0/P1。

## 2 范围与方法

审的文件（changeset 全量）：`deploy/scripts/{deploy,lib,render-env}.sh`、`deploy/test/{failure-report,release-plan}.test.sh`、`README.md`、`package.json`、ADR-094、`environment-runbook.md`、`backlog.md`。未审：这批改动未触碰的 lib.sh 其余函数、宿主仓装配面（本次不涉及）。

主张清单（changeset 自述的 9 条，逐条判定见 §4）：

| ID | 主张 | 依赖路径 |
| --- | --- | --- |
| K1 | 一次失败只打印一次报告（跨命令替换子 shell） | `lib.sh:390`、`lib.sh:449` |
| K2 | Prisma 恢复四步只在 `postgres-migrate` 失败时打印 | `lib.sh:418`、`lib.sh:430` |
| K3 | 漂移错误字段名不再带引号 | `lib.sh:860`、`deploy.sh:229` |
| K4 | `--plan` / `--apply` 在算模型前先按 secret 重渲染 `.env` | `deploy.sh:189`、`deploy.sh:224`、`lib.sh:703` |
| K5 | 因此 `services[]` 已包含 env 键/值变化引起的重建 | 同上 + `lib.sh:541`、`lib.sh:499` |
| K6 | 批准后 secret 变更会以"漂移"被 `--apply` 拒绝 | `deploy.sh:217-231` |
| K7 | 每次运行只读一次 secret | `lib.sh:685`、`lib.sh:720` |
| K8 | 被拒绝的 `--apply` 在渲染之前退出，不触碰 `.env` | `deploy.sh:203-215` |
| K9 | 新测试覆盖上述行为 | `deploy/test/failure-report.test.sh`、`deploy/test/release-plan.test.sh:187-215` |

方法：
1. 机械取证：`npm run test:deploy`（容器内）、`format:check`、`bash -n`。
2. 阴性对照：把 `13bbfb5^` 的 `lib.sh` 配新测试重跑。
3. 运行时探针（/tmp 下，不碰仓库）：compose `config --hash` 与容器 label 的语义对拍（2 组）、一次运行的 secret 读取次数（stub `aws` 计数）、secret 读失败时 `.env` 的字节数变化。
4. 反驳轮：1 个独立代理（无共享上下文，只给主张 + file:line），对 K1/K5/K6/K7 相关的 3 条核心结论逐条尝试推翻；主会话对代理新增的 EXTRA 独立复现。

## 3 结论摘要

**这批修复中 2/3 落地正确（K1/K3 经阴性对照验证），第 3 条（K4/K5）的机制前提被证伪，并新增 1 条 P1 回归：secret 读取失败会把宿主 `.env` 截断为 0 字节且流程继续。**

| 维度 | 评分 | 依据 |
| --- | --- | --- |
| 安全 | 3/5 | 无新增攻击面；但宿主 env 文件可被系统级失败清空（R113-01） |
| 架构/可靠性 | 2/5 | 把"派生文件渲染"从独立进程搬进进程内，丢了 fail-fast（R113-01）；方案模型口径建立在错误的 compose 语义上（R113-02） |
| 契约 | 2/5 | 补记 C 与 runbook 承诺了实现没有的能力（R113-02/R113-04） |
| 测试 | 3/5 | 新增失败报告测试有效（阴性对照 3 红）；但本次核心机制（渲染→模型）零覆盖 |
| 门禁 | 4/5 | `test:deploy`/`format:check` 全绿；哈希语义无门禁可挡（测试从不触碰 compose hash） |
| 治理 | 3/5 | ADR/runbook/backlog 写入"已修/已包含"的强断言，证据门禁未满足 |

## 4 主张判定表

| 主张 | 判定 | 依据（命令/输出摘要） |
| --- | --- | --- |
| K1 单次报告 | **成立** | 阴性对照：旧 `lib.sh` 跑新测试 → `not ok - a failure inside a command substitution reports once: 2 report(s)`；新代码 8/8 绿 |
| K2 迁移类恢复提示 | **成立**（附 P3 观察） | 新测试断言"非迁移失败无 `--- recovery ---`"；`clickhouse-migrate` / `db-seed` 失败现在无任何恢复提示（见 R113-05） |
| K3 字段名无引号 | **成立** | `plan_changed_fields` 输出 `services env`；`release-plan.test.sh` 断言通过 |
| K4 渲染先于算模型 | **成立**（代码事实） | `deploy.sh:189`、`deploy.sh:224` 在 `compute_release_plan` 之前调用 `render_env_file`；`--plan` 只写 `.env` + 方案文件 |
| K5 `services[]` 含 env 引起重建 | **不成立** | 见 R113-02：`config --hash` 不解析 env_file，env_file 服务的模型 hash 与容器 label 恒不相等 → 方案恒报 `recreate`（不是"能看见变化"，而是常量噪音） |
| K6 值变化触发漂移 | **部分成立** | 键集变化会改 `env[]` → 漂移可见；**仅值变化**（env_file 送达的键）四组 body 全同 → 放行（R113-04） |
| K7 一次读取 | **不成立** | 探针：一次 `--plan` 式运行 `aws get-secret-value` 被调用 **2** 次（`aws reads: 2`） |
| K8 拒绝不碰 `.env` | **成立**（static） | [deploy.sh:203](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/deploy.sh#L203) `validate_release_plan`、[deploy.sh:204](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/deploy.sh#L204) `release_plan_approval` 都在 [deploy.sh:224](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/deploy.sh#L224) 渲染之前；203-221 无写文件动作 |
| K9 测试覆盖 | **部分成立** | failure-report 测试有效；release-plan 只断言 render 的**形态**，不覆盖"渲染改变方案内容" |

## 5 P1

### R113-01【P1】secret 读取失败会清空宿主 `.env`，且失败被吞掉

- 仓/路径：`newbie-starter` — [deploy.sh:189](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/deploy.sh#L189)、[deploy.sh:224](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/deploy.sh#L224)、[lib.sh:685](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/lib.sh#L685)、[lib.sh:703](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/lib.sh#L703)
- 暴露面：template（下一次 `newbie template update` 进入 nightwatch-backend/frontend 镜像与 `/opt/<app>/scripts`）
- 可达性：系统级（AWS Secrets Manager 限流/网络失败/凭证过期），非攻击者可控
- 可利用性：需链条（失败触发 + 之后有人/重启拉起栈）
- 证据（executed，`newbie-starter` HEAD `13bbfb5` dirty=0，macOS bash 3.2.57；机制为 POSIX 命令替换丢弃子 shell 退出码，与 bash 版本无关）：

```
before: 16 bytes
aws: throttled
[2026-12-20T02:07:50+0800] ERROR: could not read secret app/prod/env
STILL RUNNING after a failed secret read
rc=0
after:  0 bytes
```

- 成因：`die` 在 `$(env_secret_json)` 子 shell 里执行，父 shell 只拿到空字符串；`render_env_file "" "$dest"` 的 `jq` 对空输入返回 0 并以 `>` 截断目标文件，`if ! printf … | jq …` 守卫因此不生效。改动前这条渲染是独立进程 `scripts/render-env.sh`（`set -e` + `umask 077` + 先写临时文件），失败即中止，`.env` 不受损。
- 影响：`--plan` 失败后宿主 `.env` 为 0 字节（下一次成功发布才会重写）；`--apply` 同样先把 `.env` 清空再在下一步报错。期间任何 `docker compose up`（人工排障、主机重启恢复）都会以空 env 拉起整栈。
- 复现：`PATH=<stub aws 返回非 0>:... bash -c 'source lib.sh; render_env_file "$(env_secret_json)" /tmp/x/.env'`。
- 关联（既有模式，非本批引入）：[deploy.sh:203](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/deploy.sh#L203)、[deploy.sh:204](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/deploy.sh#L204) 的 `PLAN_FILE="$(validate_release_plan …)"`、`APPROVAL_JSON="$(release_plan_approval …)"` 同样把 `die` 放在命令替换里。**（2026-12-20 更正）** 这两处是赋值位置，子 shell 的非零码会让赋值本身失败并触发 `set -e`，因而是立即中止；真正被吞掉的只有本批新加的"渲染参数位置"那一处。修 R113-01 时只需改渲染调用点，无需重写 203/204。
- 修复方向：`env_secret_json` 的调用不要放进命令替换（先赋值再判空，或让它失败即在父 shell 生效）；`render_env_file` 对空输入直接 `die`，并按 `mktemp` + `mv` 原子落盘；补一条"secret 读取失败时 `.env` 字节不变"的测试。

### R113-02【P1】补记 C 的模型前提不成立：`config --hash` 不解析 `env_file`

- 仓/路径：`newbie-starter` — [lib.sh:499](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/lib.sh#L499)、[lib.sh:541](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/lib.sh#L541)、[compose.framework.yml:41](file:///Users/worldzhy/src/newbie-starter/deploy/compose.framework.yml#L41)、[compose.application.yml:28](file:///Users/worldzhy/src/newbie-starter/deploy/compose.application.yml#L28)；`devbie` — [ADR-094:114](file:///Users/worldzhy/src/devbie/.trae/documents/decisions/ADR-094-release-change-plan-contract.md#L114)、[environment-runbook.md:136](file:///Users/worldzhy/src/devbie/.trae/documents/environment-runbook.md#L136)
- 暴露面：template + ops（批准依据）
- 可达性：不涉及权限，任何发布操作者可见
- 证据（executed，`docker compose` 2.40.0-desktop.1，/tmp 一次性项目，容器已拆除）：

```
# 同值的两个服务：svc-file 用 env_file，svc-env 用显式 environment
withfile label=b9a1de03a28f model=2ff46bcd6caf   ← 不相等
withlist label=b9a1de03a28f model=b9a1de03a28f   ← 相等

# 只改 .env 的值（A=1 → A=2）
container1 label b9a1de03… → container2 label 7abe8813…，`up -d` 输出 Recreate/Recreated
model hash v1 == model hash v2 == 778f3e65…
```

- 结论：容器 label 的哈希**包含** env_file 解析结果，`config --hash` **不包含**。`release_plan_services_json` 比较的正是这两者，于是所有经 `env_file` 拿 env 的服务（framework 的 `backend`、application 的 `db-seed`，以及宿主的 `postgres`、`postgres-migrate` 等）在方案里**恒为 `recreate`**，与 secret 内容无关；而真正随 `.env` 值变化的是 `${VAR}` 插值类服务（frontend 的 `HEARTBEAT_*`、datastores 的 `POSTGRES_*`）。
- 与 ADR 取证冲突：ADR-094 取证表记 staging 方案 `services` 仅 3 个 one-shot `run`、backend 不在其中，说明该宿主 compose 版本上两侧哈希一致。**本行为与 compose 版本强相关**，ADR 不应把它写成跨版本事实——这使 补记 C 的"services[] 已包含 env 变化引起的重建"从"未验证"变成"在可测版本上为假"。
- 修复方向（择一，需先定契约）：(a) 放弃 hash 比较，改为"模型解析后的 `environment` 值 vs 容器实际 env"逐服务比较（`config --format json` 已给出解析值，容器 `docker inspect .Config.Env` 已给出实际值），env 键集/值变化都能准确预告；(b) 保留 hash 比较但显式排除 env_file 服务、只用 env 面对比判定它们；(c) 若维持现契约，则删掉 补记 C 的能力承诺并在 D5 写明"env_file 送 env 的服务重建不在方案内"。无论哪种，先补一条能在本机 compose 上复现的测试，避免继续靠单版本取证。

## 6 P2

### R113-03【P2】"每次运行只读一次 secret"不成立（缓存跨不过命令替换）

- [lib.sh:685](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/lib.sh#L685) 的 `ENV_SECRET_FETCHED` 在 `$(env_secret_json)` 子 shell 内设置，父 shell 读不到。
- 证据（executed）：stub `aws` 计数，一次 `render_env_file` + 一次 `release_plan_env_json` → `aws reads: 2`；父 shell 内连调两次 `env_secret_json` → `aws reads: 1`。
- 后果：除多一次 API 调用外，渲染用的第 1 次读与 `env[]` 用的第 2 次读可能来自两代 secret（两次读之间 secret 被改 → 方案内部不一致）。注释里"never come from two different reads"是错的。
- 修复方向：缓存改为"文件/变量二选一"的显式传参（把 secret 作为参数传给 `render_env_file` 与 `release_plan_env_json`），或先 `ENV_SECRET_JSON="$(env_secret_json)"` 赋值再用。

### R113-04【P2】漂移检测对"仅 secret 值变化"不敏感，与补记 C 承诺相反

- [deploy.sh:217-231](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/deploy.sh#L217-L231)：body 四组里 `images`/`migrations` 与值无关，`env` 只比键集（[lib.sh:720](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/lib.sh#L720) 只取 `keys`），`services` 在 2.40 上对 env_file 服务是常量 `recreate`。
- 证据（executed，独立代理对拍）：只改 env_file 送达的键值 → `changed fields: []`（放行）；只改插值键值 → `changed fields: [services]`。
- 后果：批准后仅值变化时，`--apply` 照常执行，backend 整批重建只出现在 `report`——这正是第 3 条待修项要消除的现象，并未消除。
- 修复方向：随 R113-02 一并解决（env 值比较进入 `services` 判定），或显式在 ADR 收窄承诺。

## 7 P3

### R113-05【P3】恢复提示只覆盖 Prisma；测试未隔离 TMPDIR

- `clickhouse-migrate` / `db-seed` 失败现在没有任何恢复提示（[lib.sh:418](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/lib.sh#L418) 只认 `postgres-migrate`）。本批删除的 backlog 条目原文是"仅迁移类失败打印"，clickhouse 迁移失败属同类却无指引（条目正文见 `55a8e84b^:.trae/documents/backlog.md`）。
- `deploy/test/failure-report.test.sh` 未导出 `TMPDIR="$TMP"`，标记文件落在 `/tmp/deploy-failure-<pid>`，跑完不清理（`trap` 只删 `$TMP`）。

### R113-06【P3】错误消息丢了 secret id

- 旧消息 `secret <id> is not a JSON object` 改为 `the environment secret is not a JSON object`（[lib.sh:722-726](file:///Users/worldzhy/src/newbie-starter/deploy/scripts/lib.sh#L722-L726)），排障时少了定位信息。

## 8 误报剔除

- "`plan_changed_fields` 在 body 相等时会产出空串导致消息残缺"：不成立——`deploy.sh` 仅在不相等分支调用，且四组覆盖 body 全部字段。
- "`install_failure_trap` 的 `rm -f` 会让子 shell 的标记失效"：不成立——子 shell 不重新调用 install，只共享同一路径。
- "去掉 Prisma 恢复提示会让审批拒绝类失败没有排障指引"：按 backlog 原意属预期行为，不计 finding（clickhouse/db-seed 部分另记 R113-05）。

## 9 已核验通过的不变量

1. **失败报告单次化**：旧 `lib.sh`（`1ecb5bf`）跑新测试 3 红（`2 report(s)`、`2 block(s)`、"非迁移失败仍打恢复步骤"），新代码 8/8 绿——测试有检出能力，非"补丁存在"推理。
2. **恢复提示分类**：非 `postgres-migrate` 失败不再出现 `--- recovery ---`（executed）。
3. **漂移字段无引号**：`plan_changed_fields` 返回 `services env`（executed）。
4. **`render_env_file` 形态**：KEY=VALUE、换行转义为 `\n`、600、umask 还原（executed）。
5. **拒绝先于渲染**：过期/篡改/重放/无审批在 `deploy.sh:224` 之前退出，不触碰 `.env`（static，代码顺序确定）。
6. **门禁**：`npm run test:deploy` 全绿（容器 bash 5）；`format:check` 绿；`newbie-starter` 全部 `deploy/**/*.sh` 的 `bash -n` 通过。
7. **仓库状态**：两仓 dev HEAD 与远端一致，工作树干净。

## 10 覆盖率清单

- 审了：changeset 全部 7 个文件 + ADR-094 / runbook / backlog 的相关段落；compose 哈希语义（2 组探针）；secret 读取次数；secret 失败截断；两套 deploy 测试；容器内门禁。
- 没审：lib.sh 未被本批触碰的函数（converge/readiness/backup 等）；宿主仓（nightwatch-backend/frontend）的 deploy.yml 通知链路（本批不改，且已 grep 确认无 `--plan`/`--apply` 调用）；staging/prod 实机（未执行任何 SSM/远端操作，compose 版本差异只能标注"待宿主确认"）。
- 未执行但影响结论的项：宿主 compose 版本的 `config --hash` 语义（R113-02 已用本机 2.40 证伪"跨版本成立"，宿主侧仍需一次实测）。

## 11 修复优先级

1. **R113-01**（先做）：`.env` 截断是可在系统故障下丢配置的回归，且掩盖真实失败。
2. **R113-02**：决定 env 面判定口径（模型解析值 vs 容器实际 env），同时解决 R113-04；同步修正 ADR 补记 C 与 runbook 的承诺。
3. **R113-03**：随 R113-02 一起改（secret 只读一次，显式传参）。
4. R113-05 / R113-06：措辞与测试隔离。

## 12 台账指针

- 本报告：`devbie/.trae/documents/reviews/expert-review-2026-12-20-round113-adr094-followups.md`
- 待登记：R113-01..06 进 `devbie/.trae/documents/findings.md`（本会话按 §0.2 只评审，不改代码、不写 backlog）。