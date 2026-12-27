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

const gateHome = mkdtempSync(join(tmpdir(), 'rea-policy-test-'))
process.env.DSH_HOME = gateHome
process.on('exit', () => {
  try { rmSync(gateHome, { recursive: true, force: true }) } catch { /* ignore */ }
})

/** 最小 Host ctx 替身 */
const makeHost = (definitions, {
  restrictThrows = false,
  rejectUnknown = false,
  guardThrows = false,
  restrictIneffective = false,
  restrictPartial = false,
  restrictDisposeThrows = false,
  guardIneffective = false,
  guardThrowsAfterRegister = false,
} = {}) => {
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
  const visible = new Set(known)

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
        return [...visible].map((toolName) => ({ name: toolName }))
      },
      definitions() {
        if (definitions instanceof Error) throw definitions
        return [...visible].map((toolName) => ({ name: toolName }))
      },
      checkGuards(execution) {
        if (guardIneffective) return undefined
        for (const guard of guards) {
          const denial = guard(execution)
          if (denial) return denial
        }
        return undefined
      },
      restrict(filter) {
        if (restrictThrows) throw new Error('restrict unavailable')
        if (rejectUnknown && filter.deny.some((toolName) => !known.has(toolName))) {
          throw new Error('unknown tool in deny')
        }
        if (restrictPartial) {
          const hit = filter.deny.find((toolName) => visible.has(toolName))
          if (hit) visible.delete(hit)
          throw new Error('restrict partial mount')
        }
        restricted.push(filter)
        if (!restrictIneffective) {
          for (const toolName of filter.deny) visible.delete(toolName)
        }
        return () => {
          if (restrictDisposeThrows) throw new Error('restrict dispose failed')
          lifted += 1
          const index = restricted.indexOf(filter)
          if (index !== -1) restricted.splice(index, 1)
          if (!restrictIneffective) {
            for (const toolName of filter.deny) visible.add(toolName)
          }
        }
      },
      guard(guard) {
        if (guardThrows) throw new Error('guard unavailable')
        guards.push(guard)
        if (guardThrowsAfterRegister) throw new Error('guard partial mount')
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
    { name: 'mcp__rea__set_custom_flag' },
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
  assert.ok(deny.includes('mcp__rea__set_custom_flag'), '已注册且命中前缀规则的 REA 公共名也应进入 deny')
  assert.equal(deny.includes('set_custom_flag'), false, '非 REA 命名空间的裸名不按模式匹配，避免误伤其它插件工具')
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

test('getAll 看不到继承工具时：restrict 无法独立验证，降级 guard', () => {
  const host = makeHost([{ name: 'read_bytes' }, { name: 'list_procedures' }])
  assert.doesNotThrow(() => apply(host.ctx))
  assert.equal(host.restricted.length, 0, '无法验证的 restrict 应被撤销')
  assert.equal(host.guards.length, 1, '应降级到 guard')
  assert.ok(host.warned.length >= 1, '降级应留下 warn')
})

test('注册表读不到时：restrict 无法独立验证，降级 guard', () => {
  const host = makeHost(new Error('registry unavailable'))
  assert.doesNotThrow(() => apply(host.ctx))
  assert.equal(host.restricted.length, 0, '无法验证的 restrict 应被撤销')
  assert.equal(host.guards.length, 1, '应降级到 guard')
  assert.ok(host.warned.length >= 1, '降级应留下 warn')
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

test('restrict 挂载成功但独立验证失败：撤销并降级 guard', () => {
  const host = makeHost([{ name: 'mcp__rea__set_comment' }], { restrictIneffective: true })
  assert.doesNotThrow(() => apply(host.ctx))
  assert.equal(host.restricted.length, 0, '验证失败后 restrict 必须被撤销')
  assert.equal(host.guards.length, 1, '应降级到 guard')
})

test('restrict 验证失败且撤销失败：阻断，不进入 guard', () => {
  const host = makeHost([{ name: 'mcp__rea__set_comment' }], {
    restrictIneffective: true,
    restrictDisposeThrows: true,
  })
  assert.throws(() => apply(host.ctx), /fail-closed/)
  assert.equal(host.guards.length, 0, '不能带着未撤销的 restrict 进入下一级')
})

test('restrict 只生效一部分后抛错：阻断，不进入 guard', () => {
  const host = makeHost([{ name: 'mcp__rea__set_comment' }], { restrictPartial: true })
  assert.throws(() => apply(host.ctx), /fail-closed/)
  assert.equal(host.guards.length, 0, '部分 restrict 无法回滚时不能降级')
})

test('guard 回退只挂载一部分后抛错：阻断，不留下可用 guard', () => {
  const host = makeHost([{ name: 'mcp__rea__set_comment' }], {
    restrictThrows: true,
    guardThrowsAfterRegister: true,
  })
  assert.throws(() => apply(host.ctx), /fail-closed/)
  assert.equal(host.guards.length, 1, '模拟残留 guard')
  assert.equal(
    host.guards[0]({ name: 'mcp__rea__set_comment' }),
    undefined,
    '残留 guard 必须被中和，不能继续生效',
  )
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

test('注册表门禁只认 REA 工具：DSH 内置工具不被模式误伤，新增 REA 工具仍被覆盖', () => {
  // 回归：DSH 内置只读工具 load_workspace_dependencies 命中 REA 的 ^load_ 模式，
  // 旧实现在已注册工具上复用 isGatedTool，导致主模式被拦、worker 被隐藏。
  assert.equal(isGatedRegisteredTool('load_workspace_dependencies'), false)
  assert.equal(isGatedRegisteredTool('mcp__rea__load_workspace_dependencies'), true, 'REA 命名空间内仍按 REA 规则判定')
  assert.equal(isGatedRegisteredTool('mcp__rea__capture_web_screenshot'), true, '新增 REA 工具应按前缀规则覆盖')
  assert.equal(isGatedRegisteredTool('set_comment'), true, '旧注册表裸名固定清单仍兼容')

  const registered = [
    { name: 'mcp__rea__set_comment' },
    { name: 'mcp__rea__capture_web_screenshot' },
    { name: 'load_workspace_dependencies' },
  ]
  const deny = gatedDenyList(registered.map((item) => item.name))
  assert.ok(deny.includes('mcp__rea__set_comment'))
  assert.ok(deny.includes('mcp__rea__capture_web_screenshot'), '发现的新增 REA 工具必须进入 deny')
  assert.equal(deny.includes('load_workspace_dependencies'), false, '内置工具不能被误伤')

  const host = makeHost(registered)
  assert.doesNotThrow(() => apply(host.ctx))
  assert.equal(host.restricted.length, 1, 'restrict 应成功并通过独立验证')
  assert.equal(host.restricted[0].deny.includes('load_workspace_dependencies'), false)
  assert.ok(host.restricted[0].deny.includes('mcp__rea__capture_web_screenshot'))
})
