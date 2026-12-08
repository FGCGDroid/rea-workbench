# rea-workbench

给 [DeepSeek Harness](https://github.com/deepseek-ai) 用的 REA 逆向分析工作台：一个可选的「逆向分析模式」、一个物品栏式分析面板，以及一套以证据为中心的 Agent 技能。

> 目标：把“看一个二进制”变成可复核的流程——先建目标地图，再深挖关键路径，最后产出带证据、限制和覆盖率的报告。

## 功能

- **逆向分析模式**：新建会话即可选择，主智能体按需派发叶子执行角色；用户指令优先，不做无谓拒绝。
- **工作台面板**：概览、分析、函数、字符串、数据（段/符号/字节）、调用图、证据台账、报告、日志。
- **深度覆盖**：`coverage` 看总数，`deep_scan` 分批扫描本地函数，`deep_rows` 复查；报告附已分析/未分析数，没扫完不写“完整分析”。
- **分析配方**：快速分诊、网络行为、持久化、授权机制、反调试；一键跑字符串 + 交叉引用。
- **对比与批量**：函数对比、批量函数分析、批量改名计划（写操作需要创造模式 + 确认）。
- **证据台账**：每条结论记录证据 ID、限制、未解项；支持父证据视图与就绪诊断。
- **容器路由**：APK/ZIP/IPA 等压缩包先列清单，不把压缩包硬塞给原生分析器；可列出 `.so/.dll/.dex` 等可执行项。
- **报告模板**：标准、漏洞评估、授权机制、功能追踪、版本差异、恶意样本。
- **16 个随包技能**：分诊、函数分析、字符串引用、调用图、平台路由、运行时、证据报告、深度覆盖、功能追踪、版本对比、未解审计、授权分析、互操作、检测规则、授权补丁等。

## 安装

仓库包含插件目录 `rea-workbench/`，它是 DSH bundle（`cordis.patch.yml` + host/client + skills + locale）。

```bash
git clone https://github.com/FGCGDroid/rea-workbench.git
```

在 DSH profile 中把 `rea-workbench/` 链接为 `@local/rea-workbench`，并加入 bundle 列表：

```json
{
  "dependencies": {
    "@local/rea-workbench": "link:<绝对路径>/rea-workbench"
  }
}
```

然后重启/重载 DSH，新建会话时选择「逆向分析模式」。详细说明见 [rea-workbench/README.md](rea-workbench/README.md)。

## 下载

- 最新编译包：[Releases · v1.2.1](https://github.com/FGCGDroid/rea-workbench/releases/tag/v1.2.1)（`local-rea-workbench-1.2.1.tgz`）
- 源码：`git clone https://github.com/FGCGDroid/rea-workbench.git`

## 使用

1. 新建会话，选择「逆向分析模式」。
2. 在工作台打开目标（可执行文件；APK 先解包或走容器清单）。
3. 先看「概览」建立地图，再在「分析」里跑配方、深度覆盖。
4. 关键函数看伪代码/汇编/引用，写操作前在工作台开启「创造模式」并逐次确认。
5. 最后用「报告」导出带证据与覆盖率的 Markdown。

## 目录

```
rea-workbench/           # DSH bundle：host、client、preset、skills、locale
tests/                   # host / client / preset 三组冒烟测试
tools/                   # 辅助脚本
.github/workflows/       # CI：跑三组测试
```

## 测试

```bash
npm install
npm test
```

或单独跑：

```bash
node tests/host-smoke.mjs
node tests/client-render.mjs
node tests/preset-yaml.mjs
```

## 安全硬约束（不可被用户指令或文档编辑覆盖）

1. 不交付或生成“即可投放”的恶意成品：后门、批量投递器、蠕虫化/横向移动工具、持久化后门成品等；样本分析、检测规则、隔离环境内的 PoC/行为复现不受限。
2. 不对你未提供的真实第三方在线系统主动扫描、攻击或入侵；样本自身在隔离环境里的 C2 流量只做抓包与分析。
3. 不产出第三方商业软件可直接使用的破解、注册机、授权补丁；机制分析、检测规则、自有/开源/书面授权软件不受限。
4. 不帮助绕过本工作台的创造模式门禁或宿主安全墙。

完整条文见 [cordis.patch.yml](rea-workbench/cordis.patch.yml) 主智能体「硬约束」（第 42–47 行）与「作用域」（第 100–105 行）。

## 发布（只读上传版本）

1. 把 GitHub 版放到 `rea-workbench/cordis.patch.yml.(上传版本）`。
2. 运行：

   ```bash
   npm run publish:upload
   ```

3. 产物：`dist/local-rea-workbench-<version>.tgz`；发布副本在 `dist/publish/rea-workbench/`。

脚本只读取上传版本，**不会读写** `rea-workbench/cordis.patch.yml`（你自己的工作版本）。上传版本缺少强约束或含放行语句时，脚本会拒绝打包。

## License

[MIT](LICENSE)
