# 限制

## 引擎

- 本插件**不内置** x64dbg、Unicorn、xdec、HTTP 抓包代理或自包含运行时；它通过 REA MCP 调用已有的 Ghidra/Hopper 等后端。
- 没有商业 IDA 时，静态分析能力取决于 REA 当前提供器；提供器不支持的格式会返回明确错误。

## 平台

- Windows 上 Hopper 不可用；APK/ELF/Mach-O 的可用工具取决于 REA 与平台工具链（JADX、apktool、objdump、tshark 等）。
- 容器目标（APK/ZIP/IPA/DMG/PKG/ASAR）只能做清单/平台解析；原生函数视图会返回 `CONTAINER_TARGET`。

## 性能

- 大型目标首次 Ghidra 分析可能超过单次调用超时（65s）；需要重试，或先分析更小的样本。
- `deep_scan` 每批最多 8 个函数，进度是会话内存态；关闭目标或重载插件后清零。
- `cfg` 依赖 `analyze_function` 的 `basic_blocks`；提供器不返回时显示“没有基本块信息”。

## UI

- 工作台是 DSH Web 客户端插件；改 `client.js` 需要刷新页面，只有 `pnpm run dev:web` 时才有 HMR。
- 写操作、系统操作必须在界面开启创造模式；这是工具门禁，不是分析限制。

## 安全

- 只处理用户提供的本地产物/副本。
- 恶意样本/自有程序可分析、隔离环境运行、写 PoC/检测规则。
- 不交付可投放的后门/投递器/蠕虫/横向移动工具成品；不攻击未提供的真实第三方在线系统；不产出第三方商业软件成品破解/注册机/授权补丁。
