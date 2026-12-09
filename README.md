<div align="center">

<img src="rea-workbench/icon.svg" width="88" alt="rea-workbench" />

# rea-workbench

**Evidence-first reverse engineering for DeepSeek Harness**

一个可选的「逆向分析模式」、一个 10 标签工作台，以及一套把结论钉在证据上的 Agent 技能。

<p><code>DeepSeek Harness</code> · <code>REA MCP</code> · <code>Ghidra / Hopper</code> · <code>Evidence Ledger</code> · <code>CFG</code></p>

<br />

<img src="https://img.shields.io/badge/version-1.3.0-0ea5e9?style=flat-square" alt="version" />
<img src="https://img.shields.io/badge/license-MIT-22c55e?style=flat-square" alt="license" />
<img src="https://img.shields.io/badge/DSH-0.2.x-8b5cf6?style=flat-square" alt="DSH" />
<img src="https://img.shields.io/badge/skills-19-f59e0b?style=flat-square" alt="skills" />
<img src="https://img.shields.io/badge/actions-33-64748b?style=flat-square" alt="actions" />
<a href="https://github.com/FGCGDroid/rea-workbench/actions/workflows/tests.yml"><img src="https://github.com/FGCGDroid/rea-workbench/actions/workflows/tests.yml/badge.svg" alt="tests" /></a>

<br /><br />

<a href="#-快速开始">快速开始</a> ·
<a href="#-工作台">工作台</a> ·
<a href="#-能力">能力</a> ·
<a href="#-19-个随包技能">技能</a> ·
<a href="#-架构">架构</a> ·
<a href="#-安全边界">边界</a> ·
<a href="docs/GAP-ANALYSIS.md">与 IG5 对照</a>

</div>

---

> **把“看一个二进制”变成可复核的流程。**
> 先建目标地图，再深挖关键路径，最后产出带证据、限制和覆盖率的报告——
> 而不是给你一段没有出处的“大概是这样”。

## ✨ 为什么是 rea-workbench

| | |
| --- | --- |
| **证据优先** | 每条结论都带 `evidence ID`、`limitations` 和未解项；报告自动附证据台账。 |
| **覆盖可量化** | `coverage` + `deep_scan` 分批扫完本地函数；没扫完，不会写“完整分析”。 |
| **看得见** | 函数页内置 **CFG 控制流图**、伪代码/汇编双栏、交叉引用点击跳转。 |
| **拿得走** | 函数档案一键导出 Markdown：伪代码、汇编、调用者/被调用者、引用、限制。 |
| **轻** | 插件本体约 100 KB，不捆绑 400 MB 引擎；分析能力走 REA MCP。 |
| **有门** | 写操作/系统操作需要工作台「创造模式」+ 逐次确认。 |

## 🚀 快速开始

```bash
git clone https://github.com/FGCGDroid/rea-workbench.git
```

在 DSH profile 中把插件目录链接为 `@local/rea-workbench`：

```json
{
  "dependencies": {
    "@local/rea-workbench": "link:<绝对路径>/rea-workbench"
  }
}
```

重载 DSH，新建会话时选择 **「逆向分析模式」**。

> 也可以直接下载 [最新 Release](https://github.com/FGCGDroid/rea-workbench/releases/latest) 的 `local-rea-workbench-*.tgz`。
> 详细安装与目录结构见 [rea-workbench/README.md](rea-workbench/README.md)。

## 🧰 工作台

10 个标签，覆盖从“这是什么”到“报告怎么交”：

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
| **报告** | 6 种模板、证据附录、Markdown 导出 |
| **日志** | 本会话操作记录 |

## 🎯 能力

<table>
<tr>
<td width="50%" valign="top">

**分析**

- 概览 / 函数 / 字符串 / 段 / 符号 / 字节
- 伪代码 + 汇编 + 调用者/被调用者 + 引用
- **CFG 基本块图**（SVG）
- 交叉引用点击跳转
- 调用图 + Mermaid 导出

</td>
<td width="50%" valign="top">

**流程**

- 5 个分析配方：分诊 / 网络 / 持久化 / 授权 / 反调试
- 函数对比、批量分析
- **深度覆盖**：`coverage` / `deep_scan` / `deep_rows`
- 批量改名计划（写操作门控）
- 6 种报告模板
- **函数档案导出**

</td>
</tr>
<tr>
<td valign="top">

**证据**

- 每次 REA 调用自动入台账
- `evidence ID`、限制、未解项
- 父证据分页视图
- 就绪诊断：提供器/工具可用性
- 未解问题登记与核对

</td>
<td valign="top">

**平台**

- APK / IPA / ZIP / DMG / PKG / ASAR 容器路由
- 容器内 `.so/.dll/.dex` 列表
- 平台工具：JADX、apktool、objdump、tshark 等
- 写入前创造模式 + 确认

</td>
</tr>
</table>

## 🛠 19 个随包技能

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

</details>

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
- **Skills**：19 个按需加载的分析流程。

更多见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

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
| `tests/client-render.mjs` | 面板、证据、分析、CFG、写工具确认 |
| `tests/preset-yaml.mjs` | YAML、preset、skills frontmatter |

CI：GitHub Actions `tests`，push/PR 自动跑。

## 📄 License

[MIT](LICENSE) © 2026 FGCGDroid

<div align="center">
<sub>Built for DeepSeek Harness · Evidence over guesses.</sub>
</div>
