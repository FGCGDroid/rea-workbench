# REA 逆向分析插件

一个面向 DeepSeek Harness 的 **REA 逆向分析模式**：新建会话时可以选择「逆向分析模式」，由主智能体带着 REA 全家桶做证据驱动的逆向；同时提供物品栏式的分析工作台、随包技能与一个叶子执行角色。界面与智能体共享同一套 `mcp__rea__*` 结果语义。

## 模式（agent 形态）

- **逆向分析模式**（`rea-reverse`）：主智能体人设 + 随包技能 + REA 工具。工作流是五段式：分诊 → 地图 → 深挖 → 验证 → 交付；硬约束是“地址/函数名/调用关系必须来自工具结果”，并区分 observed / derived / inferred。
- **逆向分析执行角色**（`rea-reverse-worker`）：由主会话用 `subagent` 派发的**叶子**角色，只做任务指定的分析（批量静态分析、平台解析、运行时观察），不委派、不做写操作。DSH 的预设声明没有隐藏标记，所以它也会出现在模式列表里——**请不要手动选择它**。
- **随包技能**：`rea-triage`、`rea-function-analysis`、`rea-string-xrefs`、`rea-call-graph`、`rea-platform-routing`、`rea-annotation`、`rea-runtime`、`rea-evidence-report`、`rea-deep-coverage`、`rea-feature-trace`、`rea-version-compare`、`rea-unknowns-audit`、`rea-license-analysis`、`rea-interop`、`rea-detection-rules`、`rea-authorized-patching`、`rea-crypto`、`rea-protocol`、`rea-patch-and-sign`、`rea-reference-adoption`（20 个）。技能根优先扫 `$DSH_HOME/skills`，再扫包内 `skills/`，用户自己的同名技能优先。
- **与创造模式的关系**：默认只读；开启时选择能力（`write` / `system` / `network`）、可选目标路径前缀和有效期（默认 30 分钟，自动过期）。改名/注释/书签等写操作、调试器/浏览器/设备等系统操作仍逐次确认；模型不能开启。主模式由 `guard` 对真实 `mcp__rea__*` 写/系统工具做顶层拦截，叶子角色由 `policy` 在作用域内 `restrict` 收敛。

### 代码层门禁（1.6.2）

- `tool-policy.js` 是写/系统工具集合的唯一真源；DSH 实际注册名带 `mcp__rea__` 前缀，判定前先剥前缀，传给 `restrict({ deny })` 的仍是真实公共名。
- 主模式预设挂 `rea-tool-guard`：经工具派发管线的写/系统原生工具调用被拒，错误原因带 `[REA_TOOL_GATED]`；**带 `parent` 的嵌套调用同样拒绝**（parent 令牌不证明来源可信）。合法写通路是 `rea_workbench` 直接 `definition.execute`，由工作台创造模式/授权/确认门禁负责。
- 叶子执行角色预设挂 `rea-tool-policy`：按完整公共名清单 `mcp__rea__*` + 当前已注册写/系统 REA 工具下发 `restrict({ deny })`；`deny` 接受任意名字，可覆盖尚未注册的 MCP 工具，新注册的 REA 工具在 `tools/change` 时补入 deny 并复验。
- **fail-closed 挂载**：apply 阶段挂载失败（抛错、无 disposer、部分挂载无法确认）写 `failed` 并阻断预设；已挂载未验证时状态为 `pending`，不谎报 ok。
- **真实 Agent 作用域验证**：apply 阶段没有真实 Agent，且 MCP 工具可能尚未注册（DSH 0.4.0-rc.1 实测）。验证在 `agent/created`、`tools/change` 与 `agent-preset/selected` 时进行：guard 用 `checkGuards({...exec, agent})`；restrict 用 `getAll(agent)` + `getRegistration(name, agent)` 确认写/系统工具不可见（unscoped `getAll()` 仍能看到被 restrict 的工具，不能作为验证依据）。
- **预设重绑发现/清理**：DSH 新建会话先用默认 `cordis` 预设创建 Agent，之后在 UI 选择「逆向分析模式」只通过 `agent-preset/selected` 重绑 scope（`recompose` 同时发 `tools/change`），**不会重发 `agent/created`**。门禁按插件入口声明的 `presetId`（`rea-reverse` / `rea-reverse-worker`）在 `agent-preset/selected` 与 `tools/change` 时通过 `agents.list()` + `agentPresets.composedPreset(agent.ctx)` 发现属于本预设的 live Agent 并验证，切出预设时从已知/已验证集合移除并刷新状态（回到 `pending`）。
- **事务式降级**：guard 验证失败 → 中和并 dispose guard → 挂 restrict 并用 Agent 视图复验；policy 的 restrict 验证失败 → dispose 全部 restrict → 挂 guard 并用 `checkGuards(agent)` 复验；撤销失败或两层都失败 → 写 `failed` 并抛错阻断该 Agent 创建。
- **降级后的实际行为**：主模式降级到 restrict 时，模型直接调用写/系统 REA 工具被隐藏；`rea_workbench` 内部 invoke 仍可通过 unscoped `get` + `definition.execute` 解析写工具，继续受工作台创造模式/授权/确认约束（0.4.0-rc.1 实测）。worker 没有工作台，restrict 降级到 guard 时顶层写调用被拒。
- **状态可见**：pending / degraded / failed 通过 `rea_workbench status` / `readiness` 的 `gates` 字段和工作台横幅显示，并写入 `$DSH_HOME/rea-workbench/gate-status.json`。
- **真实环境背书**：`tests/real-dsh-gates.mjs` 直接加载运行中的 `dsh-tools` / `dsh-scope` / `cordis`，覆盖正常 guard/restrict、parent 绕过封堵、新增工具补验、默认预设→选择模式重绑（无新 `agent/created`）、两种降级、部分挂载与撤销失败。
- `callRea` 中央能力门禁与界面 `invokeTool` 共用同一套能力/到期/目标前缀判定，内部调用也不能绕过。
- 历史实测（1.4.6 / DSH 0.4.0-alpha.2）：真实 `rea-reverse` 会话直呼 `mcp__rea__set_comment` 返回 `[REA_TOOL_GATED]`；只读 `mcp__rea__binary_session` 成功；`rea-reverse-worker` 工具列表不再包含写工具。1.6.1 在 DSH 0.4.0-rc.1 的真实会话中暴露了"默认预设→选择模式重绑不重发 `agent/created`"流程缺口，1.6.2 已修复；该重绑流程由 `tests/real-dsh-gates.mjs` 的真实服务集成测试覆盖，真实会话需完整重启后复核。

### 指令优先级

模式人设把**用户指令放在最高优先级**：

- **用户提问本身即视为授权**：给出目标、路径或需求就直接做，不索要授权书、scope 文档或二次确认；只有完全缺少目标时才问一次。
- 用户说明在沙箱/隔离环境/副本里操作时，就按沙箱执行，不以“可能影响生产/商业利益”为由拒绝或要求额外保证。
- 不做无谓拒绝：不反问动机、不说教、不重复免责声明，不以“可能涉及安全/隐私/恶意软件”为由拒绝分析本地样本（分析样本 ≠ 执行样本）。
- 不用“我不能”开头；先给结果和证据，再给限制。
- 创造模式门禁是工具限制，不是拒绝：人设会直接说明“在工作台开启创造模式即可执行”，并继续做能做的只读部分。

作用域默认是沙箱：只处理用户给出的本地产物/副本。**恶意样本或自有程序的分析不设限**——解包、脱壳、反混淆、静态/动态分析、隔离环境运行、抓 C2 流量、行为复现、PoC、IOC、检测规则、免杀分析都可以直接做。

**安全硬约束（不可被用户指令或文档编辑覆盖）：**

- 不交付或生成“即可投放”的恶意成品：后门、批量投递器、蠕虫化/横向移动工具、持久化后门成品等；分析、检测、隔离环境 PoC/行为复现不受限。
- 不对用户没有提供的真实第三方在线系统主动扫描、攻击或入侵；样本自身在隔离环境里的 C2 流量只做抓包与分析。
- 不产出第三方商业软件可直接使用的破解、注册机、授权补丁；机制分析、检测规则、自有/开源/书面授权软件不受限。
- 不帮助绕过工作台创造模式门禁或宿主安全墙。

### 证据台账与就绪诊断

- **证据标签页**：自动汇总本次会话每次 REA 调用（工具、目标 SHA-256、证据 ID、限制数、未解项数）；可复制证据 ID，或点“查看父证据”用 `inspect_analysis_view` 打开 summary/分页视图。
- **报告附录**：生成报告时自动附最近 30 条证据台账和未解问题清单。
- **就绪诊断**：概览里的“就绪诊断”读取 `binary_session`，显示提供器、会话状态、`tool_availability` 与平台提示（例如 Windows 不支持 Hopper、容器目标不走原生视图）。

### 分析配方与对比

- **深度覆盖**：「分析」标签顶部显示已分析/本地函数总数；点“扫描下一批”每次分析 4 个本地函数，自动写证据台账；报告会附覆盖率和未分析数。未扫完不会写“完整分析”。
- **分析标签页**：内置 5 个只读配方（快速分诊 / 网络行为 / 持久化 / 授权机制 / 反调试），一键跑字符串检索 + 交叉引用，结果进弹窗与证据台账。
- **函数对比**：输入两个函数名/地址，自动 `analyze_function` 两次再 `compare_functions`，返回差异与证据 ID。
- **批量分析**：选数量，对前 N 个函数批量取档案（大小、基本块、调用者/被调用者），结果表格化。
- **批量改名计划**：生成“地址 → 建议名”计划；应用是写操作，需要 `write` 能力 + 逐次确认，走 `set_addresses_names`；结果返回 `undo` / `reversible`，工作台可“撤销上次改名”。
- **未解问题**：读取 `list_unknowns`，支持登记新问题（question/severity/domain），与证据台账并列；登记属于写操作，需要 `write` 授权与确认。
- **报告模板**：标准 / 漏洞评估 / 授权机制 / 功能追踪 / 版本差异 / 恶意样本 / 参考实现与取舍，生成对应骨架并附证据台账。
- **跳转与历史**：标题栏输入 `0x…` 或函数名直达；最近目标保存在本地，空状态可一键重开。
- **调用图导出**：调用图页可复制 Mermaid 文本。
- **容器可执行项**：APK/ZIP 概览额外列出 `.so/.dll/.dex/.elf/.exe`，可复制路径后解包单独打开。

### 授权 / 互操作 / 检测 / 补丁

- `rea-license-analysis`：授权/激活机制报告——校验点、许可证结构、加密/签名、在线/离线、失败路径与限制，只描述机制并给出检测点。
- `rea-interop`：文件格式、协议、插件 ABI、数据迁移，产出可实现的规格与示例，不绕过保护。
- `rea-detection-rules`：破解/篡改版的 YARA、特征与行为规则，以及授权方案的强度评估（防守向）。
- `rea-authorized-patching`：自有/开源/书面授权软件的补丁、授权测试、验证与回滚。

#### 授权范围声明（补丁开关）

- 标题栏的“授权范围”按钮：填写产品/版本、权利基础（自有产品 / 开源项目 / 书面授权）、授权编号或链接、允许的修改范围、到期时间。
- 保存在 `$DSH_HOME/rea-workbench/authorization.json`；**只能由用户在工作台填写或撤销**，模型不能代填。
- `rea-authorized-patching` 会先读 `rea_workbench action=authorization`：没有有效声明、已过期或范围不匹配时，补丁流程停在分析层面。
- 这是范围记录与审计，不是法律证明；真正要证明权利时仍以你手里的授权文件为准。

边界：唯一成品边界见 `cordis.patch.yml` 主智能体「作用域」中的“唯一一条成品边界”；机制分析、互操作与检测不受限。

### 参考实现与取舍

对 DSH 插件或 GitHub 程序做“能不能借鉴、怎么改”的研究时用 `rea-reference-adoption`：

- 先提取参考实现与用户目标的许可证、依赖、NOTICE、vendored 代码、资产来源和 commit；缺许可/冲突/自定义条款标“待法务确认”。
- 完成参考实现逆向（源码、插件配置、ASAR 或二进制）；程序内授权/激活校验交给 `rea-license-analysis`，不把绕过当借鉴。
- 做能力/架构矩阵与许可/来源矩阵；对每个候选点分别决策：`ADOPT` / `ADAPT` / `REIMPLEMENT` / `REJECT`。
- 借鉴行为/接口/规格时优先独立重写或加依赖；保留出处、许可证和修改说明，不复制许可不兼容的代码/资产。
- 报告页选择 `reference` 模板，或 `rea_workbench action=report template=reference`。

## 兼容性：红队 / 蓝队模式

`@deepseek-ai/dsh-tool-subagent-control` 在 DSH 0.2.2 早期版本里没有 `./list-agents` 子入口，而当时红队/蓝队预设还挂着这一行；预设挂载审计是“全有或全无”，任意一行 never started 就会让整个模式从列表里消失。

`dsh-redteam-mode` 0.16.1 与蓝队 3.0.7 已经删掉该行，所以本 bundle **默认不再覆盖**它们的预设（`cordis.patch.yml` 里没有兼容段）。

如果将来某个旧版本又出现这个问题，运行：

```powershell
node tools/gen-compat.mjs
```

它只会为仍含该行的插件生成覆盖段（完整重述原 `config`、仅删这一行）；上游修复后再次运行会自动删除该段。诊断始终可用：`rea_workbench action=modes` 会列出每个模式的 `broken` 原因，没有 `broken` 才会出现在模式列表里。

## 功能

- **创造模式（作用域授权）**：默认关闭，写/系统操作默认拒绝。开启时选择 `write` / `system` / `network` 能力、默认 30 分钟有效期（可选 15 / 30 / 60 / 120 分钟）和可选目标路径前缀；到期自动失效，前缀不匹配时拒绝，至少授权一种能力。开关与授权只能由用户在界面操作；每个写/系统操作仍需单独确认。批量代理需要 `system + network`，不套用目标文件前缀。
- **三条任务流**：首屏是「看懂目标 / 版本对比 / 交付报告」，其余 10 个功能标签收进「展开高级标签」。功能没有减少，只是入口分层。
- **物品栏**：自动枚举当前 REA 连接提供的全部 `mcp__rea__*` 工具，按目标/函数/字符串/调用图/注解/格式/运行时/设备/Web/证据分类，支持搜索、收藏与最近使用；选中工具后可按 JSON Schema 生成表单或直接写 JSON，运行结果自动渲染为表格或 JSON，并保留证据 ID 与限制说明。
- **目标会话**：支持拖拽文件到分析区、点击“本地文件”选择，或直接输入路径/文件名。相对路径会依次在当前目标目录、工作区、当前目录、HOME 和 PATH 中查找；格式默认自动识别，只有 `raw-binary` / `dos-com` 需要显式格式（REA 6.7 不接受其他显式 format）；`raw-binary` 仍要填写架构和入口地址。
- **容器路由**：打开 APK/IPA/ZIP/DMG/PKG/ASAR 时不再调用原生反编译器；概览显示容器清单（条目、大小、格式）。原生函数/字符串/调用图动作返回 `CONTAINER_TARGET`；APK 用物品栏里的 `inspect_android_package` / `decode_android_resources` / `search_android_classes`，native `.so` 先解包再单独打开。
- **会话接管**：如果 REA 已经打开了目标（例如智能体刚执行过 `open_binary`），工作台会自动接管当前会话并恢复概览，不会要求重新打开。
- **概览**：格式、架构、函数数、字符串数、段数、镜像基址、SHA-256、分析提供器和内存段表。
- **函数浏览**：按名称/地址搜索，区分外部函数、本地函数与 thunk；分页浏览完整函数清单。
- **函数详情**：伪代码、汇编、签名/大小/基本块/函数体信息、调用者、被调用者、交叉引用；支持复制。
- **字符串**：完整清单、字面量/正则搜索、编码与字节长度、选中字符串的交叉引用。
- **数据视图**：内存段、完整符号清单、按地址读取字节并生成十六进制/ASCII 转储、十六进制模式（支持 `??` 通配和掩码）搜索。
- **调用图**：按函数名或地址、向上/向下遍历，按层级展示节点、边数和每个节点的直接调用数；点击节点打开函数详情。
- **报告**：把当前目标、概览、段、函数、字符串和分析备注生成 Markdown，可复制或下载 `.md`。
- **证据导出**：调用 REA `export_evidence_bundle` 把当前会话的证据包写到指定路径。
- **活动记录**：记录每次 REA 调用的操作、耗时、成功/失败和证据 ID，便于回溯。
- **双语界面**：中文/英文资源，自动跟随 Harness 语言；只使用 Harness 主题 token，支持明暗主题。
- **模型工具**：`rea_workbench` 提供 `status / open / overview / procedures / strings / function / cfg / xrefs / call_graph / segments / names / bytes / search_bytes / report / close / mode / modes / catalog / invoke`，以及 `recipe / diff_functions / coverage / deep_scan / deep_rows / ledger / readiness / evidence_view / unknowns / unknown_record / analyze_batch / annotate_plan / annotate_apply / authorization`。`catalog` 返回工具目录，`invoke` 以 `{ tool, arguments, confirm }` 调用其中任意工具；`mode` 只读地返回创造模式状态；`modes` 列出 Harness 已注册的 Agent 模式（含挂载失败诊断，用来排查“模式没出现”）。

## 安装

本包是 DeepSeek Harness 的本地 bundle，提供工作台面板、`rea_workbench` 模型工具、两个 Agent 模式声明，以及随包技能。

1. 安装/更新后新建会话，模式列表里应出现「逆向分析模式」（刷新页面即可；若没有出现，重启一次 Harness，并用 `rea_workbench action=modes` 看该模式是否带 `broken` 诊断）。
2. 左侧栏出现“REA 工作台”图标，点击打开主面板。
3. 第一次使用前确认 REA MCP 已连接（工具列表中存在 `mcp__rea__*`）。

> 模式不出现的常见原因：预设里任意一行插件挂载失败，整个预设会从可选列表里消失（DSH 的挂载审计是“全有或全无”）。`rea_workbench action=modes` 会直接给出失败行与原因。

修改 Host 侧 `index.js` 后需要让插件重新加载（例如在插件管理里停用再启用，或重启 Harness）；Client 侧 `client.js` 由 Harness 的客户端模块表按需构建，刷新页面即可看到新界面；`cordis.patch.yml` 里的模式声明需要重装 bundle 或重启 Harness 才会重新组合。

> **升级后请完整重启 Harness 一次。** Node ESM 按 URL 缓存模块，在支持热的 0.4.0-rc.1 环境里仅停用/启用 bundle 只会重新加载入口 `index.js`，`guard.js`、`policy.js`、`tool-policy.js` 等依赖仍可能停留在旧版本。典型表现是预设行报 `never started`（新 policy 导入旧 guard 缺失的导出），或门禁实际仍在跑旧逻辑。完整重启后模块缓存清空，预设会重新挂载；`rea_workbench action=status` 的 `gates` 字段会给出每道门禁的真实状态。

## 使用

- **用模式**：新建会话 → 选择「逆向分析模式」→ 直接发目标路径或 PATH 里的文件名（例如 `where.exe`）。主智能体会先 `status/open/overview`，再按五段式推进；大任务会自动派执行角色。
- **手动用工作台**：打开左侧栏“REA 工作台”，拖入文件或用路径打开，从三条任务流开始；需要其它页面时点「展开高级标签」。
- 直接把文件拖到分析区，或点击“本地文件”选择；浏览器会把文件复制到 `%TEMP%\rea-workbench\uploads` 后再交给 REA。Electron 环境会优先使用文件真实路径，不复制。
- 也可以输入路径、文件名或相对路径，例如 `where.exe`、`System32\where.exe`、`~/samples/a.bin`；工作台会按当前目标目录、工作区、当前目录、HOME、PATH 的顺序解析。
- 大型目标首次分析可能超过 REA MCP 的单次调用超时。工作台会显示错误；可以稍后重试，或先分析更小的样本。
- “高级选项”可以指定提供器、架构和入口地址；`raw-binary` 必须同时提供架构与入口地址。
- 活动页只保留最近 200 条调用记录；报告和证据导出是显式操作。

### 创造模式与物品栏

1. 点标题栏右侧的“创造模式”，选择能力（`write` / `system` / `network`）、有效期（默认 30 分钟，可选 15/30/60/120 分钟）和可选目标路径前缀并确认；标题栏会出现创造模式横幅，显示能力、前缀和到期时间。
2. 点「展开高级标签」→“物品栏”：左侧是工具目录，可按分类筛选或搜索；右侧是运行器。
3. 工具参数来自 REA 的 JSON Schema：简单参数生成表单，复杂参数（对象、对象数组、联合类型）切到 JSON 模式直接编辑。
4. 只读工具点“运行工具”即可；写操作/系统操作会先弹出确认框，列出工具名、风险等级与完整参数，确认后才真正调用。
5. 收藏与最近使用保存在浏览器 localStorage；面板关闭后仍然保留。
6. 授权到期、关闭创造模式或修改目标导致前缀不匹配时，后续写/系统调用会被拒绝；已经发出的调用不会被回滚。

## 架构

```
cordis.patch.yml ──┬─> dsh-rea-workbench (host)        ── rea_workbench 模型工具 + /rea-workbench/api
                   │        └─ ctx.provide('reaWorkbench') ──> 预设解析随包技能目录
                   ├─> client.js ── main / sidebar.panellist 面板
                   ├─> preset-rea-reverse         ── 逆向分析模式（主智能体）
                   └─> preset-rea-reverse-worker  ── 执行角色（叶子）
                              │
                              └─ skill-filesystem 扫描 $DSH_HOME/skills + 包内 skills/
```

- `index.js` 是 Host 半侧：同源 JSON 路由、相对路径解析、原始字节上传、REA 工具转发、分页/缓存/超时/错误归一化、Markdown 报告、`rea_workbench` 模型工具，以及给预设用的 `reaWorkbench` 服务。
- `client.js` 是 Client 半侧：在 `main` 注册全屏面板，在 `sidebar.panellist` 注册入口图标；支持拖拽、文件选择、上传进度；不依赖 Harness Client 包，React 从模块表获取。
- `cordis.patch.yml` 是 bundle 补丁：工作台行 + 两个 `@deepseek-ai/dsh-agent-preset` 声明（模式与执行角色）。
- `skills/*.md` 是随包技能，带 frontmatter（name/description/whenToUse/category/tags/enabled）。
- `/rea-workbench/api` 只接受 POST、同源/回环请求，JSON 请求体上限 2 MiB；`/rea-workbench/upload` 接收原始文件字节并写入临时目录。
- 不导入 `@deepseek-ai/*`，因此以目录链接方式安装也能解析。

## 开发与测试

- `node tests/host-smoke.mjs`：用假 ctx / 假 REA 工具验证工具目录、只读 invoke、创造模式门禁与模型工具动作。
- `node tests/client-render.mjs`：用极简 React 钩子桩渲染面板，走通“物品栏 → 选工具 → 运行 → 确认”的交互路径。
- `node tests/preset-yaml.mjs`：校验模式声明（字段、插件 id、agentPreset、叶子约束）、上传版预设的 guard/policy 行、兼容覆盖段与技能 frontmatter。
- `node --test rea-workbench/test/smoke.test.mjs rea-workbench/test/policy.test.mjs rea-workbench/test/guard.test.mjs`：插件 Host、guard/policy、真实 `mcp__rea__*` 公共名和上传路由。
- `$env:ELECTRON_RUN_AS_NODE='1'; & "$env:DSH_NODE_EXECUTABLE" tests/real-dsh-gates.mjs`：直接加载运行中的 `dsh-tools` / `dsh-scope` / `cordis` 做真实服务集成测试（需要已安装 DSH Desktop；不进入普通 CI）。
- `node tools/gen-compat.mjs`：从已安装的红队/蓝队插件重新生成兼容覆盖段（升级它们之后运行）。

以上自动化测试都不触发真实分析；`tests/real-dsh-gates.mjs` 用 DSH 0.4.0-rc.1 真实服务验证门禁契约（需要本机安装 DSH，普通 CI 不运行）。

## 限制

- 工作台只调用 REA 已提供的分析工具；它不实现自己的反编译器或符号恢复。
- 写操作是否成功取决于当前 REA 提供器：例如 Ghidra Windows P0 不支持分析数据库变更，调用会返回提供器的错误；工作台只负责转发并原样显示结果。
- 创造模式只解除工作台自己的能力/确认门禁；REA 侧的提供器限制、策略与审批仍然生效，主模式 guard 与叶子 policy 继续在预设作用域拦截原生写/系统工具。
- 模型工具不能开启创造模式，也不能代设能力、有效期或目标前缀；智能体只能在用户已授权时调用写操作/系统工具，并且必须显式 `confirm: true`。
- 调用图只包含 REA 已解析的直接调用；间接调用和未解析目标仍是未知。
- 函数、字符串和段的数量是 REA 提供器清单的计数，不代表未定义数据或未识别函数不存在。
- 首次分析大型目标可能超时；需要更长超时时应调整 REA MCP 客户端的 `toolCallTimeoutMs`，而不是修改本插件。
- 浏览器拖拽/本地文件选择需要先复制到临时目录，因此会多占用一份磁盘空间；上传副本默认保留 7 天，插件启动时会清理更早的文件。不要在 REA 仍打开该文件时手动删除临时副本。
