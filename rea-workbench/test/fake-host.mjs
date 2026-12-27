/**
 * 门禁单元测试用的轻量宿主模型。
 *
 * 它不是对 DSH 行为的“证明”，只用于覆盖本包代码里的状态机/故障分支；
 * 真实 DSH 契约由 tests/real-dsh-gates.mjs 直接加载运行中的 dsh-tools/dsh-scope 验证。
 *
 * 这里刻意复刻了 DSH 0.4.0-rc.1 的三个关键语义：
 *   · checkGuards(exec) 按 exec.agent 解析 guard 层；没有 agent 只有 global 层；
 *   · restrict 只影响传入 agent scope 的视图，unscoped getAll() 仍看到全部注册工具；
 *   · MCP 工具可以在门禁挂载之后才注册（tools/change 事件）。
 */

import { getGateStatuses } from '../gate-status.js'

const DEFAULT_TOOLS = [
  'mcp__rea__set_comment',
  'mcp__rea__annotate_native_function',
  'mcp__rea__capture_web_screenshot',
  'mcp__rea__read_bytes',
  'mcp__rea__close_binary',
  'load_workspace_dependencies',
]

export function makeGateHost(options = {}) {
  const registrations = new Set(options.tools ?? DEFAULT_TOOLS)
  const guardEntries = []
  const restrictEntries = []
  const listeners = new Map()
  const disposers = []
  const agents = new Set()

  const visibleNames = (scope) => {
    const names = new Set(registrations)
    if (scope !== undefined) {
      for (const entry of restrictEntries) {
        if (!entry.active) continue
        for (const name of entry.deny) names.delete(name)
      }
    }
    return names
  }

  const tools = {
    getAll(scope) {
      if (options.registryThrows) throw new Error('registry unavailable')
      return [...visibleNames(scope)].map((name) => ({ name }))
    },
    definitions(scope) { return tools.getAll(scope) },
    getRegistration(name, scope) {
      if (scope === undefined) return registrations.has(name) ? { name } : undefined
      return visibleNames(scope).has(name) ? { name } : undefined
    },
    get(name, scope) {
      const reg = tools.getRegistration(name, scope)
      return reg ? { name, execute: async () => `executed:${name}` } : undefined
    },
    checkGuards(execution) {
      if (options.checkGuardsThrows) throw new Error('checkGuards unavailable')
      if (execution?.agent === undefined) return undefined // 没有 agent 只有 global 层（本测试没有 global guard）
      if (options.guardIneffective) return undefined
      for (const entry of guardEntries) {
        const denial = entry.fn(execution)
        if (denial !== undefined) return denial
      }
      return undefined
    },
    guard(fn) {
      if (options.guardThrows) throw new Error('guard unavailable')
      const entry = { fn }
      guardEntries.push(entry)
      if (options.guardThrowsAfterRegister) throw new Error('guard partial mount')
      return () => {
        if (options.guardDisposeThrows) throw new Error('guard dispose failed')
        const index = guardEntries.indexOf(entry)
        if (index !== -1) guardEntries.splice(index, 1)
      }
    },
    restrict(filter) {
      if (options.restrictThrows) throw new Error('restrict unavailable')
      if (options.restrictPartial) {
        const entry = { deny: new Set([...filter.deny].slice(0, 1)), active: true }
        restrictEntries.push(entry)
        throw new Error('restrict partial mount')
      }
      const entry = { deny: new Set(filter.deny), active: !options.restrictIneffective }
      restrictEntries.push(entry)
      return () => {
        if (options.restrictDisposeThrows) throw new Error('restrict dispose failed')
        const index = restrictEntries.indexOf(entry)
        if (index !== -1) restrictEntries.splice(index, 1)
      }
    },
  }

  const on = (event, handler, opts) => {
    if (!listeners.has(event)) listeners.set(event, [])
    const entry = { handler, global: Boolean(opts?.global) }
    listeners.get(event).push(entry)
    return () => {
      const list = listeners.get(event)
      const index = list ? list.indexOf(entry) : -1
      if (index !== -1) list.splice(index, 1)
    }
  }

  const emit = (event, payload) => {
    for (const entry of [...(listeners.get(event) ?? [])]) entry.handler(payload)
  }

  const ctx = {
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') disposers.push(disposer)
      return disposer
    },
    logger: { info() {}, warn() {}, error() {} },
    on,
    tools: options.noTools ? undefined : tools,
  }

  return {
    ctx,
    tools,
    guards: guardEntries,
    restrictions: restrictEntries,
    createAgent(id = 'agent') {
      const agent = { id }
      agents.add(agent)
      return agent
    },
    announce(agent) { emit('agent/created', { agent }) },
    disposeAgent(agent) {
      agents.delete(agent)
      emit('agent/disposed', { agent })
    },
    registerTool(name) {
      registrations.add(name)
      emit('tools/change')
    },
    gateStatus(gate) { return getGateStatuses().find((entry) => entry.gate === gate) },
    cleanup() {
      for (const disposer of disposers.splice(0)) {
        try { disposer() } catch { /* ignore */ }
      }
    },
  }
}
