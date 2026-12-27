/**
 * 主预设门禁（guard）单元测试：判定函数 + 状态机/故障分支。
 *
 * 注意：这里的轻量宿主只覆盖本包代码分支；真实 DSH 0.4.0-rc.1 的
 * checkGuards/restrict/getAll/agent/created 行为由 tests/real-dsh-gates.mjs
 * 直接加载真实 dsh-tools/dsh-scope 验证。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { DENIAL_CODE, apply, decide, inject, name } from '../guard.js'
import { GATED_TOOL_NAMES } from '../tool-policy.js'
import { makeGateHost } from './fake-host.mjs'

const gateHome = mkdtempSync(join(tmpdir(), 'rea-guard-test-'))
process.env.DSH_HOME = gateHome
process.on('exit', () => {
  try { rmSync(gateHome, { recursive: true, force: true }) } catch { /* ignore */ }
})

// ── 纯判定 ────────────────────────────────────────────────

test('元数据：名称与 tools 硬依赖', () => {
  assert.equal(name, 'rea-tool-guard')
  assert.deepEqual(inject, ['tools'])
  assert.equal(DENIAL_CODE, 'REA_TOOL_GATED')
})

test('decide：写/系统类 REA 工具被拒，且给出可操作指引', () => {
  const gated = GATED_TOOL_NAMES[0]
  const denial = decide({ name: gated })
  assert.ok(denial, `${gated} 应被拒绝`)
  assert.equal(denial.info.code, DENIAL_CODE)
  assert.equal(denial.info.name, gated)
  assert.match(denial.reason, new RegExp(`\\[${DENIAL_CODE}\\]`))
  assert.match(denial.reason, /rea_workbench/)
  assert.match(denial.reason, /confirm/)
  assert.match(denial.reason, /创造模式/)
})

test('decide：不再按 parent 放行——存在父调用令牌同样拒绝', () => {
  for (const parent of [Symbol('dsh.tool.execution'), {}, { token: Symbol('parent') }]) {
    assert.ok(decide({ name: 'mcp__rea__set_comment', parent }), 'parent 存在也必须拒绝')
    assert.ok(decide({ name: GATED_TOOL_NAMES[0], parent }), '裸固定名 + parent 也必须拒绝')
  }
})

test('decide：非门禁工具、只读/清理工具与 DSH 内置工具一律放行', () => {
  for (const toolName of ['string_list', 'list_procedures', 'decompile_function', 'rea_workbench', 'mcp__rea__read_bytes', 'mcp__rea__close_binary', 'load_workspace_dependencies']) {
    assert.equal(decide({ name: toolName }), undefined, `${toolName} 不该被拦`)
  }
})

test('decide：缺失/非法的 name 不拦（不制造误伤）', () => {
  assert.equal(decide({}), undefined)
  assert.equal(decide({ name: '' }), undefined)
  assert.equal(decide({ name: 42 }), undefined)
  assert.equal(decide(undefined), undefined)
  assert.equal(decide(null), undefined)
})

test('decide：所有固定门禁工具与真实公共名 mcp__rea__* 都被覆盖', () => {
  for (const gated of GATED_TOOL_NAMES) {
    const bare = decide({ name: gated })
    assert.ok(bare, `${gated} 必须被拦`)
    const publicName = `mcp__rea__${gated}`
    const denial = decide({ name: publicName })
    assert.ok(denial, `${publicName} 必须被拦`)
    assert.equal(denial.info.name, publicName, '拒绝信息应保留真实公共名')
  }
  assert.ok(decide({ name: 'mcp__rea__capture_web_screenshot' }), '新增 REA 工具按 mcp__rea__ 前缀规则覆盖')
  assert.ok(decide({ name: 'mcp__rea__set_custom_flag' }), '非固定清单但命中前缀规则的公共名也覆盖')
})

// ── 插件状态机（挂载 → 真实 Agent 验证 → 降级/回滚） ─────────────

test('apply：挂 guard 后状态为 pending，等待真实 Agent 作用域验证', () => {
  const host = makeGateHost()
  try {
    apply(host.ctx)
    assert.equal(host.guards.length, 1, '应注册 guard')
    assert.equal(host.restrictions.length, 0, 'apply 阶段不挂 restrict')
    const status = host.gateStatus('rea-tool-guard')
    assert.equal(status.status, 'pending')
    assert.equal(status.mode, 'guard')
    assert.match(String(status.reason), /等待真实 Agent/)
  } finally {
    host.cleanup()
  }
})

test('agent/created：拿真实 Agent scope 验证 guard，状态转 ok；parent 令牌不再放行', () => {
  const host = makeGateHost()
  try {
    apply(host.ctx)
    const agent = host.createAgent('a1')
    host.announce(agent)
    const status = host.gateStatus('rea-tool-guard')
    assert.equal(status.status, 'ok', JSON.stringify(status))
    assert.equal(status.mode, 'guard')
    assert.ok(status.checked >= GATED_TOOL_NAMES.length + 1, `checked=${status.checked}`)
    assert.equal(typeof status.checked, 'number')

    // 无 agent：fake 宿主模拟真实 DSH 的“预设作用域 guard 不在检查链里”
    assert.equal(host.tools.checkGuards({ name: 'mcp__rea__set_comment' }), undefined)
    assert.equal(host.tools.checkGuards({ name: 'mcp__rea__set_comment', agent })?.info?.code, DENIAL_CODE)
    assert.equal(host.tools.checkGuards({
      name: 'mcp__rea__set_comment', agent, parent: { token: Symbol('p') },
    })?.info?.code, DENIAL_CODE, 'parent 存在也必须拒绝')
    assert.equal(host.tools.checkGuards({ name: 'mcp__rea__read_bytes', agent }), undefined)
    assert.equal(host.tools.checkGuards({ name: 'load_workspace_dependencies', agent }), undefined)
  } finally {
    host.cleanup()
  }
})

test('tools/change：新注册的 REA 工具自动补验，checked 增加', () => {
  const host = makeGateHost({ tools: ['mcp__rea__set_comment', 'mcp__rea__read_bytes'] })
  try {
    apply(host.ctx)
    const agent = host.createAgent('a1')
    host.announce(agent)
    const before = host.gateStatus('rea-tool-guard').checked

    host.registerTool('mcp__rea__capture_web_screenshot')
    const after = host.gateStatus('rea-tool-guard')
    assert.equal(after.status, 'ok')
    assert.ok(after.checked > before, `新工具注册后 checked 应增加：${before} -> ${after.checked}`)
    assert.equal(host.tools.checkGuards({ name: 'mcp__rea__capture_web_screenshot', agent })?.info?.code, DENIAL_CODE)
  } finally {
    host.cleanup()
  }
})

test('guard 验证失败（静默 no-op）→ 撤销 guard 并降级 restrict，Agent 视图隐藏写工具', () => {
  const host = makeGateHost({ guardIneffective: true })
  try {
    apply(host.ctx)
    const agent = host.createAgent('a1')
    host.announce(agent)
    const status = host.gateStatus('rea-tool-guard')
    assert.equal(status.status, 'degraded', JSON.stringify(status))
    assert.equal(status.mode, 'restrict')
    assert.match(String(status.reason), /guard 验证失败/)
    assert.match(String(status.reason), /restrict/)
    assert.equal(host.guards.length, 0, '验证失败后 guard 必须被撤销')
    assert.ok(host.restrictions.length >= 1, '应降级到 restrict')
    assert.equal(host.tools.getAll(agent).some((tool) => tool.name === 'mcp__rea__set_comment'), false)
    assert.ok(host.tools.getAll(agent).some((tool) => tool.name === 'mcp__rea__read_bytes'))
    assert.ok(host.tools.getAll(agent).some((tool) => tool.name === 'load_workspace_dependencies'))
    assert.ok(host.tools.get('mcp__rea__set_comment'), 'unscoped get 仍可解析（工作台内部通道）')
  } finally {
    host.cleanup()
  }
})

test('guard 验证失败且撤销 guard 抛错 → 阻断 Agent 创建，不进入 restrict', () => {
  const host = makeGateHost({ guardIneffective: true, guardDisposeThrows: true })
  try {
    apply(host.ctx)
    const agent = host.createAgent('a1')
    assert.throws(() => host.announce(agent), /rea-tool-guard|fail-closed/)
    const status = host.gateStatus('rea-tool-guard')
    assert.equal(status.status, 'failed', JSON.stringify(status))
    assert.match(String(status.reason), /无法撤销已挂载的 guard/)
    assert.equal(host.restrictions.length, 0, '不能带着未撤销的 guard 进入下一级')
  } finally {
    host.cleanup()
  }
})

test('guard 挂载只完成一部分就抛错 → 预设阻断，残留 guard 被中和，不进入 restrict', () => {
  const host = makeGateHost({ guardThrowsAfterRegister: true })
  try {
    assert.throws(() => apply(host.ctx), /guard 挂载失败|fail-closed/)
    const status = host.gateStatus('rea-tool-guard')
    assert.equal(status.status, 'failed', JSON.stringify(status))
    assert.equal(status.mode, 'blocked')
    assert.equal(host.guards.length, 1, '模拟残留 guard')
    const agent = host.createAgent('a1')
    assert.equal(
      host.tools.checkGuards({ name: 'mcp__rea__set_comment', agent }),
      undefined,
      '没有 disposer 时残留 guard 必须被中和（active=false）',
    )
    assert.equal(host.restrictions.length, 0)
  } finally {
    host.cleanup()
  }
})

test('guard 挂载直接抛错（无 disposer）→ 预设阻断，不静默降级放行', () => {
  const host = makeGateHost({ guardThrows: true })
  try {
    assert.throws(() => apply(host.ctx), /guard 挂载失败|fail-closed/)
    const status = host.gateStatus('rea-tool-guard')
    assert.equal(status.status, 'failed', JSON.stringify(status))
    assert.equal(host.restrictions.length, 0)
  } finally {
    host.cleanup()
  }
})

test('guard 验证失败、restrict 也不生效 → Agent 创建被阻断，状态 failed', () => {
  const host = makeGateHost({ guardIneffective: true, restrictIneffective: true })
  try {
    apply(host.ctx)
    const agent = host.createAgent('a1')
    assert.throws(() => host.announce(agent), /rea-tool-guard|fail-closed/)
    const status = host.gateStatus('rea-tool-guard')
    assert.equal(status.status, 'failed', JSON.stringify(status))
    assert.match(String(status.reason), /restrict 验证失败/)
  } finally {
    host.cleanup()
  }
})

test('apply：ctx.tools 缺失时写 failed 并阻断预设（fail-closed）', () => {
  const host = makeGateHost({ noTools: true })
  try {
    assert.throws(() => apply(host.ctx), /fail-closed/)
    const status = host.gateStatus('rea-tool-guard')
    assert.equal(status.status, 'failed', JSON.stringify(status))
  } finally {
    host.cleanup()
  }
})

test('清理：卸载后 guard/listener 被撤销，后续 Agent 事件不再改变状态', () => {
  const host = makeGateHost()
  apply(host.ctx)
  const agent = host.createAgent('a1')
  host.announce(agent)
  assert.equal(host.gateStatus('rea-tool-guard').status, 'ok')
  host.cleanup()
  assert.equal(host.guards.length, 0, 'cleanup 应撤销 guard')
  const last = host.gateStatus('rea-tool-guard')
  host.announce(host.createAgent('a2'))
  assert.equal(host.gateStatus('rea-tool-guard'), last, '卸载后事件不应再被处理')
})

test('预设重绑：无新的 agent/created，仅 tools/change 发现 registry 中本预设 Agent → ok；切出清理、再切入恢复', () => {
  const host = makeGateHost({ withRegistry: true })
  try {
    apply(host.ctx)
    assert.equal(host.gateStatus('rea-tool-guard').status, 'pending')

    const agent = host.createAgent('rebind-guard', { composed: 'rea-reverse' })
    // 不调用 announce：模拟新会话默认预设先创建 Agent，随后选择 rea-reverse 只重绑 scope
    host.emitToolsChange()
    const after = host.gateStatus('rea-tool-guard')
    assert.equal(after.status, 'ok', JSON.stringify(after))
    assert.equal(after.mode, 'guard')
    assert.ok(host.tools.checkGuards({ name: 'mcp__rea__set_comment', agent }), '重绑后的 Agent 应被 guard 覆盖')

    // 切出预设：只有 tools/change（registry 同步）也要清理
    host.setComposed(agent, 'cordis')
    host.emitToolsChange()
    assert.equal(host.gateStatus('rea-tool-guard').status, 'pending')

    // 切回：仅 agent-preset/selected 事件（无 agent/created）也要重新发现并验证
    host.selectPreset(agent, 'rea-reverse')
    assert.equal(host.gateStatus('rea-tool-guard').status, 'ok')

    // 切出：agent-preset/selected 事件也要清理
    host.selectPreset(agent, 'cordis')
    assert.equal(host.gateStatus('rea-tool-guard').status, 'pending')
  } finally {
    host.cleanup()
  }
})
