/**
 * 主预设门禁（guard）测试。
 *
 * 这是 P-01 的闭环验证：必须同时证明
 *   1. 模型直呼写/系统类工具会被拒（安全目标）
 *   2. 工具内部的嵌套调用不被误伤（可用性目标 —— rea_workbench 的合法写通路）
 *
 * 判定依据来自 `ToolExecution` 契约的 `name` 与 `parent` 字段。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { DENIAL_CODE, apply, decide, inject, name } from '../guard.js'
import { GATED_TOOL_NAMES } from '../tool-policy.js'

const gateHome = mkdtempSync(join(tmpdir(), 'rea-guard-test-'))
process.env.DSH_HOME = gateHome
process.on('exit', () => {
  try { rmSync(gateHome, { recursive: true, force: true }) } catch { /* ignore */ }
})

const makeHost = (options = {}) => {
  const guards = []
  const restricted = []
  const disposers = []
  const logs = []
  const definitions = options.definitions ?? [
    { name: 'mcp__rea__set_comment' },
    { name: 'mcp__rea__read_bytes' },
    { name: 'mcp__rea__close_binary' },
    { name: 'load_workspace_dependencies' },
  ]
  const known = new Set(definitions.map((definition) => definition.name))
  const visible = new Set(known)
  const ctx = {
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') disposers.push(disposer)
      return disposer
    },
    logger: {
      info: (...args) => logs.push(['info', ...args]),
      warn: (...args) => logs.push(['warn', ...args]),
      error() {},
    },
    tools: options.noTools
      ? undefined
      : {
        getAll() { return [...visible].map((toolName) => ({ name: toolName })) },
        definitions() { return [...visible].map((toolName) => ({ name: toolName })) },
        checkGuards(execution) {
          if (options.checkGuardsThrows) throw new Error('checkGuards unavailable')
          if (options.guardIneffective) return undefined
          for (const guard of guards) {
            const denial = guard(execution)
            if (denial) return denial
          }
          return undefined
        },
        guard(guard) {
          if (options.guardThrows) throw new Error('guard unavailable')
          guards.push(guard)
          if (options.guardThrowsAfterRegister) throw new Error('guard partial mount')
          return () => {
            if (options.guardDisposeThrows) throw new Error('guard dispose failed')
            const index = guards.indexOf(guard)
            if (index !== -1) guards.splice(index, 1)
          }
        },
        restrict(filter) {
          if (options.restrictThrows) throw new Error('restrict unavailable')
          if (options.rejectUnknown && filter.deny.some((name) => !known.has(name))) {
            throw new Error('unknown tool in deny')
          }
          if (options.restrictPartial) {
            const hit = filter.deny.find((name) => visible.has(name))
            if (hit) visible.delete(hit)
            throw new Error('restrict partial mount')
          }
          restricted.push(filter)
          if (!options.restrictIneffective) {
            for (const name of filter.deny) visible.delete(name)
          }
          return () => {
            if (options.restrictDisposeThrows) throw new Error('restrict dispose failed')
            const index = restricted.indexOf(filter)
            if (index !== -1) restricted.splice(index, 1)
            if (!options.restrictIneffective) {
              for (const name of filter.deny) visible.add(name)
            }
          }
        },
      },
  }
  return { ctx, guards, restricted, disposers, logs }
}

// ── 纯判定 ────────────────────────────────────────────────

test('元数据：名称与 tools 硬依赖', () => {
  assert.equal(name, 'rea-tool-guard')
  assert.deepEqual(inject, ['tools'])
  assert.equal(DENIAL_CODE, 'REA_TOOL_GATED')
})

test('decide：顶层直呼门禁工具 → 拒绝，且给出可操作指引', () => {
  const gated = GATED_TOOL_NAMES[0]
  const denial = decide({ name: gated })

  assert.ok(denial, `${gated} 应被拒绝`)
  assert.equal(denial.info.code, DENIAL_CODE)
  assert.equal(denial.info.name, gated)
  assert.match(denial.reason, new RegExp(`\\[${DENIAL_CODE}\\]`), '可见的拒绝原因必须带错误码')
  assert.match(denial.reason, /rea_workbench/, '必须告诉模型正确的调用方式')
  assert.match(denial.reason, /confirm/)
  assert.match(denial.reason, /创造模式/)
})

test('decide：嵌套调用（parent 存在）→ 放行', () => {
  const gated = GATED_TOOL_NAMES[0]
  // parent 是 ToolExecutionToken；只要不是 undefined，就表示"某个工具内部发起的"
  assert.equal(decide({ name: gated, parent: Symbol('token') }), undefined)
  assert.equal(decide({ name: gated, parent: {} }), undefined)
})

test('decide：非门禁工具一律放行', () => {
  for (const toolName of ['string_list', 'list_procedures', 'decompile_function', 'rea_workbench']) {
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

test('decide：所有门禁工具都被覆盖', () => {
  for (const gated of GATED_TOOL_NAMES) {
    assert.ok(decide({ name: gated }), `${gated} 必须被拦`)
  }
})

test('decide：真实公共名 mcp__rea__* 顶层直呼同样被拒', () => {
  // 回归：ctx.tools 实际注册的是带 mcp__rea__ 前缀的公共名；旧实现只认裸名，
  // 导致 E2E 直呼 mcp__rea__set_bookmark 到达后端而不是返回 REA_TOOL_GATED。
  for (const raw of GATED_TOOL_NAMES) {
    const publicName = `mcp__rea__${raw}`
    const denial = decide({ name: publicName })
    assert.ok(denial, `${publicName} 必须被拦`)
    assert.equal(denial.info.code, DENIAL_CODE)
    assert.equal(denial.info.name, publicName, '拒绝信息应保留真实公共名，便于模型改正')
    assert.match(denial.reason, new RegExp(`\\[${DENIAL_CODE}\\]`), '公共名的可见拒绝原因也要带错误码')
    assert.ok(denial.reason.includes(publicName), '可见拒绝原因应使用真实注册的公共名')
  }
})

test('decide：带公共前缀的只读/清理工具仍放行，嵌套调用也放行', () => {
  for (const raw of ['read_bytes', 'list_procedures', 'rea_workbench', 'close_binary', 'close_frida_session', 'gdb_session_status']) {
    const publicName = `mcp__rea__${raw}`
    assert.equal(decide({ name: publicName }), undefined, `${publicName} 不该被拦`)
  }
  assert.equal(decide({ name: 'mcp__rea__set_bookmark', parent: Symbol('nested') }), undefined)
})

// ── 插件挂载 ──────────────────────────────────────────────

test('apply：注册一个 guard，并可通过 disposer 撤销', () => {
  const host = makeHost()
  apply(host.ctx)

  assert.equal(host.guards.length, 1)
  assert.equal(host.disposers.length, 1)

  host.disposers[0]()
  assert.equal(host.guards.length, 0, 'disposer 应能撤销门禁')
})

test('apply 注册的 guard：经它判定与 decide 一致', () => {
  const host = makeHost()
  apply(host.ctx)
  const guard = host.guards[0]

  const gated = GATED_TOOL_NAMES[0]
  assert.ok(guard({ name: gated }), '顶层应被拒')
  assert.equal(guard({ name: gated, parent: Symbol('t') }), undefined, '嵌套应放行')
  assert.equal(guard({ name: 'list_procedures' }), undefined)
})

test('apply：guard 挂载失败时降级到 restrict，写/系统工具不可见（fail-closed）', () => {
  const host = makeHost({ guardThrows: true })
  assert.doesNotThrow(() => apply(host.ctx))
  assert.equal(host.guards.length, 0, 'guard 不应被记为挂载成功')
  assert.equal(host.restricted.length, 1, '应通过 restrict 隐藏写/系统工具')
  const { deny } = host.restricted[0]
  assert.ok(deny.includes('mcp__rea__set_comment'))
  assert.ok(deny.includes('mcp__rea__install_adb_package'))
  assert.equal(deny.includes('mcp__rea__read_bytes'), false, '只读工具不应被误伤')
  assert.equal(deny.includes('mcp__rea__close_binary'), false, '清理工具不应被误伤')
  assert.equal(deny.includes('load_workspace_dependencies'), false, 'DSH 内置工具不应被 REA 模式误伤')
  const warned = host.logs.filter(([level]) => level === 'warn')
  assert.equal(warned.length, 1)
  assert.match(String(warned[0][1]), /降级为 restrict/)
  assert.match(String(warned[0][1]), /fail-closed/)
})

test('apply：旧版 restrict 拒绝未知名字时，退回已注册门禁集合', () => {
  const host = makeHost({ guardThrows: true, rejectUnknown: true })
  assert.doesNotThrow(() => apply(host.ctx))
  assert.equal(host.restricted.length, 1)
  assert.deepEqual(host.restricted[0].deny, ['mcp__rea__set_comment'])
  const warned = host.logs.filter(([level]) => level === 'warn')
  assert.ok(warned.length >= 1, '回退应留下 warn')
})

test('apply：guard 与 restrict 都失败时阻断预设（fail-closed）', () => {
  const host = makeHost({ guardThrows: true, restrictThrows: true })
  assert.throws(() => apply(host.ctx), /fail-closed/, '不能静默放行')
})

test('apply：guard 挂载成功但独立验证失败 → 撤销后降级 restrict', () => {
  const host = makeHost({ guardIneffective: true })
  assert.doesNotThrow(() => apply(host.ctx))
  assert.equal(host.guards.length, 0, '验证失败后 guard 必须被撤销')
  assert.equal(host.restricted.length, 1, '应降级到 restrict')
  assert.equal(host.restricted[0].deny.includes('mcp__rea__set_comment'), true)
})

test('apply：guard 验证失败且撤销失败 → 阻断，不进入 restrict', () => {
  const host = makeHost({ guardIneffective: true, guardDisposeThrows: true })
  assert.throws(() => apply(host.ctx), /fail-closed/)
  assert.equal(host.restricted.length, 0, '不能带着未撤销的 guard 进入下一级')
})

test('apply：guard 只挂载了一部分就抛错 → 阻断，不进入 restrict', () => {
  const host = makeHost({ guardThrowsAfterRegister: true })
  assert.throws(() => apply(host.ctx), /fail-closed/)
  assert.equal(host.restricted.length, 0)
  assert.equal(host.guards.length, 1, '模拟残留 guard')
  assert.equal(
    host.guards[0]({ name: 'mcp__rea__set_comment' }),
    undefined,
    '没有 disposer 时残留 guard 必须被中和，不能在下一级继续生效',
  )
})

test('apply：restrict 回退只生效一部分后抛错 → 阻断，不留残留状态', () => {
  const host = makeHost({ guardThrows: true, restrictPartial: true })
  assert.throws(() => apply(host.ctx), /fail-closed/)
  assert.equal(host.restricted.length, 0, '部分 restrict 不应被记为成功')
})

test('apply：restrict 回退验证失败 → 撤销 restrict 并阻断预设', () => {
  const host = makeHost({ guardThrows: true, restrictIneffective: true })
  assert.throws(() => apply(host.ctx), /fail-closed/)
  assert.equal(host.restricted.length, 0, '验证失败的 restrict 必须被撤销')
})

test('apply：ctx.tools 缺失时阻断预设（fail-closed）', () => {
  const host = makeHost({ noTools: true })
  assert.throws(() => apply(host.ctx), /fail-closed/)
  assert.equal(host.guards.length, 0)
})

test('apply：成功时打一条含数量的 info 日志', () => {
  const host = makeHost()
  apply(host.ctx)
  const info = host.logs.filter(([level]) => level === 'info')
  assert.equal(info.length, 1)
  assert.equal(info[0].includes(GATED_TOOL_NAMES.length), true, '日志应带上门禁工具数量')
})
