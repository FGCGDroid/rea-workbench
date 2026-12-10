# Changelog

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
