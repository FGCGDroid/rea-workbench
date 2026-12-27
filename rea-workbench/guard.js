/**
 * 主预设作用域内的门禁：用 `guard` 拦截写/系统类 REA 工具。
 *
 * 安全边界（DSH 0.4.0-rc.1 实测契约）：
 *   · `guard(guard)` 把守卫挂进**调用方作用域**的 guard 层；
 *   · `checkGuards(exec)` 只检查 global 层 + `exec.agent` 的作用域链，
 *     所以没有真实 Agent 时无法验证预设作用域里的守卫是否生效；
 *   · `restrict({deny})` 按 `scopeOf(this.ctx)` 挂到调用方作用域，
 *     但 `getAll()` 不传 scope 时读的是 unscoped 视图，必须用
 *     `getAll(agent)` / `getRegistration(name, agent)` 才能验证权限收紧；
 *   · MCP 工具可能晚于预设挂载才注册，因此验证要在 `agent/created`
 *     与 `tools/change` 时按真实 Agent 作用域执行。
 *
 * 父调用：DSH 的 `ToolExecution.parent` 只说明存在嵌套，不证明来源可信
 * （PTC run_code 会给任意子调用加 parent）。所以本门禁**不再按 parent 放行**：
 * 只要经过工具派发管线，写/系统类 REA 工具一律拒绝。`rea_workbench` 的
 * 合法写通路是它直接拿 definition 调 `execute()`，不经过派发，由工作台
 * 自己的创造模式/授权门禁负责，不受本守卫影响。
 */

import {
  gatedDenyList,
  isGatedRegisteredTool,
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

function probeExecution(name, agent) {
  const execution = {
    name,
    callId: 'rea-gate-probe',
    rootCallId: 'rea-gate-probe',
    arguments: {},
    signal: new AbortController().signal,
  }
  if (agent !== undefined) execution.agent = agent
  return execution
}

function namesForScope(ctx, scope) {
  try {
    return readRegisteredToolNames(ctx.tools, scope)
  } catch {
    return null
  }
}

/** 预期门禁清单：固定清单 + 该作用域当前可见的写/系统类 REA 工具（含新增工具）。 */
export function expectedFor(ctx, agent) {
  return gatedDenyList(namesForScope(ctx, agent) ?? [])
}

/**
 * 独立验证 guard：必须带真实 Agent scope。
 * DSH 的 checkGuards 用 `exec.agent` 解析继承的 guard 层；没有 agent 时
 * 预设作用域注册的 guard 根本不在检查链里（只有 global 层）。
 */
export function verifyGuardCoverage(ctx, expected = expectedFor(ctx), agent) {
  if (agent === undefined) {
    return { ok: false, reason: '缺少真实 agent scope，无法独立验证 guard（checkGuards 按 exec.agent 解析守卫层）' }
  }
  if (typeof ctx.tools?.checkGuards !== 'function') {
    return { ok: false, reason: 'ctx.tools.checkGuards 不可用，无法验证 guard 是否生效' }
  }
  for (const toolName of expected) {
    try {
      const denial = ctx.tools.checkGuards(probeExecution(toolName, agent))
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
 * 独立验证 restrict：在真实 Agent 作用域里确认写/系统类 REA 工具不可见。
 * 用 unscoped 视图确定“本应可见”的门禁工具集合，再用 agent 视图 +
 * 逐名 getRegistration 验证权限确实收紧。当前没有已注册门禁工具时返回 pending。
 */
export function verifyRestrictCoverage(ctx, agent) {
  if (agent === undefined) {
    return { ok: false, reason: '缺少真实 agent scope，无法独立验证 restrict' }
  }
  let all
  try {
    all = readRegisteredToolNames(ctx.tools)
  } catch (error) {
    return { ok: false, reason: `读取 unscoped 工具清单失败：${messageOf(error)}` }
  }
  const registeredGated = all.filter(isGatedRegisteredTool).sort()
  if (registeredGated.length === 0) {
    return { ok: true, pending: true, checked: 0, reason: '当前没有已注册的 REA 门禁工具，等待注册表变化后验证' }
  }
  let visible
  try {
    visible = readRegisteredToolNames(ctx.tools, agent)
  } catch (error) {
    return { ok: false, reason: `读取 agent 工具清单失败：${messageOf(error)}` }
  }
  const remaining = visible.filter(isGatedRegisteredTool).sort()
  if (remaining.length > 0) {
    return { ok: false, reason: `restrict 后 agent 仍可见写/系统工具：${remaining.slice(0, 8).join(', ')}` }
  }
  if (typeof ctx.tools?.getRegistration !== 'function') {
    return { ok: false, reason: 'ctx.tools.getRegistration 不可用，无法逐名验证 restrict' }
  }
  for (const toolName of registeredGated) {
    try {
      if (ctx.tools.getRegistration(toolName, agent) !== undefined) {
        return { ok: false, reason: `restrict 后 getRegistration(${toolName}, agent) 仍可见` }
      }
    } catch (error) {
      return { ok: false, reason: `getRegistration(${toolName}, agent) 失败：${messageOf(error)}` }
    }
  }
  return { ok: true, checked: registeredGated.length }
}

/**
 * 挂载 guard。`options.agent` 存在时立即做独立验证；不存在时只挂载并等待
 * 真实 Agent 创建后再验证（apply 阶段无法验证预设作用域的 guard）。
 * 挂载调用抛错时先中和本 guard（active=false）；有 agent 时探测是否残留。
 */
export function mountGuardLayer(ctx, options = {}) {
  if (!ctx.tools) {
    return { ok: false, stage: 'mount', error: new Error('ctx.tools 缺失'), partial: true, rollbackFailed: false, expected: [] }
  }
  const expected = options.expected ?? expectedFor(ctx, options.agent)
  if (typeof ctx.tools.guard !== 'function') {
    return {
      ok: false, stage: 'mount', error: new Error('ctx.tools.guard 不可用'),
      partial: false, rollbackFailed: false, expected,
    }
  }

  let active = true
  const neutralize = () => { active = false }
  const installed = (execution) => (active ? decide(execution) : undefined)
  const probe = expected[0] ?? 'mcp__rea__set_comment'
  let dispose
  try {
    dispose = ctx.tools.guard(installed)
  } catch (error) {
    // 无法拿到 disposer：中和包装器；有 agent 时进一步探测是否残留了本 guard。
    let partial = true
    if (options.agent !== undefined && typeof ctx.tools.checkGuards === 'function') {
      try {
        partial = isOurDenial(ctx.tools.checkGuards(probeExecution(probe, options.agent)))
      } catch {
        partial = true
      }
    }
    neutralize()
    return {
      ok: false, stage: 'mount', error, partial, rollbackFailed: partial,
      residualNeutralized: true, expected,
    }
  }

  if (typeof dispose !== 'function') {
    neutralize()
    return {
      ok: false, stage: 'mount', error: new Error('ctx.tools.guard 未返回 disposer'),
      partial: true, rollbackFailed: true, residualNeutralized: true, expected,
    }
  }

  if (options.agent === undefined) {
    return {
      ok: true, dispose, neutralize, expected,
      verified: false, pending: true, checked: null,
    }
  }

  const verified = verifyGuardCoverage(ctx, expected, options.agent)
  if (!verified.ok) {
    neutralize()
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

  return {
    ok: true, dispose, neutralize, expected,
    verified: true, pending: false, checked: verified.checked,
  }
}

/**
 * 挂一条 restrict deny。返回 disposer；调用抛错时无法确认是否部分生效，
 * 标记 partial=rollbackFailed=true，调用方必须阻断而不是继续放行。
 */
export function mountRestrictDeny(ctx, deny) {
  if (!ctx.tools || typeof ctx.tools.restrict !== 'function') {
    return { ok: false, error: new Error('ctx.tools.restrict 不可用'), partial: false }
  }
  if (!Array.isArray(deny) || deny.length === 0) {
    return { ok: false, error: new Error('restrict deny 清单为空，拒绝下发空过滤器'), partial: false }
  }
  try {
    const dispose = ctx.tools.restrict({ deny })
    if (typeof dispose !== 'function') {
      return { ok: false, error: new Error('ctx.tools.restrict 未返回 disposer'), partial: true }
    }
    return { ok: true, dispose, deny }
  } catch (error) {
    return { ok: false, error, partial: true }
  }
}

/**
 * 挂载 restrict（完整 deny 清单：固定清单 + 当前已注册的写/系统类 REA 工具）。
 * `options.agent` 存在时立即用 agent 作用域验证；不存在时等待真实 Agent。
 */
export function mountRestrictLayer(ctx, options = {}) {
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

  const deny = gatedDenyList(namesForScope(ctx, undefined) ?? [])
  const mounted = mountRestrictDeny(ctx, deny)
  if (!mounted.ok) {
    return {
      ok: false, stage: 'mount', error: mounted.error,
      partial: Boolean(mounted.partial), rollbackFailed: Boolean(mounted.partial), deny,
    }
  }

  if (options.agent === undefined) {
    return {
      ok: true, dispose: mounted.dispose, deny,
      verified: false, pending: true, checked: null,
    }
  }

  const verified = verifyRestrictCoverage(ctx, options.agent)
  if (!verified.ok) {
    let rollbackError = null
    try {
      mounted.dispose()
    } catch (error) {
      rollbackError = error
    }
    return {
      ok: false, stage: 'verify', error: new Error(verified.reason),
      partial: false, rollbackFailed: Boolean(rollbackError), rollbackError, deny,
    }
  }

  return {
    ok: true, dispose: mounted.dispose, deny,
    verified: true, pending: Boolean(verified.pending), checked: verified.checked,
  }
}

/**
 * 纯判定函数（可独立测试，不依赖 ctx）。
 * 不再按 parent 放行：嵌套令牌只证明“存在父调用”，可能是任意工具（如 PTC）
 * 产生的，不能作为可信来源。只读/清理工具始终放行。
 * @param {{ name?: unknown, parent?: unknown }} execution
 * @returns {{ reason: string, info: { name: string, code: string } } | undefined}
 */
export function decide(execution) {
  const toolName = typeof execution?.name === 'string' ? execution.name : ''
  if (toolName === '') return undefined
  // 派发层拿到的是真实注册名：只对 REA 命名空间（mcp__rea__*）与固定清单生效，
  // 不能用 REA 的裸名前缀模式误伤 DSH 内置工具（如 load_workspace_dependencies）。
  if (!isGatedRegisteredTool(toolName)) return undefined

  return {
    reason: `[${DENIAL_CODE}] 「${toolName}」是写操作或系统操作，不允许经工具派发管线直接调用（包括嵌套/并发调用）。`
      + '请改用 rea_workbench：先用 action=catalog 查参数，再用 action=invoke 并显式传 confirm:true；'
      + '写/系统动作还需要在界面上开启「创造模式」。',
    info: { name: toolName, code: DENIAL_CODE },
  }
}

/**
 * 安装一道「挂载 → 真实 Agent 验证 → 必要时事务式降级」的门禁。
 * 主预设用 primary='guard'，叶子角色用 primary='restrict'。
 *
 * 返回清理函数（供 ctx.effect 使用）。挂载失败会写 failed 状态并抛错阻断预设；
 * 验证失败会写 failed 状态并抛错阻断该 Agent 创建。
 */
export function installGate(ctx, options) {
  const gate = options?.gate
  const primary = options?.primary
  const presetId = typeof options?.presetId === 'string' && options.presetId !== '' ? options.presetId : null
  if (gate !== 'rea-tool-guard' && gate !== 'rea-tool-policy') throw new Error('installGate: 未知门禁名')
  if (primary !== 'guard' && primary !== 'restrict') throw new Error('installGate: 未知主模式')

  if (!ctx.tools) {
    const reason = '缺少 ctx.tools，无法挂载门禁'
    setGateStatus(gate, { status: 'failed', mode: 'blocked', reason })
    throw new Error(`${gate}: ${reason}；已按 fail-closed 阻断预设`)
  }
  if (typeof ctx.on !== 'function') {
    const reason = '当前 DSH 不提供事件订阅（ctx.on），无法在真实 Agent 作用域验证门禁'
    setGateStatus(gate, { status: 'failed', mode: 'blocked', reason })
    throw new Error(`${gate}: ${reason}；已按 fail-closed 阻断预设`)
  }

  const state = {
    mode: primary,
    disposeGuard: null,
    neutralizeGuard: null,
    restrictDisposers: [],
    deny: new Set(),
    knownAgents: new Set(),
    verifiedAgents: new Set(),
    checked: 0,
    pendingReason: null,
    degradedReason: null,
    fallbackReason: null,
    failure: null,
    busy: false,
    lastPayload: null,
  }

  const publish = () => {
    let payload
    if (state.failure) {
      payload = { status: 'failed', mode: 'blocked', reason: state.failure }
    } else if (state.knownAgents.size === 0) {
      payload = {
        status: 'pending', mode: state.mode,
        reason: `已挂载 ${state.mode}；等待真实 Agent 创建后进行独立验证`,
      }
    } else if (state.verifiedAgents.size < state.knownAgents.size) {
      const reason = state.mode === primary
        ? (state.pendingReason ?? `已挂载 ${state.mode}；等待 REA 工具注册/重新验证`)
        : `${state.degradedReason ?? `已降级 ${state.mode}`}；等待工具注册/重新验证`
      payload = { status: 'pending', mode: state.mode, reason }
    } else if (state.mode === primary) {
      payload = { status: 'ok', mode: state.mode, checked: state.checked }
    } else {
      payload = {
        status: 'degraded', mode: state.mode, checked: state.checked,
        reason: state.degradedReason ?? `已降级 ${state.mode}`,
      }
    }
    const key = JSON.stringify(payload)
    if (key === state.lastPayload) return
    state.lastPayload = key
    setGateStatus(gate, payload)
  }

  const fail = (reason) => {
    state.failure = reason
    state.verifiedAgents.clear()
    state.checked = 0
    publish()
    return 'failed'
  }

  const addRestrict = (deny) => {
    const mounted = mountRestrictDeny(ctx, deny)
    if (!mounted.ok) return mounted
    state.restrictDisposers.push(mounted.dispose)
    for (const toolName of deny) state.deny.add(toolName)
    return mounted
  }

  const neededDeny = () => {
    const needed = new Set(gatedDenyList(namesForScope(ctx, undefined) ?? []))
    for (const agent of state.knownAgents) {
      for (const toolName of expectedFor(ctx, agent)) needed.add(toolName)
    }
    return needed
  }

  const ensureRestrictDeny = () => {
    const needed = neededDeny()
    const missing = [...needed].filter((toolName) => !state.deny.has(toolName))
    if (missing.length === 0) return null
    const mounted = addRestrict(missing)
    return mounted.ok ? null : mounted.error
  }

  const removeGuard = () => {
    if (state.neutralizeGuard) state.neutralizeGuard()
    const dispose = state.disposeGuard
    state.disposeGuard = null
    state.neutralizeGuard = null
    if (typeof dispose === 'function') dispose()
  }

  const removeRestricts = () => {
    const disposers = state.restrictDisposers
    state.restrictDisposers = []
    state.deny = new Set()
    let firstError = null
    for (const dispose of disposers) {
      try {
        dispose()
      } catch (error) {
        if (firstError === null) firstError = error
      }
    }
    if (firstError !== null) throw firstError
  }

  const switchToRestrict = (reason) => {
    try {
      removeGuard()
    } catch (error) {
      return fail(`${reason}；无法撤销已挂载的 guard：${messageOf(error)}`)
    }
    state.mode = 'restrict'
    state.verifiedAgents.clear()
    state.checked = 0
    state.fallbackReason = reason
    const needed = neededDeny()
    const mounted = addRestrict([...needed].sort())
    if (!mounted.ok) {
      return fail(`${reason}；restrict 挂载失败：${messageOf(mounted.error)}`)
    }
    state.degradedReason = `${reason}；已降级 restrict（直接调用被隐藏，工作台确认通道保留）`
    return verifyRestrictAll(false)
  }

  const switchToGuard = (reason) => {
    try {
      removeRestricts()
    } catch (error) {
      return fail(`${reason}；无法撤销已挂载的 restrict：${messageOf(error)}`)
    }
    const mounted = mountGuardLayer(ctx)
    if (!mounted.ok) {
      return fail(`${reason}；guard 挂载失败：${messageOf(mounted.error)}`)
    }
    state.mode = 'guard'
    state.disposeGuard = mounted.dispose
    state.neutralizeGuard = mounted.neutralize
    state.verifiedAgents.clear()
    state.checked = 0
    state.fallbackReason = reason
    state.degradedReason = `${reason}；已降级 guard（顶层调用仍被拦截）`
    return verifyGuardAll(false)
  }

  function verifyGuardAll(allowSwitch) {
    if (state.knownAgents.size === 0) {
      state.verifiedAgents.clear()
      publish()
      return 'pending'
    }
    const verified = new Set()
    let checked = 0
    let errorText = null
    for (const agent of state.knownAgents) {
      const result = verifyGuardCoverage(ctx, expectedFor(ctx, agent), agent)
      if (!result.ok) {
        errorText = result.reason
        break
      }
      verified.add(agent)
      checked = Math.max(checked, result.checked)
    }
    if (errorText === null) {
      state.verifiedAgents = verified
      state.checked = checked
      state.pendingReason = null
      publish()
      return 'verified'
    }
    state.verifiedAgents.clear()
    state.checked = 0
    const reason = state.mode !== primary && state.fallbackReason
      ? `${state.fallbackReason}；guard 验证失败：${errorText}`
      : `guard 验证失败：${errorText}`
    return allowSwitch ? switchToRestrict(reason) : fail(reason)
  }

  function verifyRestrictAll(allowSwitch) {
    if (state.knownAgents.size === 0) {
      state.verifiedAgents.clear()
      publish()
      return 'pending'
    }
    let updateError = null
    try {
      updateError = ensureRestrictDeny()
    } catch (error) {
      updateError = error
    }
    if (updateError !== null) {
      state.verifiedAgents.clear()
      state.checked = 0
      const reason = `restrict 更新失败：${messageOf(updateError)}`
      return allowSwitch ? switchToGuard(reason) : fail(state.fallbackReason ? `${state.fallbackReason}；${reason}` : reason)
    }
    const verified = new Set()
    let pending = false
    let checked = 0
    let errorText = null
    for (const agent of state.knownAgents) {
      const result = verifyRestrictCoverage(ctx, agent)
      if (!result.ok) {
        errorText = result.reason
        break
      }
      if (result.pending) {
        pending = true
        continue
      }
      verified.add(agent)
      checked = Math.max(checked, result.checked)
    }
    if (errorText !== null) {
      state.verifiedAgents.clear()
      state.checked = 0
      const reason = state.mode !== primary && state.fallbackReason
        ? `${state.fallbackReason}；restrict 验证失败：${errorText}`
        : `restrict 验证失败：${errorText}`
      return allowSwitch ? switchToGuard(reason) : fail(reason)
    }
    if (pending) {
      state.verifiedAgents.clear()
      state.checked = 0
      state.pendingReason = '已挂载 restrict；等待 REA 工具注册后进行独立验证'
      publish()
      return 'pending'
    }
    state.verifiedAgents = verified
    state.checked = checked
    state.pendingReason = null
    publish()
    return 'verified'
  }

  const verifyCurrent = (allowSwitch) => (
    state.mode === 'guard' ? verifyGuardAll(allowSwitch) : verifyRestrictAll(allowSwitch)
  )

  // 首次挂载：不在这里做 checkGuards/getAll 验证（真实 DSH 下没有 agent 且 MCP 工具可能尚未注册）。
  if (primary === 'guard') {
    const mounted = mountGuardLayer(ctx)
    if (!mounted.ok) {
      const reason = `guard 挂载失败：${messageOf(mounted.error)}`
      setGateStatus(gate, { status: 'failed', mode: 'blocked', reason })
      throw new Error(`${gate}: ${reason}；已按 fail-closed 阻断预设`)
    }
    state.disposeGuard = mounted.dispose
    state.neutralizeGuard = mounted.neutralize
  } else {
    const mounted = mountRestrictLayer(ctx)
    if (!mounted.ok) {
      const reason = `restrict 挂载失败：${messageOf(mounted.error)}`
      setGateStatus(gate, { status: 'failed', mode: 'blocked', reason })
      throw new Error(`${gate}: ${reason}；已按 fail-closed 阻断预设`)
    }
    state.restrictDisposers.push(mounted.dispose)
    state.deny = new Set(mounted.deny)
  }

  const onAgentCreated = (payload) => {
    const agent = payload && payload.agent
    if (!agent) return
    state.knownAgents.add(agent)
    if (state.failure) {
      publish()
      throw new Error(`${gate}: ${state.failure}；已按 fail-closed 阻断该 Agent`)
    }
    if (state.busy) {
      publish()
      return
    }
    state.busy = true
    let result
    try {
      result = verifyCurrent(true)
    } catch (error) {
      if (!state.failure) state.failure = `Agent 验证异常：${messageOf(error)}`
      state.busy = false
      publish()
      throw new Error(`${gate}: ${state.failure}`, { cause: error })
    }
    state.busy = false
    publish()
    if (result === 'failed') {
      throw new Error(`${gate}: ${state.failure ?? '门禁验证失败'}；已按 fail-closed 阻断该 Agent`)
    }
  }

  const onAgentDisposed = (payload) => {
    const agent = payload && payload.agent
    if (!agent) return
    if (state.knownAgents.delete(agent)) {
      state.verifiedAgents.delete(agent)
      publish()
    }
  }

  /**
   * DSH 新建会话时可能先用默认预设创建 Agent，之后在 UI 选择「逆向分析模式」
   * 只触发 agent-preset/selected 并重新绑定 scope，不会再发 agent/created。
   * recompose 绑定后会发 tools/change。这里按当前 live Agent 的 composed preset
   * 发现/清理属于本预设的 Agent（presetId 由插件入口声明）。
   */
  const syncAgentsFromRegistry = () => {
    if (presetId === null || typeof ctx.get !== 'function') return
    let presets = null
    let agents = null
    try {
      const service = ctx.get('agents')
      if (!service || typeof service.list !== 'function') return
      agents = service.list()
      presets = ctx.get('agentPresets')
    } catch { return }
    if (!Array.isArray(agents)) return
    if (!presets || typeof presets.composedPreset !== 'function') return
    const resolved = new Map()
    for (const agent of agents) {
      try {
        resolved.set(agent, presets.composedPreset(agent.ctx))
      } catch { /* unknown membership: keep existing decision */ }
    }
    for (const [agent, composed] of resolved) {
      if (composed === presetId) state.knownAgents.add(agent)
    }
    for (const agent of [...state.knownAgents]) {
      if (resolved.has(agent) && resolved.get(agent) !== presetId) {
        state.knownAgents.delete(agent)
        state.verifiedAgents.delete(agent)
      }
    }
  }

  const onToolsChange = () => {
    syncAgentsFromRegistry()
    if (state.busy) return
    if (state.failure) {
      publish()
      return
    }
    if (state.knownAgents.size === 0) {
      publish()
      return
    }
    state.busy = true
    try {
      verifyCurrent(true)
    } catch (error) {
      if (!state.failure) state.failure = `tools/change 复验异常：${messageOf(error)}`
    } finally {
      state.busy = false
    }
    publish()
  }

  const onPresetSelected = (sessionId, selectedPreset) => {
    let agent = null
    try {
      const service = ctx.get?.('agents')
      if (service && typeof service.get === 'function') agent = service.get(sessionId) ?? null
      if (agent === null && service && typeof service.list === 'function') {
        agent = service.list().find((item) => item.id === sessionId) ?? null
      }
    } catch { agent = null }
    if (agent === null) return
    if (selectedPreset !== presetId) {
      if (state.knownAgents.delete(agent)) {
        state.verifiedAgents.delete(agent)
        publish()
      }
      return
    }
    state.knownAgents.add(agent)
    if (state.busy) {
      publish()
      return
    }
    if (state.failure) {
      publish()
      throw new Error(`${gate}: ${state.failure}；已按 fail-closed 阻断该 Agent`)
    }
    state.busy = true
    let result
    try {
      result = verifyCurrent(true)
    } catch (error) {
      if (!state.failure) state.failure = `Agent 预设切换验证异常：${messageOf(error)}`
      state.busy = false
      publish()
      throw new Error(`${gate}: ${state.failure}`, { cause: error })
    }
    state.busy = false
    publish()
    if (result === 'failed') {
      throw new Error(`${gate}: ${state.failure ?? '门禁验证失败'}；已按 fail-closed 阻断该 Agent`)
    }
  }

  const offCreated = ctx.on('agent/created', onAgentCreated)
  const offDisposed = ctx.on('agent/disposed', onAgentDisposed)
  const offChange = ctx.on('tools/change', onToolsChange, { global: true })
  const offSelected = ctx.on('agent-preset/selected', onPresetSelected, { global: true })

  publish()

  return () => {
    try { if (typeof offCreated === 'function') offCreated() } catch { /* ignore */ }
    try { if (typeof offDisposed === 'function') offDisposed() } catch { /* ignore */ }
    try { if (typeof offChange === 'function') offChange() } catch { /* ignore */ }
    try { if (typeof offSelected === 'function') offSelected() } catch { /* ignore */ }
    try { removeGuard() } catch { /* cleanup best-effort */ }
    try { removeRestricts() } catch { /* cleanup best-effort */ }
  }
}

export function apply(ctx) {
  ctx.effect(() => installGate(ctx, { gate: 'rea-tool-guard', primary: 'guard', presetId: 'rea-reverse' }))
}

export default { name, inject, apply }
