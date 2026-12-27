/**
 * 叶子执行角色门禁（policy）单元测试：工具清单真源 + restrict 状态机/降级分支。
 *
 * 真实 DSH 0.4.0-rc.1 的 getAll(agent) / getRegistration(name, agent) /
 * restrict / checkGuards / tools/change 行为由 tests/real-dsh-gates.mjs 用
 * 真实运行包验证。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { apply, inject, name } from '../policy.js'
import {
  CLEANUP_TOOLS,
  GATED_TOOL_NAMES,
  WRITE_TOOLS,
  gatedDenyList,
  isGatedRegisteredTool,
  isGatedTool,
} from '../tool-policy.js'
import { makeGateHost } from './fake-host.mjs'

const gateHome = mkdtempSync(join(tmpdir(), 'rea-policy-test-'))
process.env.DSH_HOME = gateHome
process.on('exit', () => {
  try { rmSync(gateHome, { recursive: true, force: true }) } catch { /* ignore */ }
})

test('插件元数据：名称与 tools 硬依赖', () => {
  assert.equal(name, 'rea-tool-policy')
  assert.deepEqual(inject, ['tools'])
})

// ── tool-policy.js（唯一真源）──────────────────────────────

test('唯一真源：门禁集合与判据自洽', () => {
  assert.ok(GATED_TOOL_NAMES.length > 20, `门禁列表太小：${GATED_TOOL_NAMES.length}`)
  assert.equal(new Set(GATED_TOOL_NAMES).size, GATED_TOOL_NAMES.length)
  assert.deepEqual([...GATED_TOOL_NAMES].sort(), [...GATED_TOOL_NAMES])
  for (const cleanup of CLEANUP_TOOLS) assert.equal(isGatedTool(cleanup), false, `${cleanup} 属清理工具，必须始终可用`)
  for (const readOnly of ['read_bytes', 'list_procedures', 'analyze_function', 'search_strings', 'rea_workbench']) {
    assert.equal(isGatedTool(readOnly), false, `${readOnly} 不该被门禁`)
  }
  for (const toolName of WRITE_TOOLS) assert.ok(GATED_TOOL_NAMES.includes(toolName), `${toolName} 漏了`)
})

test('唯一真源：isGatedTool 识别裸名与真实公共名，清理类不误伤', () => {
  for (const raw of ['set_bookmark', 'install_adb_package', 'capture_process_scenario', 'gdb_console', 'export_evidence_bundle']) {
    assert.equal(isGatedTool(raw), true, raw)
    assert.equal(isGatedTool(`mcp__rea__${raw}`), true, `mcp__rea__${raw}`)
  }
  for (const raw of ['read_bytes', 'list_procedures', 'rea_workbench', 'close_binary', 'close_frida_session', 'gdb_session_status']) {
    assert.equal(isGatedTool(raw), false, raw)
    assert.equal(isGatedTool(`mcp__rea__${raw}`), false, `mcp__rea__${raw}`)
  }
  assert.equal(isGatedTool(undefined), false)
  assert.equal(isGatedTool(''), false)
  assert.equal(isGatedTool(42), false)
  assert.equal(isGatedTool('mcp__rea__'), false)
})

test('注册表门禁只认 REA 命名空间：内置工具不被模式误伤，新增 REA 工具仍被覆盖', () => {
  assert.equal(isGatedRegisteredTool('load_workspace_dependencies'), false, 'DSH 内置工具不应被 ^load_ 误伤')
  assert.equal(isGatedRegisteredTool('mcp__rea__capture_web_screenshot'), true, '新增 REA 工具应按前缀规则覆盖')
  assert.equal(isGatedRegisteredTool('mcp__rea__set_custom_flag'), true)
  assert.equal(isGatedRegisteredTool('set_comment'), true, '旧注册表裸名固定清单仍兼容')
  assert.equal(isGatedRegisteredTool('set_custom_flag'), false, '非 REA 裸名不按模式匹配，避免误伤其它插件工具')

  const deny = gatedDenyList(['mcp__rea__set_comment', 'mcp__rea__capture_web_screenshot', 'load_workspace_dependencies', 'mcp__rea__read_bytes'])
  for (const gated of GATED_TOOL_NAMES) assert.ok(deny.includes(`mcp__rea__${gated}`), `完整清单缺少 mcp__rea__${gated}`)
  assert.ok(deny.includes('mcp__rea__capture_web_screenshot'), '已注册的新增 REA 工具必须进入 deny')
  assert.equal(deny.includes('load_workspace_dependencies'), false, '内置工具不能被误伤')
  assert.equal(deny.includes('mcp__rea__read_bytes'), false, '只读工具不该被收敛')
})

// ── policy 插件状态机（restrict 主策略） ────────────────────

test('apply：挂 restrict，deny 覆盖固定清单 + 已注册 REA 工具，状态 pending', () => {
  const host = makeGateHost()
  try {
    apply(host.ctx)
    const status = host.gateStatus('rea-tool-policy')
    assert.equal(status.status, 'pending', JSON.stringify(status))
    assert.equal(status.mode, 'restrict')
    assert.equal(host.guards.length, 0, 'policy 主策略是 restrict')
    assert.equal(host.restrictions.length, 1)
    const deny = [...host.restrictions[0].deny]
    for (const gated of GATED_TOOL_NAMES) assert.ok(deny.includes(`mcp__rea__${gated}`), `完整清单缺少 mcp__rea__${gated}`)
    assert.ok(deny.includes('mcp__rea__capture_web_screenshot'))
    assert.equal(deny.includes('mcp__rea__read_bytes'), false)
    assert.equal(deny.includes('load_workspace_dependencies'), false)
  } finally {
    host.cleanup()
  }
})

test('agent/created：用真实 Agent scope 验证 restrict 生效，状态转 ok', () => {
  const host = makeGateHost()
  try {
    apply(host.ctx)
    const agent = host.createAgent('w1')
    host.announce(agent)
    const status = host.gateStatus('rea-tool-policy')
    assert.equal(status.status, 'ok', JSON.stringify(status))
    assert.equal(status.mode, 'restrict')
    assert.ok(status.checked >= 3, `checked=${status.checked}`)

    const visible = host.tools.getAll(agent).map((tool) => tool.name)
    for (const hidden of ['mcp__rea__set_comment', 'mcp__rea__annotate_native_function', 'mcp__rea__capture_web_screenshot']) {
      assert.equal(visible.includes(hidden), false, `${hidden} 应隐藏`)
      assert.equal(host.tools.getRegistration(hidden, agent), undefined)
    }
    for (const kept of ['mcp__rea__read_bytes', 'mcp__rea__close_binary', 'load_workspace_dependencies']) {
      assert.ok(visible.includes(kept), `${kept} 应保留`)
    }
    // DSH 真实语义：unscoped getAll/get 不受 preset scope 的 restrict 影响
    assert.ok(host.tools.getAll().some((tool) => tool.name === 'mcp__rea__set_comment'))
    assert.ok(host.tools.get('mcp__rea__set_comment'))
  } finally {
    host.cleanup()
  }
})

test('启动顺序：先有 Agent 后注册 REA 工具 → pending 过渡，tools/change 后补 deny 并转 ok', () => {
  const host = makeGateHost({ tools: [] })
  try {
    apply(host.ctx)
    const agent = host.createAgent('w1')
    host.announce(agent)
    assert.equal(host.gateStatus('rea-tool-policy').status, 'pending', '无已注册门禁工具时应 pending，不误判失败')

    host.registerTool('mcp__rea__set_comment')
    host.registerTool('mcp__rea__capture_web_screenshot')
    host.registerTool('mcp__rea__read_bytes')
    const status = host.gateStatus('rea-tool-policy')
    assert.equal(status.status, 'ok', JSON.stringify(status))
    const visible = host.tools.getAll(agent).map((tool) => tool.name)
    assert.equal(visible.includes('mcp__rea__set_comment'), false)
    assert.equal(visible.includes('mcp__rea__capture_web_screenshot'), false, '新工具只能通过 tools/change 补充 deny')
    assert.ok(visible.includes('mcp__rea__read_bytes'))
  } finally {
    host.cleanup()
  }
})

test('工具注册表变化：新增 REA 工具后追加 deny 层并复验，checked 增加', () => {
  const host = makeGateHost({ tools: ['mcp__rea__set_comment', 'mcp__rea__read_bytes'] })
  try {
    apply(host.ctx)
    const agent = host.createAgent('w1')
    host.announce(agent)
    const before = host.gateStatus('rea-tool-policy').checked
    const layersBefore = host.restrictions.length

    host.registerTool('mcp__rea__capture_web_screenshot')
    const after = host.gateStatus('rea-tool-policy')
    assert.equal(after.status, 'ok', JSON.stringify(after))
    assert.ok(after.checked > before, `checked 应增加：${before} -> ${after.checked}`)
    assert.ok(host.restrictions.length > layersBefore, '应对新增工具追加 restrict deny 层')
    assert.equal(host.tools.getAll(agent).some((tool) => tool.name === 'mcp__rea__capture_web_screenshot'), false)
  } finally {
    host.cleanup()
  }
})

test('restrict 失效（返回 disposer 但未生效）→ 撤销 restrict、降级 guard 并用真实 checkGuards 验证', () => {
  const host = makeGateHost({ restrictIneffective: true })
  try {
    apply(host.ctx)
    const agent = host.createAgent('w1')
    host.announce(agent)
    const status = host.gateStatus('rea-tool-policy')
    assert.equal(status.status, 'degraded', JSON.stringify(status))
    assert.equal(status.mode, 'guard')
    assert.match(String(status.reason), /restrict 验证失败/)
    assert.match(String(status.reason), /guard/)
    assert.equal(host.restrictions.length, 0, '降级前必须撤销 restrict')
    assert.equal(host.guards.length, 1)
    assert.equal(host.tools.checkGuards({ name: 'mcp__rea__set_comment', agent })?.info?.code, 'REA_TOOL_GATED')
    assert.equal(host.tools.checkGuards({ name: 'mcp__rea__read_bytes', agent }), undefined)
  } finally {
    host.cleanup()
  }
})

test('restrict 失效且 guard 也失效 → 阻断 Agent 创建，状态 failed', () => {
  const host = makeGateHost({ restrictIneffective: true, guardIneffective: true })
  try {
    apply(host.ctx)
    const agent = host.createAgent('w1')
    assert.throws(() => host.announce(agent), /rea-tool-policy|fail-closed/)
    const status = host.gateStatus('rea-tool-policy')
    assert.equal(status.status, 'failed', JSON.stringify(status))
    assert.equal(status.mode, 'blocked')
  } finally {
    host.cleanup()
  }
})

test('restrict 失效且撤销 restrict 抛错 → 阻断，不进入 guard', () => {
  const host = makeGateHost({ restrictIneffective: true, restrictDisposeThrows: true })
  try {
    apply(host.ctx)
    const agent = host.createAgent('w1')
    assert.throws(() => host.announce(agent), /rea-tool-policy|fail-closed/)
    const status = host.gateStatus('rea-tool-policy')
    assert.equal(status.status, 'failed', JSON.stringify(status))
    assert.match(String(status.reason), /无法撤销已挂载的 restrict/)
    assert.equal(host.guards.length, 0, '不能带着未撤销的 restrict 进入 guard')
  } finally {
    host.cleanup()
  }
})

test('restrict 挂载直接抛错 → 预设阻断，不进入 guard', () => {
  const host = makeGateHost({ restrictThrows: true })
  try {
    assert.throws(() => apply(host.ctx), /restrict 挂载失败|fail-closed/)
    const status = host.gateStatus('rea-tool-policy')
    assert.equal(status.status, 'failed', JSON.stringify(status))
    assert.equal(host.guards.length, 0)
    assert.equal(host.restrictions.length, 0)
  } finally {
    host.cleanup()
  }
})

test('restrict 只挂载一部分就抛错（无 disposer）→ 预设阻断，不进入 guard', () => {
  const host = makeGateHost({ restrictPartial: true })
  try {
    assert.throws(() => apply(host.ctx), /restrict 挂载失败|fail-closed/)
    const status = host.gateStatus('rea-tool-policy')
    assert.equal(status.status, 'failed', JSON.stringify(status))
    assert.equal(host.guards.length, 0, '不能带着部分 restrict 进入 guard')
    assert.equal(host.restrictions.length, 1, '模拟无法撤销的残留 restrict')
  } finally {
    host.cleanup()
  }
})

test('注册表读取失败时：restrict 无法验证 → 降级 guard（不改用固定清单假装验证通过）', () => {
  const host = makeGateHost({ registryThrows: true })
  try {
    apply(host.ctx)
    const agent = host.createAgent('w1')
    host.announce(agent)
    const status = host.gateStatus('rea-tool-policy')
    assert.equal(status.status, 'degraded', JSON.stringify(status))
    assert.equal(status.mode, 'guard')
    assert.equal(host.guards.length, 1)
  } finally {
    host.cleanup()
  }
})

test('apply：ctx.tools 缺失时写 failed 并阻断预设（fail-closed）', () => {
  const host = makeGateHost({ noTools: true })
  try {
    assert.throws(() => apply(host.ctx), /fail-closed/)
    const status = host.gateStatus('rea-tool-policy')
    assert.equal(status.status, 'failed', JSON.stringify(status))
  } finally {
    host.cleanup()
  }
})

test('清理：卸载后 restrict/guard/listener 被撤销', () => {
  const host = makeGateHost()
  apply(host.ctx)
  const agent = host.createAgent('w1')
  host.announce(agent)
  assert.equal(host.gateStatus('rea-tool-policy').status, 'ok')
  host.cleanup()
  assert.equal(host.restrictions.length, 0)
  assert.equal(host.guards.length, 0)
  const last = host.gateStatus('rea-tool-policy')
  host.announce(host.createAgent('w2'))
  assert.equal(host.gateStatus('rea-tool-policy'), last, '卸载后事件不应再被处理')
})

test('预设重绑：无新的 agent/created，仅 tools/change / agent-preset/selected 发现 worker Agent 并应用 restrict', () => {
  const host = makeGateHost({ withRegistry: true })
  try {
    apply(host.ctx)
    assert.equal(host.gateStatus('rea-tool-policy').status, 'pending')

    const agent = host.createAgent('rebind-worker', { composed: 'rea-reverse-worker' })
    host.emitToolsChange()
    const after = host.gateStatus('rea-tool-policy')
    assert.equal(after.status, 'ok', JSON.stringify(after))
    assert.equal(after.mode, 'restrict')
    assert.equal(host.tools.getAll(agent).some((tool) => tool.name === 'mcp__rea__set_comment'), false)

    host.setComposed(agent, 'cordis')
    host.emitToolsChange()
    assert.equal(host.gateStatus('rea-tool-policy').status, 'pending')

    host.selectPreset(agent, 'rea-reverse-worker')
    const again = host.gateStatus('rea-tool-policy')
    assert.equal(again.status, 'ok', JSON.stringify(again))
    assert.equal(again.mode, 'restrict')

    host.selectPreset(agent, 'cordis')
    assert.equal(host.gateStatus('rea-tool-policy').status, 'pending')
  } finally {
    host.cleanup()
  }
})
