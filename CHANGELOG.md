# Changelog

## 1.6.2 — 2026-12-27

### 修复

- **修复新会话「默认预设 → 选择逆向分析模式」后门禁一直 `pending`**：DSH 新建会话时先以默认 `cordis` 预设创建 Agent 并触发 `agent/created`；随后在 UI 选择 `rea-reverse` 只触发 `agent-preset/selected` 并重绑 Agent scope（`recompose` 同时发出 `tools/change`），**不会重发 `agent/created`**。1.6.1 只在作用域内 `agent/created` 时把 Agent 加入 `knownAgents`，因此新会话重绑流程下门禁永远停在 `pending`（1.6.1 真实会话已复现，会话日志确认 `session` header 为 `agentPreset:"cordis"`，之后只有 `agent-preset/selected`）。
- **预设重绑发现/清理**：`installGate` 新增可选 `presetId`（guard 声明 `rea-reverse`，policy 声明 `rea-reverse-worker`）。
  - `agent-preset/selected`（global 监听 `(sessionId, agentPreset)`）：按 sessionId 取 live Agent；切入本预设即加入已知集合并立即验证，失败按 fail-closed 抛错；切出预设即从已知/已验证集合移除并重新发布状态。
  - `tools/change`（global）：先通过 `agents.list()` + `agentPresets.composedPreset(agent.ctx)` 同步 live Agent 的预设归属（composed 为本预设则加入并验证；已切出则移除），再执行原有复验/补 deny 逻辑。
  - 作用域内 `agent/created` 的验证与 `agent/disposed` 清理保持不变。
- **测试补强**：真实 DSH 服务集成测试新增 2 项（共 12 项），分别覆盖 guard 与 policy 的真实新会话流程（先默认预设创建 Agent → 重绑到目标预设，只有 `tools/change` / `agent-preset/selected`，无新 `agent/created`），验证发现、验证、切出清理与再次切入恢复；同时断言重绑前后 `checkGuards` / `getAll(agent)` / 派发调用的真实行为。插件单元测试新增 2 项（共 43 项）；`rea-workbench/test/fake-host.mjs` 增加可选 `agents` / `agentPresets` 服务模型（仍只覆盖本包状态机，真实作用域链由集成测试验证）。
- 清理临时诊断 bundle 与调试日志；发布包不含任何调试代码。

### 验证

- host 27/27、client 14/14、preset 12/12、插件单元测试 43/43、真实 DSH 服务集成测试 12/12（DSH 0.4.0-rc.1）。
- 1.6.2 的重绑路径由加载真实 `cordis` / `dsh-scope` / `dsh-tools` 的服务集成测试验证；由于本机 DSH 进程内存在活跃 Agent 且 Node ESM 模块缓存不会自动刷新，需完整重启后在真实新会话中复核 `status.gates` 从 `pending` 变为 `ok`。

## 1.6.1 — 2026-12-27

### 安全 / 修复

- **修复 1.6.0 在 DSH 0.4.0-rc.1 重启后的门禁误判**：真实 `checkGuards(exec)` 按 `exec.agent` 解析守卫层；apply 阶段没有真实 Agent、MCP 工具也可能尚未注册。原“启动前验证”在预设作用域必然失败，导致两道门禁全部 `failed`、预设不可用。现已移除该错误预检。
- **验证改到真实 Agent 作用域**：apply 阶段挂载并置 `pending`；在 `agent/created` 拿到真实 Agent scope 后，guard 用 `checkGuards({...exec, agent})` 逐个探测固定清单 + 该 Agent 可见的新 REA 工具；restrict 用 `getAll(agent)` 与 `getRegistration(name, agent)` 验证写/系统工具确实不可见（unscoped `getAll()` 不受 preset restrict 影响，不能当验证依据）。`tools/change`（global 监听）时复验并覆盖新注册的 MCP 工具。
- **移除 `parent` 豁免**：`ToolExecution.parent` 只证明存在嵌套，不证明来源可信（PTC `run_code` 会给任意子调用附 `parent: { token: parent.token, host }`）。现在所有经工具派发管线的写/系统 REA 调用一律拒绝；`rea_workbench` 的合法写通路是直接 `definition.execute`，由工作台创造模式/授权/逐次确认负责，不受守卫影响。
- **降级行为按实测更正**：主模式 guard 失效降级 `restrict` 后，模型直接调用写/系统 REA 工具被隐藏；但 0.4.0-rc.1 下 `rea_workbench` 内部 invoke 通过 unscoped `get` + `definition.execute` 仍能解析写工具，继续走创造模式确认通道。worker 没有工作台，`restrict` 降级 guard 时顶层写调用被拒。
- **事务式回滚与阻断**：guard 验证失败先中和（`active=false`）并 dispose 再降级 restrict；policy 的 restrict 验证失败先 dispose 全部 restrict 再降级 guard；撤销失败、两层都失败或注册表读取失败无法降级时写 `failed` 并抛错阻断该 Agent 创建。挂载抛错/无 disposer/部分挂载无法确认时写 `failed` 并阻断预设。
- **避免误伤内置工具**：派发层 `decide()` 改用 `isGatedRegisteredTool()`，只认 `mcp__rea__*` 与固定清单，不再把 REA 的裸名前缀模式套到 DSH 内置工具上（`load_workspace_dependencies` 不再被 `^load_` 误拦）。
- **真实环境背书**：新增 `tests/real-dsh-gates.mjs`，直接加载运行中的 `cordis` / `dsh-tools` / `dsh-scope`（真实 `ToolsService`、`NativeToolRegistry`、`checkGuards`、`restrict`、`getAll`、scope 链、事件），覆盖正常 guard/restrict、parent 绕过封堵、先 Agent 后注册工具、两种降级、部分挂载、撤销失败与降级后的工作台内部调用。

### 验证

- host 27/27、client 14/14、preset 12/12、插件单元测试 41/41、真实 DSH 服务集成测试 10/10。

## 1.6.0 — 2026-12-27

### 安全

- **启动前独立验证**：guard 用真实 `checkGuards` 逐个探测预期写/系统工具（含新增 MCP 工具），policy 用 `getAll` 确认写/系统工具已从可见清单消失；不再只看 API 返回值。
- **事务式回滚**：一级门禁挂载成功但验证失败时先调用 disposer 撤销，再进入下一级；无法撤销或已部分生效时直接阻断预设（fail-closed），避免残留权限状态。
- **失败状态可见**：门禁状态写入 `$DSH_HOME/rea-workbench/gate-status.json`，并通过 `rea_workbench status` / `readiness` 的 `gates` 字段和工作台顶部横幅显示失败门禁、模式和原因。
- **回归覆盖**：guard 失败、restrict 失败、两者都失败、独立验证失败、撤销失败、guard/restrict 部分挂载、ctx.tools 缺失。
- **避免误伤内置工具**：已注册工具只对 `mcp__rea__*` 公共名和固定写/系统清单生效，不再把 REA 的裸名前缀模式套到其它插件/DSH 内置工具上（修复 `load_workspace_dependencies` 被 `^load_` 误拦）；同时新增 REA 工具（如 `capture_web_screenshot`）仍会按前缀规则自动纳入门禁。

### 验证

- host 27/27、client 14/14、preset 12/12、插件单元测试 47/47。

## 1.5.1 — 2026-12-27

### 安全

- **门禁改为 fail-closed**：移除 guard / policy 挂载失败时的静默放行。
- guard 挂载失败时降级到 `restrict`，把写/系统工具从作用域隐藏；旧版拒绝未知名字时退回已注册门禁集合。
- policy 的 `restrict` 失败时降级到 guard，顶层写/系统调用仍被拦截。
- guard 与 restrict 均不可用（或 `ctx.tools` 缺失）时抛错阻断预设，不再继续运行未受保护的会话。

### 验证

- host 26/26、client 14/14、preset 12/12、插件单元测试 37/37。

## 1.5.0 — 2026-12-27

### 新增

- **`rea-reference-adoption` 技能**：对 DSH 插件或 GitHub 程序先提取许可证/依赖/NOTICE/资产来源，再完整逆向参考实现，最后与用户目标逐项对比并输出取舍矩阵。
- **取舍模型**：`ADOPT`（直接依赖/采用）、`ADAPT`（改造借鉴）、`REIMPLEMENT`（按规格独立重写）、`REJECT`（不采用）；覆盖 clean-room、署名/NOTICE、copyleft、资产与专利/商标待确认项。
- **报告模板 `reference`**：许可与来源清单、参考实现逆向、能力/架构对比、许可/来源对比、取舍矩阵、借鉴计划。
- 主/上传版预设定向流程加入该技能，技能总数 20，报告模板 7 种。

### 验证

- host 26/26、client 14/14、preset 12/12、插件单元测试 34/34。

## 1.4.6 — 2026-12-26

### 修复

- **guard 识别真实公共名**：`mcp__rea__*` 前缀工具现在按裸名规则判定；顶层直呼写/系统工具返回 `[REA_TOOL_GATED]`。
- **policy 真正收敛公共名**：`deny` 保留真实 `mcp__rea__*` 注册名，不再依赖预设加载时 `getAll()` 是否能看到继承工具。
- **叶子角色门禁**：先按完整公共名清单提前 `restrict`；旧版 DSH 拒绝未注册名字时退回已注册门禁工具集合，两者都失败才降级放行。
- `rea-workbench/test` 新增真实公共名回归测试，防止后续升级再次失效。

### 验证（DSH 0.4.0-alpha.2）

- host 25/25、client 13/13、preset 12/12、插件单元测试 34/34。
- 真实 `rea-reverse` 会话直呼 `mcp__rea__set_comment` → `Error: [REA_TOOL_GATED]`。
- 同一会话直呼只读 `mcp__rea__binary_session` → 调用成功。
- 真实 `rea-reverse-worker` 子智能体工具列表不再包含 `mcp__rea__set_comment`，只读工具保留。

## 1.4.5 — 2026-12-26

### 新增

- **工作台三条任务流**：首屏改为「看懂目标 / 版本对比 / 交付报告」，其余 10 个功能标签收进「展开高级标签」。
- **作用域授权**：创造模式支持 `write` / `system` / `network` 能力、目标路径前缀和自动到期（默认 30 分钟，界面可选 15/30/60/120 分钟）；开启时必须至少授权一种能力。
- **可逆改名**：批量改名结果返回 `undo` 与 `reversible`，工作台新增「撤销上次改名」。

### 安全

- `callRea` 增加中央能力门禁，按 `riskOf` 判定；内部调用无法绕过能力、到期和目标前缀检查。
- 写/系统操作仍需逐次 `confirm`；`record_unknown` 等写类工具纳入 `write` 能力。
- 上传版强约束预设加入 `rea-tool-guard`（主模式）与 `rea-tool-policy`（叶子角色）。
- `policy` 收敛同时覆盖已注册且命中写/系统前缀的新工具。

### 验证

- host 25/25、client 13/13、preset 12/12、插件单元测试 30/30。

## 1.4.4 — 2026-12-26

### 修复

- **DSH 0.4.0 兼容**：`engines.dsh` 放宽到 `>=0.2.2-rc.5 <0.5.0-0`，支持当前运行的 `0.4.0-alpha.2`。
- 移除预设中 DSH 0.3.0-rc.3 已删除的 `workflow-ptc` / `tool-workflow` 行，修复「逆向分析模式」预设 `broken`。
- 工作版与上传版 `cordis.patch.yml` 同步清理；保留用户修改的人设正文。

## 1.4.3 — 2026-12-16

### 修复

- 移除创造模式下的黑色边框：去掉 `.rea-root.creative` 的 `box-shadow` 和 `.rea-header` 的 `border-top`。
- 创造模式状态仍由顶部「创造模式」开关和提示条显示。

## 1.4.2 — 2026-12-16

### 修复

- **DSH 0.3.0 工具注册表 API**：`ctx.tools.definitions()` 已移除，改用 `ctx.tools.getAll()`（保留旧版回退）。
- 修复工作台提示「未检测到已连接的 REA 工具，当前显示内置目录」：catalog 现在从实时工具注册表读取 207 个 REA 工具，`source` 恢复为 `tools`。
- `policy.js` 同步改用 `getAll()`，避免预设作用域收敛失效。

## 1.4.1 — 2026-12-14

### 修复

- **DSH 0.3.0 兼容**：`engines.dsh` 从 `>=0.2.2-rc.5 <0.3.0-0` 放宽到 `>=0.2.2-rc.5 <0.4.0-0`，支持当前运行的 `0.3.0-rc.2`。
- 在 `0.3.0-rc.2` 上验证：工作台工具、`rea-reverse` / `rea-reverse-worker` 预设、主面板与侧栏 slot 均正常加载。
- 无 API 迁移需要：`ctx.tools`、preset、client slots 在 0.3.0-rc.2 上仍可用。

## 1.4.0 — 2026-12-10

### 变更

- **包名修复**：`@local/rea-workbench` → `dsh-rea-workbench`，与 DSH 插件命名保持一致；Release 资产改为 `dsh-rea-workbench-*.tgz`。
- **目录迁移**：插件从 `插件合集V2.0\rea逆向` 移入本仓库 `rea-workbench/`，profile 链接改为 `dsh-rea-workbench` → 本仓库。
- 补齐 `guard.js` 到 `files`，保留 `guard` / `policy` / `tool-policy` 导出。
- 修复报告「内存段」表的长度与权限列：按 `list_segments` 计算长度，权限输出 `r-x` / `rw-`。
- 补齐 `author`、`repository`、`homepage`、`bugs`、`keywords`、`engines.dsh` 元数据。
- `cordis.patch.yml` 的工作台行名与技能目录 `resolve()` 路径同步更新。
- 文档、NOTICE、测试断言同步。

### 升级

- 从 1.3.x 升级：先在插件管理移除旧 bundle，再安装新目录/新包；两个名称不会自动互相替换。

## 1.3.0 — 2026-12-09

### 新增

- **函数 CFG**：`rea_workbench action=cfg` 返回基本块与后继边；工作台函数页新增 CFG 标签，SVG 分层绘制。
- **函数档案导出**：函数页一键导出伪代码、汇编、调用者/被调用者、引用、信息与限制为 Markdown。
- **3 个技能**：`rea-crypto`（加密/编码/哈希）、`rea-protocol`（协议帧/字段/状态机）、`rea-patch-and-sign`（授权范围内的补丁与签名）。
- **文档**：`docs/ARCHITECTURE.md`、`docs/LIMITATIONS.md`、`docs/GAP-ANALYSIS.md`、`llms.txt`。
- **发布工具**：`npm run publish:upload` 只读上传版本，强约束校验后生成发布副本与 tgz。

### 变更

- 技能数 16 → 19。
- 版本 1.2.1 → 1.3.0。

### 说明

- IG5 的 x64dbg/Unicorn/xdec/HTTP 代理/多宿主能力不在本项目范围；对照见 `docs/GAP-ANALYSIS.md`。
