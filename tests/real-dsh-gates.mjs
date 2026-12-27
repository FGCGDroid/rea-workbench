/**
 * 真实 DSH 服务集成测试（不是 mock）：
 * 直接加载当前安装的 DSH 运行包：
 *   - @deepseek-ai/cordis（真实事件/作用域框架）
 *   - @deepseek-ai/dsh-scope（真实 scope 链）
 *   - @deepseek-ai/dsh-tools（真实 ToolsService / NativeToolRegistry / guard / restrict / checkGuards / getAll）
 *
 * 运行方式（Windows Desktop，Electron-as-node）：
 *   $env:ELECTRON_RUN_AS_NODE='1'
 *   & "$env:DSH_NODE_EXECUTABLE" tests/real-dsh-gates.mjs
 * 需要运行环境已设置 DSH_INSTALL_DIR（DSH 进程内默认有）。
 *
 * 注意：本测试依赖 DSH 0.4.0-rc.1 的真实包布局与 API，不进入没有 DSH 安装的普通 CI。
 */

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const gateHome = mkdtempSync(path.join(tmpdir(), 'rea-real-gates-'))
process.env.DSH_HOME = gateHome
process.on('exit', () => {
  try { rmSync(gateHome, { recursive: true, force: true }) } catch { /* ignore */ }
})

const installDir = process.env.DSH_INSTALL_DIR
if (!installDir) {
  console.error('SKIP: 未设置 DSH_INSTALL_DIR（需要在 DSH 运行时环境中运行）')
  process.exit(0)
}

const base = path.dirname(installDir)
const load = (relative) => import(pathToFileURL(path.join(base, relative)).href)

const { Context, Service } = await load('cordis/lib/index.js')
const { ToolsService } = await load('dsh-tools/lib/index.js')
const { NativeToolRegistry } = await load('dsh-tools/lib/pipeline.js')
const { createScope, bindScopeParent, scopeTarget } = await load('dsh-scope/lib/index.js')

const guardModule = await import('../rea-workbench/guard.js')
const policyModule = await import('../rea-workbench/policy.js')
const { getGateStatuses } = await import('../rea-workbench/gate-status.js')
const { GATED_TOOL_NAMES } = await import('../rea-workbench/tool-policy.js')
const { DENIAL_CODE } = guardModule

class SystemPrompt extends Service {
  constructor(ctx) { super(ctx, 'systemPrompt') }
  tools(callback) { this.callback = callback }
  section() { return () => {} }
}

const ALL_TOOLS = [
  'mcp__rea__set_comment', // 固定 WRITE 清单
  'mcp__rea__annotate_native_function', // 固定 WRITE 清单
  'mcp__rea__capture_web_screenshot', // 不在固定清单、靠 mcp__rea__ 前缀规则覆盖的新增工具
  'mcp__rea__read_bytes', // 只读
  'mcp__rea__close_binary', // 清理
  'load_workspace_dependencies', // DSH 内置只读工具，名字命中 REA 的 ^load_，但不应被误伤
]

function toolDefinition(name) {
  return {
    name,
    description: `harness ${name}`,
    parameters: { type: 'object', properties: {}, additionalProperties: true },
    output: { schema: { type: 'string' }, render: () => [{ type: 'text', text: 'ok' }] },
    async execute() { return `executed:${name}` },
  }
}

async function makeHost({ tools = ALL_TOOLS, gate = null, withRegistry = false } = {}) {
  const root = new Context()
  await root.plugin(SystemPrompt)
  await root.plugin(ToolsService)
  root.tools.setRoot(new NativeToolRegistry())

  let registeredCount = 0
  const registerTool = (name) => {
    root.tools.register(toolDefinition(name))
    registeredCount++
  }
  for (const name of tools) registerTool(name)

  const presetKey = {}
  const presetScope = createScope(root, presetKey)
  let presetTools
  await presetScope.ctx.plugin({
    name: 'harness-preset-tools',
    inject: ['tools'],
    apply(ctx) { presetTools = ctx.tools },
  })

  // 可选：模拟 DSH 的真实 agents / agentPresets 服务（仅用于预设重绑场景）。
  const otherKey = {}
  const registryAgents = new Map()
  const composedByCtx = new WeakMap()
  const bindings = new WeakMap()
  if (withRegistry) {
    root.provide('agents', {
      get: (id) => registryAgents.get(id) ?? null,
      list: () => [...registryAgents.values()],
    })
    root.provide('agentPresets', {
      composedPreset: (agentCtx) => composedByCtx.get(agentCtx),
    })
  }

  const agents = []
  const createAgent = (id, options = {}) => {
    const agent = { id, session: { header: { origin: 'user' }, append() {} } }
    const parentKey = options.parentKey ?? presetKey
    const binding = bindScopeParent(agent, parentKey)
    const scope = createScope(root, agent)
    agent.ctx = scope.ctx
    bindings.set(agent, binding)
    if (withRegistry) {
      registryAgents.set(id, agent)
      composedByCtx.set(agent.ctx, options.composed ?? 'rea-reverse')
    }
    agents.push(agent)
    return agent
  }
  // 预设重绑：真实 DSH 的 recompose 会 rebind scope parent、更新 composed preset，
  // 然后发 tools/change；用户会话日志的 agent-preset/selected 事件随后再触发
  // global 的 agent-preset/selected(sessionId, agentPreset)。这两个事件都不重发 agent/created。
  const rebind = (agent, { parentKey, composed, event = 'tools/change' }) => {
    const binding = bindings.get(agent)
    if (!binding || typeof binding.rebind !== 'function') throw new Error('test: agent binding missing')
    binding.rebind(parentKey)
    if (withRegistry) composedByCtx.set(agent.ctx, composed)
    if (event === 'tools/change') root.emit('tools/change')
    else if (event === 'agent-preset/selected') root.emit('agent-preset/selected', agent.id, composed)
    else throw new Error(`test: unknown rebind event ${event}`)
  }
  const announce = async (agent) => {
    await root.serial(scopeTarget(agent, agent), 'agent/created', { agent })
  }
  let gateFiber = null
  const mountGate = async (plugin) => {
    gateFiber = await presetScope.ctx.plugin(plugin)
    return gateFiber
  }
  const dispatch = async (agent, name, args = {}) => root.tools.execute({
    calls: [{ id: `call-${name}`, name, arguments: JSON.stringify(args) }],
    signal: new AbortController().signal,
    agent,
  })
  const gateStatus = (gate) => getGateStatuses().find((entry) => entry.gate === gate)
  const patchPrototype = (method, wrap) => {
    const proto = Object.getPrototypeOf(root.tools)
    const original = proto[method]
    proto[method] = wrap(original)
    return () => { proto[method] = original }
  }
  const dispose = async () => {
    try { await gateFiber?.dispose() } catch { /* ignore */ }
    try { await root.fiber.dispose() } catch { /* ignore */ }
  }

  return {
    root, presetScope, presetKey, presetTools, createAgent, announce, mountGate, dispatch,
    gateStatus, patchPrototype, registerTool, dispose, withRegistry, otherKey, rebind,
    get registeredCount() { return registeredCount },
  }
}

const results = []
async function check(name, fn) {
  try {
    await fn()
    results.push({ name, ok: true })
    console.log(`PASS  ${name}`)
  } catch (error) {
    results.push({ name, ok: false, error })
    console.log(`FAIL  ${name}`)
    console.log(String(error && error.stack || error).split('\n').slice(0, 8).join('\n'))
  }
}

const probe = (name, agent, extra = {}) => ({
  name,
  callId: 'probe',
  rootCallId: 'probe',
  arguments: {},
  signal: new AbortController().signal,
  agent,
  ...extra,
})

const deniedText = (result) => JSON.stringify(result)

// ── 1. 主预设 guard：真实 agent 验证 + 真实派发 + 内部直接调用 ─────────
await check('guard：真实 agent/created 后验证通过，顶层写被拒、只读放行、工作台内部 execute 仍可写', async () => {
  const host = await makeHost({ gate: 'guard' })
  try {
    await host.mountGate(guardModule.default)
    assert.equal(host.gateStatus('rea-tool-guard').status, 'pending', 'apply 阶段应 pending，等待真实 Agent')

    const agent = host.createAgent('agent-main')
    await host.announce(agent)
    const status = host.gateStatus('rea-tool-guard')
    assert.equal(status.status, 'ok', JSON.stringify(status))
    assert.equal(status.mode, 'guard')
    assert.ok(status.checked >= GATED_TOOL_NAMES.length + 1, `checked=${status.checked}`)

    assert.equal(host.presetTools.checkGuards(probe('mcp__rea__set_comment', agent))?.info?.code, DENIAL_CODE)
    for (const name of ['mcp__rea__set_comment', 'mcp__rea__annotate_native_function', 'mcp__rea__capture_web_screenshot']) {
      assert.equal(host.presetTools.checkGuards(probe(name, agent))?.info?.code, DENIAL_CODE, name)
      const result = await host.dispatch(agent, name, {})
      const first = result.results[0].result
      assert.equal(first.isError, true, `${name} 顶层直呼应被拒`)
      assert.match(deniedText(first), new RegExp(DENIAL_CODE), `${name} 拒绝信息应带错误码`)
    }
    for (const name of ['mcp__rea__read_bytes', 'mcp__rea__close_binary', 'load_workspace_dependencies']) {
      assert.equal(host.presetTools.checkGuards(probe(name, agent)), undefined, `${name} 不该被拦`)
      const result = await host.dispatch(agent, name, {})
      assert.equal(result.results[0].result.isError, false, `${name} 应可执行`)
    }

    // rea_workbench 的真实内部路径：ctx.tools.get(publicName)（不带 scope）+ definition.execute
    const found = host.presetTools.get('mcp__rea__set_comment')
    assert.ok(found, '工作台内部应能取到写工具定义')
    const internalExec = {
      callId: 'workbench-1', rootCallId: 'workbench-1', name: 'mcp__rea__set_comment',
      arguments: {}, agent: undefined, signal: new AbortController().signal,
      deferContext() {}, concludeTurn() {},
    }
    const internal = await found.execute({}, internalExec)
    assert.equal(internal, 'executed:mcp__rea__set_comment')
  } finally {
    await host.dispose()
  }
})

// ── 2. parent 不再放行 ───────────────────────────────────────────────
await check('guard：带 parent 的嵌套调用同样被拒（parent 令牌不再作为可信来源）', async () => {
  const host = await makeHost({ gate: 'guard' })
  try {
    await host.mountGate(guardModule.default)
    const agent = host.createAgent('agent-parent')
    await host.announce(agent)
    const denial = host.presetTools.checkGuards(probe('mcp__rea__set_comment', agent, {
      parent: { token: Symbol('dsh.tool.execution'), host: undefined },
    }))
    assert.equal(denial?.info?.code, DENIAL_CODE, 'parent 存在也必须拒绝')
    assert.equal(denial?.info?.name, 'mcp__rea__set_comment')
  } finally {
    await host.dispose()
  }
})

// ── 3. policy restrict：真实 agent 视图确实收紧 ────────────────────────
await check('policy：restrict 后真实 agent 视图隐藏全部写/系统 REA 工具，只读/清理/内置工具保留', async () => {
  const host = await makeHost({ gate: 'policy' })
  try {
    await host.mountGate(policyModule.default)
    assert.equal(host.gateStatus('rea-tool-policy').status, 'pending')

    const agent = host.createAgent('agent-worker')
    await host.announce(agent)
    const status = host.gateStatus('rea-tool-policy')
    assert.equal(status.status, 'ok', JSON.stringify(status))
    assert.equal(status.mode, 'restrict')
    assert.ok(status.checked >= 3, `checked=${status.checked}`)

    const visible = host.presetTools.getAll(agent).map((tool) => tool.name)
    for (const name of ['mcp__rea__set_comment', 'mcp__rea__annotate_native_function', 'mcp__rea__capture_web_screenshot']) {
      assert.equal(visible.includes(name), false, `${name} 应隐藏`)
      assert.equal(host.presetTools.getRegistration(name, agent), undefined, `${name} getRegistration 应为空`)
      const result = await host.dispatch(agent, name, {})
      assert.equal(result.results[0].result.isError, true, `${name} 应不可调用`)
    }
    for (const name of ['mcp__rea__read_bytes', 'mcp__rea__close_binary', 'load_workspace_dependencies']) {
      assert.ok(visible.includes(name), `${name} 应保留`)
      const result = await host.dispatch(agent, name, {})
      assert.equal(result.results[0].result.isError, false, `${name} 应可执行`)
    }
    // 工作台内部取定义的降级语义：主预设 restrict 降级时仍可通过 unscoped get + execute 走确认通道
    assert.ok(host.presetTools.get('mcp__rea__set_comment'), 'unscoped get 仍可解析（工作台内部通道）')
  } finally {
    await host.dispose()
  }
})

// ── 4. 启动顺序：先有 Agent，后注册 MCP 工具 ───────────────────────────
await check('policy：先创建 Agent、后注册 REA 工具（启动真实顺序）→ tools/change 后验证转 ok 且隐藏新工具', async () => {
  const host = await makeHost({ tools: [], gate: 'policy' })
  try {
    await host.mountGate(policyModule.default)
    const agent = host.createAgent('agent-late-tools')
    await host.announce(agent)
    assert.equal(host.gateStatus('rea-tool-policy').status, 'pending', '无已注册门禁工具时应 pending，不误判失败')

    for (const name of ALL_TOOLS) host.registerTool(name)
    const status = host.gateStatus('rea-tool-policy')
    assert.equal(status.status, 'ok', JSON.stringify(status))
    assert.equal(status.mode, 'restrict')
    const visible = host.presetTools.getAll(agent).map((tool) => tool.name)
    for (const name of ['mcp__rea__set_comment', 'mcp__rea__annotate_native_function', 'mcp__rea__capture_web_screenshot']) {
      assert.equal(visible.includes(name), false, `${name} 应在 tools/change 后隐藏`)
    }
    assert.ok(visible.includes('mcp__rea__read_bytes'))
    assert.ok(visible.includes('load_workspace_dependencies'))
  } finally {
    await host.dispose()
  }
})

await check('guard：先创建 Agent、后注册 REA 新工具 → tools/change 后 checked 增加且新工具也被覆盖', async () => {
  const host = await makeHost({ tools: [], gate: 'guard' })
  try {
    await host.mountGate(guardModule.default)
    const agent = host.createAgent('agent-guard-late')
    await host.announce(agent)
    const first = host.gateStatus('rea-tool-guard')
    assert.equal(first.status, 'ok', 'guard 固定清单不依赖 MCP 注册，应先验证通过')
    const baseChecked = first.checked
    for (const name of ALL_TOOLS) host.registerTool(name)
    const after = host.gateStatus('rea-tool-guard')
    assert.equal(after.status, 'ok', JSON.stringify(after))
    assert.ok(after.checked > baseChecked, `新工具注册后 checked 应增加：${baseChecked} -> ${after.checked}`)
    assert.equal(host.presetTools.checkGuards(probe('mcp__rea__capture_web_screenshot', agent))?.info?.code, DENIAL_CODE)
    const result = await host.dispatch(agent, 'mcp__rea__capture_web_screenshot', {})
    assert.match(deniedText(result.results[0].result), new RegExp(DENIAL_CODE))
  } finally {
    await host.dispose()
  }
})

// ── 5. 真实降级路径：guard 失效 -> restrict ────────────────────────────
await check('guard 失效（静默 no-op）→ 撤销 guard 并降级 restrict，Agent 视图隐藏写工具、工作台内部通道保留', async () => {
  const host = await makeHost({ gate: 'guard' })
  const restore = host.patchPrototype('guard', () => function noopGuard() { return () => {} })
  try {
    await host.mountGate(guardModule.default)
    const agent = host.createAgent('agent-guard-fail')
    await host.announce(agent)
    const status = host.gateStatus('rea-tool-guard')
    assert.equal(status.status, 'degraded', JSON.stringify(status))
    assert.equal(status.mode, 'restrict')
    assert.match(String(status.reason), /guard 验证失败/)
    assert.match(String(status.reason), /restrict/)

    const visible = host.presetTools.getAll(agent).map((tool) => tool.name)
    assert.equal(visible.includes('mcp__rea__set_comment'), false, '降级 restrict 后 agent 视图应隐藏写工具')
    assert.ok(visible.includes('mcp__rea__read_bytes'))
    const blocked = await host.dispatch(agent, 'mcp__rea__set_comment', {})
    assert.equal(blocked.results[0].result.isError, true)

    // 降级后工作台内部调用：resolveReaTool 用 unscoped get + definition.execute，仍走确认通道
    const found = host.presetTools.get('mcp__rea__set_comment')
    assert.ok(found, '降级 restrict 后工作台内部仍应能解析写工具（由工作台创造模式门禁负责）')
    const internal = await found.execute({}, {
      callId: 'wb-1', rootCallId: 'wb-1', name: 'mcp__rea__set_comment', arguments: {},
      agent: undefined, signal: new AbortController().signal, deferContext() {}, concludeTurn() {},
    })
    assert.equal(internal, 'executed:mcp__rea__set_comment')
  } finally {
    restore()
    await host.dispose()
  }
})

// ── 6. 真实降级路径：restrict 失效 -> guard ────────────────────────────
await check('policy restrict 失效（返回 disposer 但未生效）→ 撤销 restrict 并降级 guard，真实 checkGuards 生效', async () => {
  const host = await makeHost({ gate: 'policy' })
  const restore = host.patchPrototype('restrict', () => function noopRestrict() { return () => {} })
  try {
    await host.mountGate(policyModule.default)
    const agent = host.createAgent('agent-policy-fail')
    await host.announce(agent)
    const status = host.gateStatus('rea-tool-policy')
    assert.equal(status.status, 'degraded', JSON.stringify(status))
    assert.equal(status.mode, 'guard')
    assert.match(String(status.reason), /restrict 验证失败/)
    assert.match(String(status.reason), /guard/)

    assert.equal(host.presetTools.checkGuards(probe('mcp__rea__set_comment', agent))?.info?.code, DENIAL_CODE)
    const result = await host.dispatch(agent, 'mcp__rea__set_comment', {})
    assert.equal(result.results[0].result.isError, true)
    assert.match(deniedText(result.results[0].result), new RegExp(DENIAL_CODE))
    const read = await host.dispatch(agent, 'mcp__rea__read_bytes', {})
    assert.equal(read.results[0].result.isError, false)
  } finally {
    restore()
    await host.dispose()
  }
})

// ── 7. 部分挂载：guard 已注册后抛错，必须中和且不进入第二级 ────────────
await check('guard 部分挂载后抛错 → 预设阻断、残留 guard 被中和、不进入 restrict', async () => {
  const host = await makeHost({ gate: 'guard' })
  const restore = host.patchPrototype('guard', (original) => function partialGuard(guardFn) {
    original.call(this, guardFn)
    throw new Error('simulated partial guard mount')
  })
  try {
    await assert.rejects(() => host.mountGate(guardModule.default), /guard 挂载失败|fail-closed|simulated partial/)
    const status = host.gateStatus('rea-tool-guard')
    assert.equal(status.status, 'failed', JSON.stringify(status))
    assert.equal(status.mode, 'blocked')
    assert.match(String(status.reason), /guard 挂载失败/)

    // 残留 guard 已被中和（active=false）：真实 checkGuards 不应看到本门禁拒绝
    const agent = host.createAgent('agent-partial')
    assert.equal(host.presetTools.checkGuards(probe('mcp__rea__set_comment', agent)), undefined, '残留 guard 必须不再生效')
    // 没有进入第二级：agent 视图仍是完整工具（没有 restrict）
    assert.ok(host.presetTools.getAll(agent).some((tool) => tool.name === 'mcp__rea__set_comment'))
  } finally {
    restore()
    await host.dispose()
  }
})

// ── 8. 部分挂载：restrict 抛错（无 disposer）→ 阻断，不进入 guard ────────
await check('restrict 挂载抛错（无 disposer）→ 预设阻断，不进入 guard 第二级', async () => {
  const host = await makeHost({ gate: 'policy' })
  const restore = host.patchPrototype('restrict', () => function partialRestrict() {
    throw new Error('simulated restrict mount failure')
  })
  try {
    await assert.rejects(() => host.mountGate(policyModule.default), /restrict 挂载失败|fail-closed|simulated/)
    const status = host.gateStatus('rea-tool-policy')
    assert.equal(status.status, 'failed', JSON.stringify(status))
    assert.equal(status.mode, 'blocked')
    assert.match(String(status.reason), /restrict 挂载失败/)
    // 因为没有成功挂 guard，带 parent 的同一个工具也不会被本门禁拒绝（证明没有进入 guard 第二级）
    const agent = host.createAgent('agent-partial-restrict')
    assert.equal(host.presetTools.checkGuards(probe('mcp__rea__set_comment', agent)), undefined)
  } finally {
    restore()
    await host.dispose()
  }
})

// ── 9. restrict 已挂但后续验证失败且无法撤销 → 阻断 Agent 创建 ───────────
await check('guard 降级 restrict 后撤销失败 → 状态 failed 并阻断 Agent 创建（不静默带病运行）', async () => {
  const host = await makeHost({ gate: 'guard' })
  let guardDisposer
  const restoreGuard = host.patchPrototype('guard', (original) => function noopGuardWithBadDispose() {
    guardDisposer = () => { throw new Error('simulated guard dispose failure') }
    return guardDisposer
  })
  try {
    await host.mountGate(guardModule.default)
    const agent = host.createAgent('agent-fallback-blocked')
    await assert.rejects(() => host.announce(agent), /rea-tool-guard|fail-closed/)
    const status = host.gateStatus('rea-tool-guard')
    assert.equal(status.status, 'failed', JSON.stringify(status))
    assert.match(String(status.reason), /无法撤销已挂载的 guard/)
  } finally {
    restoreGuard()
    await host.dispose()
  }
})

// ── 10. 真实新会话流程：默认预设 → 选择逆向分析模式只重绑，不重发 agent/created ──
await check('guard：新会话先以默认预设创建 Agent，后选择 rea-reverse 只重绑（无新的 agent/created）→ tools/change 发现并验证通过', async () => {
  const host = await makeHost({ gate: 'guard', withRegistry: true })
  try {
    await host.mountGate(guardModule.default)
    assert.equal(host.gateStatus('rea-tool-guard').status, 'pending')

    // 真实流程：session header 记录 agentPreset=cordis，agent/created 发生在绑定 cordis 时
    const agent = host.createAgent('agent-rebind-guard', { parentKey: host.otherKey, composed: 'cordis' })
    await host.announce(agent)
    assert.equal(host.gateStatus('rea-tool-guard').status, 'pending', '非本预设 Agent 不应被验证')
    assert.equal(host.presetTools.checkGuards(probe('mcp__rea__set_comment', agent)), undefined, '重绑前不应看到预设 guard')

    // 用户在 UI 选择「逆向分析模式」：recompose 重绑 scope 并发 tools/change（不再发 agent/created）
    host.rebind(agent, { parentKey: host.presetKey, composed: 'rea-reverse', event: 'tools/change' })
    const afterBind = host.gateStatus('rea-tool-guard')
    assert.equal(afterBind.status, 'ok', JSON.stringify(afterBind))
    assert.equal(afterBind.mode, 'guard')
    assert.ok(afterBind.checked >= GATED_TOOL_NAMES.length + 1, `checked=${afterBind.checked}`)
    assert.equal(host.presetTools.checkGuards(probe('mcp__rea__set_comment', agent))?.info?.code, DENIAL_CODE)
    const blocked = await host.dispatch(agent, 'mcp__rea__set_comment', {})
    assert.equal(blocked.results[0].result.isError, true)
    const read = await host.dispatch(agent, 'mcp__rea__read_bytes', {})
    assert.equal(read.results[0].result.isError, false)

    // 切回其他预设：agent-preset/selected 事件应移除该 Agent → 不再声称已验证
    host.rebind(agent, { parentKey: host.otherKey, composed: 'cordis', event: 'agent-preset/selected' })
    assert.equal(host.gateStatus('rea-tool-guard').status, 'pending', '切出预设后不应继续声称已验证')
    assert.equal(host.presetTools.checkGuards(probe('mcp__rea__set_comment', agent)), undefined, '切出后 guard 不再覆盖该 Agent')

    // 再切回本预设：仅有 agent-preset/selected（无 agent/created）也要重新发现并验证
    host.rebind(agent, { parentKey: host.presetKey, composed: 'rea-reverse', event: 'agent-preset/selected' })
    assert.equal(host.gateStatus('rea-tool-guard').status, 'ok')
    assert.equal(host.presetTools.checkGuards(probe('mcp__rea__set_comment', agent))?.info?.code, DENIAL_CODE)

    // 仅 tools/change（registry 同步路径）也应清理切出预设的 Agent
    host.rebind(agent, { parentKey: host.otherKey, composed: 'cordis', event: 'tools/change' })
    assert.equal(host.gateStatus('rea-tool-guard').status, 'pending', 'registry 同步应清理切出预设的 Agent')
  } finally {
    await host.dispose()
  }
})

await check('policy：默认预设 → 选择 rea-reverse-worker 只重绑（无新的 agent/created）→ 重绑后 agent 视图隐藏写工具', async () => {
  const host = await makeHost({ gate: 'policy', withRegistry: true })
  try {
    await host.mountGate(policyModule.default)
    assert.equal(host.gateStatus('rea-tool-policy').status, 'pending')

    const agent = host.createAgent('agent-rebind-policy', { parentKey: host.otherKey, composed: 'cordis' })
    await host.announce(agent)
    assert.equal(host.gateStatus('rea-tool-policy').status, 'pending')
    // 重绑前（不在 worker 预设）不应被 restrict 隐藏
    assert.ok(host.presetTools.getAll(agent).some((tool) => tool.name === 'mcp__rea__set_comment'))

    // recompose 先重绑 scope 并发 tools/change
    host.rebind(agent, { parentKey: host.presetKey, composed: 'rea-reverse-worker', event: 'tools/change' })
    const afterRebind = host.gateStatus('rea-tool-policy')
    assert.equal(afterRebind.status, 'ok', JSON.stringify(afterRebind))
    assert.equal(afterRebind.mode, 'restrict')
    const visible = host.presetTools.getAll(agent).map((tool) => tool.name)
    for (const name of ['mcp__rea__set_comment', 'mcp__rea__annotate_native_function', 'mcp__rea__capture_web_screenshot']) {
      assert.equal(visible.includes(name), false, `${name} 应在重绑后隐藏`)
      assert.equal(host.presetTools.getRegistration(name, agent), undefined, `${name} getRegistration 应为空`)
    }
    assert.ok(visible.includes('mcp__rea__read_bytes'))
    const blocked = await host.dispatch(agent, 'mcp__rea__set_comment', {})
    assert.equal(blocked.results[0].result.isError, true)

    // 切出 worker 预设（agent-preset/selected）→ 不再声称已验证
    host.rebind(agent, { parentKey: host.otherKey, composed: 'cordis', event: 'agent-preset/selected' })
    assert.equal(host.gateStatus('rea-tool-policy').status, 'pending')

    // 再切回：仅 agent-preset/selected 发现 → ok
    host.rebind(agent, { parentKey: host.presetKey, composed: 'rea-reverse-worker', event: 'agent-preset/selected' })
    const again = host.gateStatus('rea-tool-policy')
    assert.equal(again.status, 'ok', JSON.stringify(again))
    assert.equal(again.mode, 'restrict')
  } finally {
    await host.dispose()
  }
})

const failed = results.filter((item) => !item.ok)
console.log(`\n${results.length - failed.length}/${results.length} real DSH gate checks passed`)
if (failed.length > 0) {
  console.error(`\n失败项：\n- ${failed.map((item) => item.name).join('\n- ')}`)
  process.exit(1)
}
