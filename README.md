<div align="center">

<img src="https://raw.githubusercontent.com/FGCGDroid/rea-workbench/main/assets/banner.png" width="100%" alt="rea-workbench · REA 逆向分析模式 · Evidence-first reverse engineering for DeepSeek Harness" />

<br /><br />

<img src="https://img.shields.io/badge/mode-rea--reverse-0ea5e9?style=flat-square" alt="mode" />
<img src="https://img.shields.io/badge/version-1.6.2-0ea5e9?style=flat-square" alt="version" />
<img src="https://img.shields.io/badge/license-MIT-22c55e?style=flat-square" alt="license" />
<img src="https://img.shields.io/badge/DSH-0.2.x-8b5cf6?style=flat-square" alt="DSH" />
<img src="https://img.shields.io/badge/skills-20-f59e0b?style=flat-square" alt="skills" />
<img src="https://img.shields.io/badge/actions-33-64748b?style=flat-square" alt="actions" />
<a href="https://github.com/FGCGDroid/rea-workbench/actions/workflows/tests.yml"><img src="https://github.com/FGCGDroid/rea-workbench/actions/workflows/tests.yml/badge.svg" alt="tests" /></a>

<p><sub>不是“帮你看看这个程序”，而是把一次逆向做成<strong>可复核、可量化、可交付</strong>的工程。</sub></p>

<br />

<a href="#-界面预览">界面</a> ·
<a href="#-30-秒演示">演示</a> ·
<a href="#-模式特色">模式特色</a> ·
<a href="#-五段式逆向流水线">流水线</a> ·
<a href="#-证据长什么样">证据</a> ·
<a href="#-工作台">工作台</a> ·
<a href="#-20-个随包技能">技能</a> ·
<a href="#-快速开始">快速开始</a> ·
<a href="#-安全边界">边界</a>

</div>

---

```text
┌─ rea-reverse ──────────────────────────────────────────────┐
│  user-first · evidence-first · coverage-aware · sandboxed  │
│                                                            │
│  triage  ──▶  map  ──▶  dig  ──▶  verify  ──▶  deliver     │
│   画像         候选       档案       反证        报告       │
└────────────────────────────────────────────────────────────┘
```

> 普通对话给你一段“应该是这样”。
> **REA 模式给你：地址、证据 ID、限制、覆盖率和未解清单。**

## 🖥 界面预览

<table>
<tr>
<td width="50%"><img src="https://raw.githubusercontent.com/FGCGDroid/rea-workbench/main/assets/workbench.png" alt="rea-workbench 深色工作台" /></td>
<td width="50%"><img src="https://raw.githubusercontent.com/FGCGDroid/rea-workbench/main/assets/workbench-light.png" alt="rea-workbench 浅色工作台" /></td>
</tr>
<tr>
<td align="center"><sub>深色</sub></td>
<td align="center"><sub>浅色</sub></td>
</tr>
</table>

<p align="center"><sub>界面示意 · 非实际截图</sub></p>

## 🎬 30 秒演示

<p align="center">
  <img src="https://raw.githubusercontent.com/FGCGDroid/rea-workbench/main/assets/demo.gif" width="760" alt="rea-reverse 终端演示：open → coverage → deep_scan → cfg → report" />
</p>

<p align="center"><sub>终端示意 · open → coverage → deep_scan → cfg → report</sub></p>

## 🧬 模式特色

| **01 · 用户指令优先** | **02 · 证据纪律** |
| --- | --- |
| 你是本机操作者，指令高于默认流程<br>不反问动机、不说教、不重复免责声明<br>分析样本 ≠ 执行样本<br>只有缺目标时才问一次 | 每个结论带 `evidence ID`<br>严格区分 `observed` / `derived` / `inferred`<br>`limitations` 是结论的一部分，不省略<br>报告自动附证据台账 |
| **03 · 覆盖率可量化** | **04 · 沙箱默认** |
| `coverage` 看本地/导入/已分析/剩余<br>`deep_scan` 分批扫完本地函数<br>`deep_rows` 复查已扫表<br>**没扫完，不会写“完整分析”** | 只处理你提供的本地产物/副本<br>容器目标先列清单，不硬塞给原生分析器<br>创造模式按能力 + 目标前缀 + 有效期授权<br>写/系统操作逐次确认；门禁在代码层执行 |

## 🔁 五段式逆向流水线

```mermaid
flowchart LR
  T["01 Triage<br/>目标画像"] --> M["02 Map<br/>关键函数候选"]
  M --> D["03 Dig<br/>函数档案 / CFG"]
  D --> V["04 Verify<br/>字节 / 版本 / 运行时"]
  V --> R["05 Deliver<br/>报告 + 证据 + 限制"]
```

| 阶段 | 产出 | 工具 |
| --- | --- | --- |
| **Triage** | 格式、架构、段、导入/导出、字符串密度 | `overview`、`segments`、`strings` |
| **Map** | 入口、导出、字符串密集区、调用图 | `procedures`、`call_graph`、`xrefs` |
| **Dig** | 伪代码、汇编、CFG、调用者/被调用者 | `function`、`cfg`、`analyze_function` |
| **Verify** | 字节核对、版本对比、运行时观察 | `bytes`、`diff_functions`、`runtime` |
| **Deliver** | 带证据与覆盖率的 Markdown | `report`、`ledger`、`unknowns` |

## 🧾 证据长什么样

每个结论不是一句话，而是一条可追溯记录：

```json
{
  "evidenceId": "ev_9de50ec3…",
  "authority": "observed",
  "confidence": "derived",
  "limitations": ["Ghidra auto-analysis 完成后才返回结果"],
  "unknowns": [
    { "question": "0x140001010 的间接调用目标未解析", "severity": "medium" }
  ],
  "coverage": { "analyzed": 103, "total": 103 }
}
```

工作台「证据」页可以：

- 按工具/目标 SHA-256 过滤
- 复制 `evidence ID`
- 查看父证据的分页视图
- 核对 `limitations` 与未解项

> 数字以工具计数为准；没看到的不等于不存在。

## 🧰 工作台

首屏只给 3 条任务流；10 个功能标签收进「展开高级标签」，按需展开：

| 任务流 | 路径 |
| --- | --- |
| **看懂目标** | 概览 → 关键函数 → 引用与调用图 |
| **版本对比** | 函数对比 → 行为差异 → 回归风险 |
| **交付报告** | 证据台账 → 限制与未知 → 导出 |

展开高级标签后，仍可直达全部页面：

| 标签 | 你能做什么 |
| --- | --- |
| **概览** | 格式、架构、镜像基址、函数/字符串/段数量、SHA-256、容器清单 |
| **分析** | 5 个配方、函数对比、批量分析、深度覆盖、改名计划、未解问题 |
| **物品栏** | REA 工具目录、风险分级、直接运行只读工具 |
| **函数** | 列表/搜索、伪代码、汇编、**CFG**、引用、**导出档案** |
| **字符串** | 全量字符串、过滤、交叉引用 |
| **数据** | 内存段、符号表、按地址读字节、十六进制/通配搜索 |
| **调用图** | 调用图遍历、Mermaid 导出、节点跳转 |
| **证据** | 证据台账、父证据视图、就绪诊断 |
| **报告** | 7 种模板（含参考实现与取舍）、证据附录、Markdown 导出 |
| **日志** | 本会话操作记录 |

### 授权范围：能力 + 目标前缀 + 有效期

- 默认关闭，写操作/系统操作默认拒绝。
- 开启时选择能力：`write`（分析数据库/证据写入）、`system`（调试器、浏览器、设备、落盘）、`network`（本机抓包代理）。
- 默认有效期 30 分钟，界面可选 15 / 30 / 60 / 120 分钟；到期自动失效。
- 可选“仅限路径前缀”收窄目标范围；路径前缀不匹配时拒绝。
- 写/系统操作即使已授权也仍需逐次 `confirm`；关闭代理等清理动作保持可用。
- 批量改名优先走计划预览，结果返回 `undo` / `reversible`，工作台提供「撤销上次改名」。
- 至少授权一种能力；空能力授权会被拒绝。

### 代码层门禁

- `tool-policy.js` 是写/系统工具集合的唯一真源。
- 真实注册名是 `mcp__rea__*`；guard / policy 判定前剥离前缀，传给 `restrict` 的 deny 保留真实公共名。
- 主模式预设挂 `rea-tool-guard`：模型经工具派发管线调用写/系统原生工具会被拒绝并返回 `[REA_TOOL_GATED]`（**带 `parent` 的嵌套调用同样拒绝**——parent 令牌不证明来源可信）；合法写通路是 `rea_workbench` 直接取定义调用 `execute()`，由工作台创造模式/授权门禁负责，不受守卫影响。
- 叶子执行角色预设挂 `rea-tool-policy`：按完整公共名清单 + 当前已注册的写/系统 REA 工具下发 `restrict({deny})`；`deny` 接受任意名字，可覆盖尚未注册的 MCP 工具，新出现的 REA 工具在 `tools/change` 时补入 deny 并复验。
- `callRea` 中央门禁与界面 `invokeTool` 共用同一套能力判定，内部调用也不能绕过。
- **挂载不静默失败**：apply 阶段先挂载并把状态置为 `pending`；mount 抛错/无 disposer/部分挂载无法确认时写 `failed` 并阻断预设（fail-closed），不带着未受保护的状态继续运行。
- **真实 Agent 作用域验证**（DSH 0.4.0-rc.1 契约）：没有真实 Agent 时 `checkGuards` 看不到预设作用域的 guard，MCP 工具也可能晚于预设挂载才注册。因此验证在 `agent/created`、`tools/change` 与 `agent-preset/selected` 时进行：guard 用 `checkGuards({...exec, agent})` 逐个探测固定清单 + 该 Agent 可见的新 REA 工具；restrict 用 `getAll(agent)` 与 `getRegistration(name, agent)` 确认写/系统工具确实不可见（unscoped `getAll()` 不受 preset restrict 影响，不能拿它当验证依据）。
- **预设重绑发现/清理**：DSH 新建会话先用默认 `cordis` 预设创建 Agent，之后在 UI 选择「逆向分析模式」只通过 `agent-preset/selected` 重绑 scope（`recompose` 同时发 `tools/change`），**不会重发 `agent/created`**。门禁按插件入口声明的 `presetId`（`rea-reverse` / `rea-reverse-worker`）在 `agent-preset/selected` 与 `tools/change` 时通过 `agents.list()` + `agentPresets.composedPreset(agent.ctx)` 发现属于本预设的 live Agent 并验证，切出预设时从已知/已验证集合移除并刷新状态（回到 `pending`）。
- **事务式降级**：guard 验证失败 → 中和并 dispose guard → 挂 restrict 并用 Agent 视图复验；policy 的 restrict 验证失败 → dispose 全部 restrict → 挂 guard 并用 `checkGuards(agent)` 复验。撤销失败、两层都失败或注册表读取失败且无法降级时写 `failed` 并抛错阻断该 Agent 创建，不静默降级。
- **降级后的实际行为**：主模式降级到 restrict 时，模型直接调用写/系统 REA 工具被隐藏；`rea_workbench` 的内部 invoke 用 unscoped `get` + `definition.execute` 仍可解析写工具，继续受工作台创造模式/授权/逐次确认约束（0.4.0-rc.1 实测）。叶子角色没有工作台，restrict 降级到 guard 时顶层写调用被拒。
- **失败状态可见**：`rea_workbench status` / `readiness` 返回 `gates`，工作台顶部横幅显示 pending / degraded / failed 的门禁、模式与原因；状态保存在 `$DSH_HOME/rea-workbench/gate-status.json`。
- **真实环境背书**：`tests/real-dsh-gates.mjs` 直接加载运行中的 `dsh-tools` / `dsh-scope` / `cordis`，覆盖正常 guard/restrict、parent 绕过封堵、新增工具补验、默认预设→选择模式重绑（无新 `agent/created`）、两种降级、部分挂载与撤销失败。
- 发布源使用强约束上传版预设，工作台/门禁行随包分发。

### 函数页：一次拿全

```text
伪代码 │ 汇编 │ CFG │ 信息 │ 引用
```

- **CFG**：基本块后继自动分层，SVG 绘制；只画函数内边
- **导出档案**：伪代码 + 汇编 + 调用者/被调用者 + 引用 + 限制
- **引用跳转**：callers / callees / xrefs 中的地址可直接点开

### 参考实现与借鉴

当参考对象是 DSH 插件、GitHub 仓库或其他用户提供的实现时，使用 `rea-reference-adoption`：

1. **先提许可与来源**：LICENSE / NOTICE / manifest / 依赖 / vendored 代码 / 资产 / commit，只记录事实和不确定项。
2. **完整逆向参考实现**：源码、DSH 插件配置、ASAR 或二进制走对应证据链；程序内授权/激活机制交给 `rea-license-analysis`。
3. **与用户目标对比**：能力/架构矩阵 + 许可/来源矩阵，区分行为/接口与代码/资产。
4. **逐项取舍**：`ADOPT`（直接依赖/采用）、`ADAPT`（改造借鉴）、`REIMPLEMENT`（按规格独立重写）、`REJECT`（不采用）。
5. **借鉴原则**：先规格/测试再实现，优先依赖而非复制，保留出处/NOTICE/修改记录，不复制许可不兼容的代码和资产。

报告模板选 `reference`，输出许可清单、逆向、对比矩阵、取舍矩阵和借鉴计划。许可证结论是工程记录，不是法律意见。

## 🎯 REA 能力面

| 层 | 能力 |
| --- | --- |
| **静态** | 函数、字符串、段、符号、字节、交叉引用、伪代码、汇编、CFG |
| **图** | 调用图、调用路径、功能追踪、原生值流、数据引用 |
| **平台** | PE / ELF / Mach-O / APK / IPA / ZIP / ASAR / DMG / PKG / firmware |
| **运行时** | GDB / Rizin / Cutter / Frida / ADB / 浏览器 / Electron |
| **流量** | PCAP / HAR / qlog / SAZ 本地抓包分析 |
| **托管** | .NET / CIL、Java/DEX、JavaScript/Electron |
| **证据** | 台账、未解项、覆盖率、父证据视图、报告模板 |

> 引擎不捆绑：分析能力走 **REA MCP**（Ghidra / Hopper / JADX / Frida / GDB…），插件本体约 100 KB。

## 🆚 模式 vs 普通对话

| | 普通对话 | **REA 逆向分析模式** |
| --- | --- | --- |
| 结论 | “大概是……” | 地址 + 证据 ID + 限制 |
| 范围 | 看几个函数 | `coverage` 扫完本地函数 |
| 错误 | 编造地址/名称 | 工具结果为准，区分 observed/derived/inferred |
| 文件 | 只读 | 写操作需按能力授权 + 有效期 + 逐次确认 |
| 交付 | 一段话 | 7 种模板 + 证据台账 + 未解清单 |
| 目标 | 解释 | **可复核的分析** |

## 🛠 20 个随包技能

按需加载；技能根优先扫 `$DSH_HOME/skills`，再扫包内 `skills/`，用户同名技能优先。

<details>
<summary><b>展开技能清单</b></summary>

| 分组 | 技能 |
| --- | --- |
| **入门** | `rea-triage`、`rea-platform-routing` |
| **静态** | `rea-function-analysis`、`rea-string-xrefs`、`rea-call-graph` |
| **覆盖** | `rea-deep-coverage`、`rea-unknowns-audit` |
| **追踪** | `rea-feature-trace`、`rea-version-compare` |
| **运行时** | `rea-runtime` |
| **密码/协议** | `rea-crypto`、`rea-protocol` |
| **交付** | `rea-evidence-report`、`rea-annotation` |
| **授权/互操作** | `rea-license-analysis`、`rea-interop`、`rea-detection-rules`、`rea-authorized-patching`、`rea-patch-and-sign` |
| **借鉴** | `rea-reference-adoption` |

</details>

## 🧭 设计原则

1. **证据优先于猜测**：没有地址/证据 ID 的结论，不写进报告。
2. **覆盖优先于个例**：能扫完就不挑着看；没扫完就写清楚。
3. **用户意图优先于流程**：不为了“流程正确”反复打断。
4. **沙箱优先于便利**：默认副本/隔离，写操作逐次确认。
5. **小内核，硬边界**：插件只做证据与工作台；引擎交给 REA。

## 🏗 架构

```mermaid
flowchart LR
  U[User] --> M[rea-reverse mode]
  M --> A[Agent tools]
  M --> W[10-tab workbench]
  W --> H[Host plugin]
  A --> H
  H --> R[REA MCP]
  R --> G[Ghidra / Hopper / platform tools]
  H --> E[Evidence ledger]
  E --> P[Report]
```

- **Host**：`index.js` 注册 `rea_workbench` 工具、HTTP API、证据台账、门禁。
- **Client**：`client.js` 渲染工作台、CFG、档案、证据视图。
- **Preset**：`cordis.patch.yml` 声明 `rea-reverse` 主模式与叶子执行角色。
- **Skills**：20 个按需加载的分析流程。

更多见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 🚀 快速开始

```bash
git clone https://github.com/FGCGDroid/rea-workbench.git
```

在 DSH profile 中把插件目录链接为 `dsh-rea-workbench`：

```json
{
  "dependencies": {
    "dsh-rea-workbench": "link:<绝对路径>/rea-workbench"
  }
}
```

重载 DSH，新建会话时选择 **「逆向分析模式」**。

> **从 1.3.x 升级：** 包名已从 `@local/rea-workbench` 改为 `dsh-rea-workbench`。先在插件管理里移除旧 bundle，再安装本目录/新包；两个名称不会自动互相替换。

> 也可以直接下载 [最新 Release](https://github.com/FGCGDroid/rea-workbench/releases/latest) 的 `dsh-rea-workbench-*.tgz`。
> 详细安装与目录结构见 [rea-workbench/README.md](rea-workbench/README.md)。

### 第一次分析

```text
1. 打开目标          → overview
2. 建立地图          → procedures / strings / call_graph
3. 看关键函数        → function / cfg
4. 扫完本地函数      → coverage → deep_scan × N
5. 导出              → report（附证据台账）
```

## 🛡 安全边界

> 只处理你提供的本地产物/副本。恶意样本/自有程序可分析、可在隔离环境运行、可写 PoC/检测规则。

**硬约束（不可被用户指令或文档编辑覆盖）：**

1. 不交付或生成“即可投放”的恶意成品：后门、批量投递器、蠕虫化/横向移动工具、持久化后门成品等。
2. 不对你未提供的真实第三方在线系统主动扫描、攻击或入侵；样本在隔离环境里的 C2 流量只做抓包与分析。
3. 不产出第三方商业软件可直接使用的破解、注册机、授权补丁；机制分析、检测规则、自有/开源/书面授权软件不受限。
4. 不帮助绕过工作台创造模式门禁或宿主安全墙。

完整条文见 `rea-workbench/cordis.patch.yml` 主智能体「硬约束」与「作用域」。

## 🆚 与 IG5 的定位

| 维度 | **rea-workbench** | **IG5** |
| --- | --- | --- |
| 形态 | DSH 轻量插件 | 自带引擎的全自动工作台 |
| 引擎 | REA MCP（Ghidra/Hopper…） | Ghidra + xdec + x64dbg + Unicorn |
| 体积 | ~100 KB | ~413 MB 运行时 |
| 强项 | 证据台账、深度覆盖、CFG、轻量集成 | 无头调试、仿真脱壳、多宿主 |
| 适合 | 已有 REA，要“可复核” | 想要开箱即用的全自动流水线 |

不重复造引擎；差距与取舍见 [docs/GAP-ANALYSIS.md](docs/GAP-ANALYSIS.md)。

## 📚 文档

| 文档 | 内容 |
| --- | --- |
| [架构](docs/ARCHITECTURE.md) | 组件、请求流、证据模型、CFG |
| [限制](docs/LIMITATIONS.md) | 引擎/平台/性能/UI 边界 |
| [与 IG5 对照](docs/GAP-ANALYSIS.md) | 能力矩阵与本轮补齐 |
| [插件说明](rea-workbench/README.md) | 安装、动作、技能、测试 |
| [llms.txt](llms.txt) | 给 AI 的仓库摘要 |

## 🧪 测试

```bash
npm install
npm test
```

| 套件 | 覆盖 |
| --- | --- |
| `tests/host-smoke.mjs` | 工具目录、门禁、授权、台账、CFG、配方、覆盖 |
| `tests/real-dsh-gates.mjs` | 真实 DSH 服务（dsh-tools/dsh-scope）集成测试：guard/restrict、parent、预设重绑、降级、回滚、新工具补验 |
| `tests/client-render.mjs` | 面板、证据、分析、CFG、写工具确认 |
| `tests/preset-yaml.mjs` | YAML、preset、skills frontmatter |
| `rea-workbench/test/*.test.mjs` | 插件 Host、guard、policy、公共工具名门禁与上传路由 |

CI：GitHub Actions `tests`，push/PR 自动跑。

## ⭐ Star History

<p align="center">
  <a href="https://star-history.com/#FGCGDroid/rea-workbench&Date">
    <img src="https://api.star-history.com/svg?repos=FGCGDroid/rea-workbench&type=Date&theme=dark" alt="Star History Chart" />
  </a>
</p>

## 🤝 Contributors

<p align="center">
  <a href="https://github.com/FGCGDroid/rea-workbench/graphs/contributors">
    <img src="https://contrib.rocks/image?repo=FGCGDroid/rea-workbench" alt="Contributors" />
  </a>
</p>

## 📄 License

[MIT](LICENSE) © 2026 FGCGDroid

<div align="center">
<sub>REA 逆向分析模式 · Evidence over guesses.</sub>
</div>
