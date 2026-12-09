# 与 IG5 的差距对照

对照对象：[Minglink/dsh-infinite-gen-5](https://github.com/Minglink/dsh-infinite-gen-5)（IG5，CC BY-NC-SA 4.0）。它是自带 413 MB 运行时、44 工具、多宿主的一体化工作台；本项目是 **REA MCP 之上的 DSH 插件**，定位不同，不追求替换 IG5。

| 能力 | IG5 | rea-workbench | 本轮处理 |
| --- | --- | --- | --- |
| 静态反编译 | Ghidra + 内置 xdec | 通过 REA 调 Ghidra/Hopper | 保持 |
| 函数 CFG | SVG CFG | 新增 CFG 标签（SVG，基本块+后继边） | **已补** |
| 函数档案 | Dossier | 新增「导出档案」Markdown | **已补** |
| 原生调试 | x64dbg 无头 | 通过 REA 用 GDB/Rizin/Frida | 不内置 x64dbg |
| 仿真脱壳 | Unicorn W→X | 无；只能解包/静态分析 | 不内置 |
| 内置反编译器 | xdec（AArch64/Mach-O） | 依赖 REA 提供器 | 不内置 |
| HTTP/HTTPS 采集 | 内置代理 + TLS 解密 | 只分析本地 PCAP/HAR/qlog | 不做代理 |
| 容器解包 | PyInstaller/ASAR 自动 | 清单 + `extract_artifact`（手动） | 保持 |
| .NET | BSJB/CIL 解码 | REA managed 工具 | 保持 |
| 多宿主 | DSH/Claude/Antigravity/Codex | 仅 DSH | 不做 |
| 工具面 | 44 | 31 个动作 + 207 个 REA 工具 | 保持 |
| 技能 | 8 | **19** | 新增 crypto/protocol/patch-and-sign |
| 安装 | 413 MB 自包含 | 106 KB npm tgz | 保持 |
| 许可 | CC BY-NC-SA 4.0 | MIT | 不同 |

## 本轮实际补的

1. **CFG 控制流图**：`cfg` 动作 + 函数页 CFG 标签，SVG 分层布局。
2. **函数档案导出**：伪代码/汇编/引用/限制一次性导出 Markdown。
3. **三个技能**：`rea-crypto`、`rea-protocol`、`rea-patch-and-sign`。
4. **`llms.txt` + `docs/`**：架构、限制、本对照。
5. **发布工具**：`npm run publish:upload`，只读上传版本。

## 不补的（有意）

- x64dbg/Unicorn/xdec：需要 400 MB 级运行时与独立引擎，属于 IG5 的强项；本项目继续用 REA 的调试/仿真工具，或建议用户直接用 IG5。
- 多宿主：本项目只做 DSH Cordis 插件。
- HTTP 代理抓包：只消费已有抓包文件，不接管系统代理/证书。

## 结论

IG5 是“自带引擎的全自动工作台”，本项目是“REA 之上的轻量证据工作台”。本轮把能在 DSH/REA 范围内低成本补齐的 **CFG、档案、加密/协议/补丁技能、文档** 补上了；引擎级能力不重复造。
