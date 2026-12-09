# 架构

## 组件

```
rea-workbench/
  index.js           Host 插件：工具注册、REA 调用、证据台账、HTTP API
  client.js          Web 客户端：工作台面板、CFG、报告、证据视图
  cordis.patch.yml   Bundle：插件行 + rea-reverse / rea-reverse-worker 预设
  skills/*.md        19 个按需加载的分析技能
  locale/*.json      中英文模式描述
```

## 请求流

1. 客户端通过 `POST /rea-workbench/api` 发 `{op, ...}`。
2. Host 校验（创造模式、confirm、容器目标、证据 ID）。
3. 通过 `ctx.tools` 调 `mcp__rea__<tool>`，把结果归一化成 `{data, evidenceId, limitations, unknowns, coverage}`。
4. 记录证据台账，返回客户端。
5. Agent 工具 `rea_workbench` 走同一 `handle`，按 action 映射。

## 证据模型

- `evidenceId`：REA 返回的证据 ID；台账可追溯。
- `limitations`：提供器限制、超时、未解析的间接调用等。
- `unknowns`：未解问题，可 `record_unknown` / `verify_unknown_resolution`。
- `coverage`：深度扫描的已分析/未分析计数。

## 安全门禁

- 写操作/系统操作需要工作台 **创造模式** + 每次 `confirm: true`；模型不能开启创造模式。
- 容器目标（APK/ZIP/IPA）不走原生函数/字符串视图，走容器清单与平台工具。
- 人设含不可覆盖的硬约束：不交付可投放恶意成品、不攻击未提供的第三方系统、不产出第三方商业软件成品破解、不绕过门禁。

## CFG

`cfg` 动作调 `analyze_function`，取 `basic_blocks`（`start/end/successors`），客户端按后继 BFS 分层，SVG 绘制。只画函数内边；未解析的间接跳转不在图中。
