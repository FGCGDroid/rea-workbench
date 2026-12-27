/**
 * `policy.js`（预设作用域内的工具收敛）与 `tool-policy.js`（唯一真源）的测试。
 *
 * 重点不是"能跑"，而是：
 *   - 完整公共名清单（mcp__rea__*）必须提前进入 deny，不能依赖预设加载时的 getAll()；
 *   - 旧版 restrict 拒绝未知名字时要回退到已注册集合；
 *   - restrict 两条路都失败时降级到 guard；guard 也失败则阻断预设（fail-closed）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { apply, inject, name } from '../policy.js'
import { CLEANUP_TOOLS, GATED_TOOL_NAMES, WRITE_TOOLS, isGatedTool } from '../tool-policy.js'

/** 最小 Host ctx 替身 */
const makeHost = (definitions, { restrictThrows = false, rejectUnknown = false, guardThrows = false } = {}) => {
  const restricted = []
  const guards = []
  const warned = []
  const infoed = []
  const disposers = []
  let lifted = 0
  const known = new Set(
    (Array.isArray(definitions) ? definitions : [])
      .map((definition) => definition?.name)
      .filter((toolName) => typeof toolName === 'string'),
  )

  const ctx = {
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') disposers.push(disposer)
      return disposer
    },
    logger: {
      info: (...args) => infoed.push(args),
      warn: (...args) => warned.push(args),
      error() {},
      debug() {},
    },
    tools: {
      getAll() {
        if (definitions instanceof Error) throw definitions
        return definitions
      },
      definitions() {
        if (definitions instanceof Error) throw definitions
        return definitions
      },
      restrict(filter) {
        if (restrictThrows) throw new Error('restrict unavailable')
        if (rejectUnknown && filter.deny.some((toolName) => !known.has(toolName))) {
          throw new Error('unknown tool in deny')
        }
        restricted.push(filter)
        return () => { lifted += 1 }
      },
      guard(guard) {
        if (guardThrows) throw new Error('guard unavailable')
        guards.push(guard)
        return () => {
          const index = guards.indexOf(guard)
          if (index !== -1) guards.splice(index, 1)
        }
      },
    },
  }

  return { ctx, restricted, guards, warned, infoed, disposers, get lifted() { return lifted } }
}

test('插件元数据：名称与硬依赖', () => {
  assert.equal(name, 'rea-tool-policy')
  assert.deepEqual(inject, ['tools'], '没有 ctx.tools 就无从收敛')
  assert.equal(typeof apply, 'function')
})

test('写/系统类工具全部进入 deny：完整公共名清单不依赖当前注册表', () => {
  const registered = [
    { name: 'set_comment' },
    { name: 'install_adb_package' },
    { name: 'set_custom_flag' },
    { name: 'read_bytes' },
    { name: 'rea_workbench' },
  ]
  const host = makeHost(registered)
  apply(host.ctx)

  assert.equal(host.restricted.length, 1)
  const { deny } = host.restricted[0]
  for (const gated of GATED_TOOL_NAMES) {
    assert.ok(deny.includes(`mcp__rea__${gated}`), `完整清单缺少 mcp__rea__${gated}`)
  }
  assert.ok(deny.includes('set_custom_flag'), '已注册且命中前缀规则的工具也应进入 deny')
  assert.equal(deny.includes('read_bytes'), false, '只读工具不该被收敛')
  assert.equal(deny.includes('mcp__rea__read_bytes'), false, '公共只读工具不该被收敛')
  assert.equal(deny.includes('rea_workbench'), false, '多路复用器本身必须保留')
})

test('真实公共名 mcp__rea__*：deny 保留公共前缀并覆盖固定清单', () => {
  // 回归：policy.apply 从 ctx.tools.getAll() 得到的是公共名（带 mcp__rea__ 前缀）。
  // 旧版拿裸名规则直接匹配公共名 → deny 为空 → 叶子角色实际没有被收敛。
  const registered = [
    { name: 'mcp__rea__set_comment' },
    { name: 'mcp__rea__install_adb_package' },
    { name: 'mcp__rea__set_custom_flag' },
    { name: 'mcp__rea__close_binary' },
    { name: 'mcp__rea__close_frida_session' },
    { name: 'mcp__rea__read_bytes' },
    { name: 'mcp__rea__list_procedures' },
    { name: 'mcp__rea__rea_workbench' },
  ]
  const host = makeHost(registered)
  apply(host.ctx)

  assert.equal(host.restricted.length, 1, '真实公共名必须进入 restrict')
  const { deny } = host.restricted[0]
  for (const gated of GATED_TOOL_NAMES) {
    assert.ok(deny.includes(`mcp__rea__${gated}`), `完整清单缺少 mcp__rea__${gated}`)
  }
  assert.ok(deny.includes('mcp__rea__set_custom_flag'), '已注册且命中前缀规则的公共名也应收敛')
  assert.equal(deny.includes('mcp__rea__read_bytes'), false, '只读工具不该被收敛')
  assert.equal(deny.includes('mcp__rea__close_binary'), false, '清理工具不该被收敛')
  assert.equal(deny.includes('mcp__rea__rea_workbench'), false, '多路复用器本身必须保留')
})

test('旧版 restrict 拒绝未知名字时：退回已注册门禁工具集合', () => {
  const host = makeHost([{ name: 'mcp__rea__set_comment' }], { rejectUnknown: true })
  assert.doesNotThrow(() => apply(host.ctx))

  assert.equal(host.restricted.length, 1, '回退后应真正下发 restrict')
  const { deny } = host.restricted[0]
  assert.deepEqual(deny, ['mcp__rea__set_comment'])
  assert.ok(host.warned.length >= 1, '回退应留下 warn 以便排查')
})

test('getAll 看不到继承工具时：仍按固定清单提前 deny', () => {
  const host = makeHost([{ name: 'read_bytes' }, { name: 'list_procedures' }])
  assert.doesNotThrow(() => apply(host.ctx))
  assert.equal(host.restricted.length, 1, '不能因当前注册表为空就跳过收敛')
  assert.ok(host.restricted[0].deny.includes('mcp__rea__set_comment'))
  assert.equal(host.warned.length, 0, '这不是异常路径，不该 warn')
})

test('注册表读不到时：仍按固定清单收敛，不阻断预设', () => {
  const host = makeHost(new Error('registry unavailable'))
  assert.doesNotThrow(() => apply(host.ctx))
  assert.equal(host.restricted.length, 1)
  assert.ok(host.restricted[0].deny.includes('mcp__rea__set_comment'))
  assert.ok(host.warned.length >= 1, '应留下 warn 以便排查')
})

test('restrict 抛错时：降级到 guard，顶层写/系统工具仍被拦截', () => {
  const host = makeHost([{ name: 'set_comment' }], { restrictThrows: true })
  assert.doesNotThrow(() => apply(host.ctx))
  assert.equal(host.restricted.length, 0, '抛错时不应记录成功')
  assert.equal(host.guards.length, 1, '应注册 guard 作为 fail-closed 回退')
  assert.ok(host.guards[0]({ name: 'mcp__rea__set_comment' }), '顶层直呼应被 guard 拦截')
  assert.ok(host.warned.length >= 1, '应留下 warn 以便排查')
})

test('restrict 与 guard 都失败时：阻断预设（fail-closed）', () => {
  const host = makeHost([{ name: 'set_comment' }], { restrictThrows: true, guardThrows: true })
  assert.throws(() => apply(host.ctx), /fail-closed/, '不能静默放行')
})

test('收敛返回的 disposer 真的能撤销', () => {
  const host = makeHost([{ name: 'set_comment' }])
  apply(host.ctx)

  assert.equal(host.disposers.length, 1)
  assert.equal(host.lifted, 0)
  host.disposers[0]()
  assert.equal(host.lifted, 1, '撤销后应调用 restrict 返回的 disposer')
})

// ── tool-policy.js（唯一真源）──────────────────────────────

test('唯一真源：门禁集合与判据自洽', () => {
  assert.ok(GATED_TOOL_NAMES.length > 20, `门禁列表太小：${GATED_TOOL_NAMES.length}`)
  assert.equal(new Set(GATED_TOOL_NAMES).size, GATED_TOOL_NAMES.length, '不应有重复')
  assert.deepEqual([...GATED_TOOL_NAMES].sort(), [...GATED_TOOL_NAMES], '应保持排序，便于 diff')

  // 写/系统类命中
  assert.equal(isGatedTool('set_comment'), true)
  assert.equal(isGatedTool('install_adb_package'), true)
  assert.equal(isGatedTool('gdb_console'), true)

  // 清理类即使命中前缀正则也必须放行（否则出错后无法收尾）
  for (const cleanup of CLEANUP_TOOLS) {
    assert.equal(isGatedTool(cleanup), false, `${cleanup} 属清理工具，必须始终可用`)
  }

  // 常规只读工具不命中
  for (const readOnly of ['read_bytes', 'list_procedures', 'analyze_function', 'search_strings', 'rea_workbench']) {
    assert.equal(isGatedTool(readOnly), false, `${readOnly} 不该被门禁`)
  }
})

test('唯一真源：非字符串与空名安全返回 false', () => {
  assert.equal(isGatedTool(undefined), false)
  assert.equal(isGatedTool(''), false)
  assert.equal(isGatedTool(42), false)
  assert.equal(isGatedTool('mcp__rea__'), false, '只有前缀没有裸名，不应误判')
})

test('唯一真源：isGatedTool 同时识别裸名与真实公共名，清理类不误伤', () => {
  for (const raw of ['set_bookmark', 'install_adb_package', 'capture_process_scenario', 'gdb_console', 'export_evidence_bundle']) {
    assert.equal(isGatedTool(raw), true, raw)
    assert.equal(isGatedTool(`mcp__rea__${raw}`), true, `mcp__rea__${raw}`)
  }
  for (const raw of ['read_bytes', 'list_procedures', 'rea_workbench', 'close_binary', 'close_frida_session', 'gdb_session_status']) {
    assert.equal(isGatedTool(raw), false, raw)
    assert.equal(isGatedTool(`mcp__rea__${raw}`), false, `mcp__rea__${raw}`)
  }
})

test('唯一真源：WRITE_TOOLS 全部进入 GATED_TOOL_NAMES', () => {
  for (const toolName of WRITE_TOOLS) {
    assert.ok(GATED_TOOL_NAMES.includes(toolName), `${toolName} 漏了`)
  }
})
