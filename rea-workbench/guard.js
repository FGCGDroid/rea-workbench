/**
 * 主预设作用域内的门禁：用 `guard` 做顶层直呼拦截（ADR-0008）。
 * guard 不可用时降级到 `restrict`（写/系统工具对模型不可见），
 * 但必须先验证实际覆盖；验证/回滚失败直接阻断预设（fail-closed）。
 */

import {
  gatedDenyList,
  isGatedRegisteredTool,
  isGatedTool,
  readRegisteredToolNames,
} from './tool-policy.js'
import { setGateStatus } from './gate-status.js'

export const name = 'rea-tool-guard'

/** 硬依赖：没有 ctx.tools 就挂不上 guard。 */
export const inject = ['tools']

export const DENIAL_CODE = 'REA_TOOL_GATED'

function messageOf(error) {
  return error && error.message ? error.message : String(error)
}

function isOurDenial(denial) {
  return denial?.info?.code === DENIAL_CODE
    || String(denial?.reason ?? '').includes(`[${DENIAL_CODE}]`)
}

function probeExecution(name) {
  return {
    name,
    callId: 'rea-gate-probe',
    rootCallId: 'rea-gate-probe',
    arguments: {},
    signal: new AbortController().signal,
  }
}

function expectedFor(ctx) {
  try {
    return gatedDenyList(readRegisteredToolNames(ctx.tools))
  } catch {
    // 注册表读不到时仍按固定清单验证；新增工具会在调用时由 decide 的前缀规则覆盖。
    return gatedDenyList()
  }
}

/** 独立验证：对每个预期写/系统工具调用真实 checkGuards，不能只看 API 返回值。 */
export function verifyGuardCoverage(ctx, expected = expectedFor(ctx)) {
  if (typeof ctx.tools?.checkGuards !== 'function') {
    return { ok: false, reason: 'ctx.tools.checkGuards 不可用，无法验证 guard 是否生效' }
  }
  for (const toolName of expected) {
    try {
      const denial = ctx.tools.checkGuards(probeExecution(toolName))
      if (!isOurDenial(denial)) {
        return { ok: false, reason: `guard 未覆盖 ${toolName}` }
      }
    } catch (error) {
      return { ok: false, reason: `checkGuards(${toolName}) 失败：${messageOf(error)}` }
    }
  }
  return { ok: true, checked: expected.length }
}

/**
 * 挂载 guard 并独立验证覆盖。挂载调用抛错时先探测是否残留了本 guard：
 * 若有残留则中和（active=false）并标记 partial；调用方不得在 partial 时进入下一级。
 */
export function mountGuardLayer(ctx) {
  if (!ctx.tools) {
    return { ok: false, stage: 'mount', error: new Error('ctx.tools 缺失'), partial: true, rollbackFailed: false, expected: [] }
  }
  const expected = expectedFor(ctx)
  if (typeof ctx.tools.guard !== 'function') {
    return {
      ok: false, stage: 'mount', error: new Error('ctx.tools.guard 不可用'),
      partial: false, rollbackFailed: false, expected,
    }
  }

  let active = true
  const installed = (execution) => (active ? decide(execution) : undefined)
  const probe = expected[0] ?? 'mcp__rea__set_comment'
  let dispose
  try {
    dispose = ctx.tools.guard(installed)
  } catch (error) {
    // 无法拿到 disposer：检查是否已经留下本 guard；有残留就中和并标记 partial。
    let partial = true
    if (typeof ctx.tools.checkGuards === 'function') {
      try {
        partial = isOurDenial(ctx.tools.checkGuards(probeExecution(probe)))
      } catch {
        partial = true
      }
    }
    active = false
    return {
      ok: false, stage: 'mount', error, partial, rollbackFailed: partial,
      residualNeutralized: partial, expected,
    }
  }

  if (typeof dispose !== 'function') {
    active = false
    return {
      ok: false, stage: 'mount', error: new Error('ctx.tools.guard 未返回 disposer'),
      partial: true, rollbackFailed: true, residualNeutralized: true, expected,
    }
  }

  const verified = verifyGuardCoverage(ctx, expected)
  if (!verified.ok) {
    active = false
    let rollbackError = null
    try {
      dispose()
    } catch (error) {
      rollbackError = error
    }
    return {
      ok: false, stage: 'verify', error: new Error(verified.reason),
      partial: false, rollbackFailed: Boolean(rollbackError), rollbackError, expected,
    }
  }

  return { ok: true, dispose, expected, checked: verified.checked }
}

function verifyRestrictCoverage(ctx, beforeGated) {
  if (!beforeGated || beforeGated.length === 0) {
    return { ok: false, reason: '没有已注册的写/系统工具可用于独立验证 restrict' }
  }
  let after
  try {
    after = readRegisteredToolNames(ctx.tools)
  } catch (error) {
    return { ok: false, reason: `restrict 后读取工具清单失败：${messageOf(error)}` }
  }
  const remaining = after.filter(isGatedRegisteredTool).sort()
  if (remaining.length > 0) {
    return { ok: false, reason: `restrict 后仍可见写/系统工具：${remaining.slice(0, 8).join(', ')}` }
  }
  return { ok: true, checked: beforeGated.length }
}

/**
 * 挂载 restrict（先完整公共名，旧版拒绝未知名字时回退已注册集合），
 * 然后用真实的 getAll 验证写/系统工具确实不可见。
 * 验证失败先 dispose 再返回；抛错时探测是否部分生效，部分生效直接标记 partial。
 */
export function mountRestrictLayer(ctx) {
  if (!ctx.tools) {
    return {
      ok: false, stage: 'mount', error: new Error('ctx.tools 缺失'),
      partial: true, rollbackFailed: false,
    }
  }
  if (typeof ctx.tools.restrict !== 'function') {
    return {
      ok: false, stage: 'mount', error: new Error('ctx.tools.restrict 不可用'),
      partial: false, rollbackFailed: false,
    }
  }

  let before = null
  try {
    before = readRegisteredToolNames(ctx.tools)
  } catch {
    before = null
  }
  const beforeGated = before === null ? [] : before.filter(isGatedRegisteredTool).sort()
  const fullDeny = gatedDenyList(before ?? [])

  const attempt = (deny) => {
    try {
      return { dispose: ctx.tools.restrict({ deny }) }
    } catch (error) {
      let partial = before === null
      if (before !== null) {
        try {
          const after = readRegisteredToolNames(ctx.tools).filter(isGatedRegisteredTool)
          partial = after.length < beforeGated.length
            || beforeGated.some((name) => !after.includes(name))
        } catch {
          partial = true
        }
      }
      return { error, partial }
    }
  }

  let result = attempt(fullDeny)
  let usedDeny = fullDeny
  if (result.error && !result.partial && beforeGated.length > 0) {
    const fallback = attempt(beforeGated)
    if (!fallback.error) {
      ctx.logger?.warn?.('rea-tool-policy: 完整 deny 被拒绝，退回已注册门禁集合', result.error)
      result = fallback
      usedDeny = beforeGated
    } else if (fallback.partial) {
      result = fallback
    }
  }

  if (result.error) {
    return {
      ok: false, stage: 'mount', error: result.error,
      partial: Boolean(result.partial), rollbackFailed: Boolean(result.partial),
    }
  }
  if (typeof result.dispose !== 'function') {
    return {
      ok: false, stage: 'mount', error: new Error('ctx.tools.restrict 未返回 disposer'),
      partial: true, rollbackFailed: true,
    }
  }

  const verified = verifyRestrictCoverage(ctx, beforeGated)
  if (!verified.ok) {
    let rollbackError = null
    try {
      result.dispose()
    } catch (error) {
      rollbackError = error
    }
    return {
      ok: false, stage: 'verify', error: new Error(verified.reason),
      partial: false, rollbackFailed: Boolean(rollbackError), rollbackError,
    }
  }

  return { ok: true, dispose: result.dispose, deny: usedDeny, verified: verified.checked }
}

/**
 * 纯判定函数（可独立测试，不依赖 ctx）。
 * @param {{ name?: unknown, parent?: unknown }} execution
 * @returns {{ reason: string, info: { name: string, code: string } } | undefined}
 */
export function decide(execution) {
  const toolName = typeof execution?.name === 'string' ? execution.name : ''
  if (toolName === '') return undefined
  if (!isGatedTool(toolName)) return undefined

  // 嵌套调用 = 某个工具内部发起的（含 rea_workbench 的 invoke）→ 放行
  if (execution?.parent !== undefined) return undefined

  return {
    reason: `[${DENIAL_CODE}] 「${toolName}」是写操作或系统操作，不允许模型直接调用。`
      + '请改用 rea_workbench：先用 action=catalog 查参数，再用 action=invoke 并显式传 confirm:true；'
      + '写/系统动作还需要在界面上开启「创造模式」。',
    info: { name: toolName, code: DENIAL_CODE },
  }
}

export function apply(ctx) {
  ctx.effect(() => {
    if (!ctx.tools) {
      const reason = '缺少 ctx.tools，无法挂载门禁'
      setGateStatus('rea-tool-guard', { status: 'failed', mode: 'blocked', reason })
      throw new Error(`rea-tool-guard: ${reason}；已按 fail-closed 阻断预设`)
    }

    const guardResult = mountGuardLayer(ctx)
    if (guardResult.ok) {
      setGateStatus('rea-tool-guard', { status: 'ok', mode: 'guard', checked: guardResult.checked })
      ctx.logger?.info?.(
        'rea-tool-guard: 已挂载门禁并验证覆盖（顶层直呼 %d 个写/系统类工具被拒；工具内部调用放行）',
        guardResult.checked,
      )
      return guardResult.dispose
    }

    const guardError = messageOf(guardResult.error)
    if (guardResult.partial || guardResult.rollbackFailed) {
      const reason = `guard 失败且无法安全撤销/中和：${guardError}`
      setGateStatus('rea-tool-guard', {
        status: 'failed', mode: 'blocked',
        reason: guardResult.residualNeutralized ? `${reason}；残留 guard 已中和` : reason,
      })
      throw new Error(`rea-tool-guard: ${reason}；已按 fail-closed 阻断预设`, { cause: guardResult.error })
    }

    ctx.logger?.warn?.(
      'rea-tool-guard: guard 挂载/验证失败，降级为 restrict（写/系统工具对模型不可见；fail-closed）',
      guardResult.error,
    )
    const restrictResult = mountRestrictLayer(ctx)
    if (restrictResult.ok) {
      setGateStatus('rea-tool-guard', {
        status: 'degraded',
        mode: 'restrict',
        reason: `guard 失败：${guardError}；已降级 restrict（写/系统工具隐藏）`,
        checked: restrictResult.verified,
      })
      return restrictResult.dispose
    }

    const restrictError = messageOf(restrictResult.error)
    const reason = `guard 失败：${guardError}；restrict 失败：${restrictError}`
    setGateStatus('rea-tool-guard', { status: 'failed', mode: 'blocked', reason })
    throw new Error(
      `rea-tool-guard: guard 与 restrict 均失败；已按 fail-closed 阻断预设：${reason}`,
      { cause: restrictResult.error },
    )
  })
}

export default { name, inject, apply }
