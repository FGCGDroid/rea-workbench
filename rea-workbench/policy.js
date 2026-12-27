/**
 * 预设作用域内的工具收敛（ADR-0007）。
 *
 * ⚠️ 这个入口**只应被挂进叶子执行角色 `preset-rea-reverse-worker` 的 `plugins` 列表**。
 * 原因：`ctx.tools.restrict()` 作用于 **calling agent scope**。
 * 若把它挂在全局层，会把写/系统类工具对所有预设（含红队、蓝队）一起隐藏，
 * 属越权且会破坏其它模式；挂在主预设会掐断 `rea_workbench` 的写通路。
 *
 * 设计取舍：**优先按完整公共名清单（mcp__rea__*）提前 deny**。DSH 0.4 的
 * `restrict.deny` 允许写尚未注册的名字；不能依赖预设加载时的 getAll()，因为
 * 叶子角色此时可能还看不到继承来的 MCP 工具（实测会导致 deny 为空）。
 * 旧版 `restrict` 对未知名字会报错：此时退回"当前真实注册集合"再试一次。
 * restrict 两条路都失败时降级到 guard（顶层直呼仍被拦截）；guard 也不可用则
 * 抛错阻断预设。任何失败路径都不再静默放行（fail-closed）。
 */

import { GATED_TOOL_NAMES, REA_TOOL_PREFIX, isGatedTool } from './tool-policy.js'
import { decide as guardDecide } from './guard.js'

export const name = 'rea-tool-policy'

/** 硬依赖：没有 ctx.tools 就无从收敛。 */
export const inject = ['tools']

export function apply(ctx) {
  ctx.effect(() => {
    const registered = new Set()
    try {
      const definitions = typeof ctx.tools.getAll === 'function'
        ? ctx.tools.getAll()
        : ctx.tools.definitions()
      for (const definition of Array.isArray(definitions) ? definitions : []) {
        const toolName = definition?.name
        if (typeof toolName === 'string' && toolName !== '') registered.add(toolName)
      }
    } catch (error) {
      // 读不到注册表不放弃：下面仍按固定门禁清单尝试收敛。
      ctx.logger?.warn?.('rea-tool-policy: 读取工具清单失败，仍尝试按完整门禁清单收敛', error)
    }

    const publicName = (name) => (name.startsWith(REA_TOOL_PREFIX) ? name : `${REA_TOOL_PREFIX}${name}`)
    // 固定清单 → 真实公共名；再叠加注册表中命中的写/系统工具（含前缀规则的新名字）。
    const registeredGated = [...registered].filter(isGatedTool)
    const fullDeny = [...new Set([
      ...GATED_TOOL_NAMES.map(publicName),
      ...registeredGated,
    ])].sort()
    const fallbackDeny = [...new Set(registeredGated)].sort()

    const attempt = (deny) => {
      try {
        return { dispose: ctx.tools.restrict({ deny }) }
      } catch (error) {
        return { error }
      }
    }

    let result = attempt(fullDeny)
    let usedDeny = fullDeny
    if (result.error && fallbackDeny.length > 0) {
      const fallback = attempt(fallbackDeny)
      if (!fallback.error) {
        ctx.logger?.warn?.(
          'rea-tool-policy: 完整 deny 不被当前 DSH 接受，退回已注册门禁工具集合',
          result.error,
        )
        result = fallback
        usedDeny = fallbackDeny
      }
    }

    if (result.error) {
      // restrict 不可用时退到 guard：虽然不是移除工具，但顶层直呼仍会被拦截。
      if (typeof ctx.tools.guard === 'function') {
        try {
          const dispose = ctx.tools.guard(guardDecide)
          ctx.logger?.warn?.(
            'rea-tool-policy: restrict 收敛失败，降级为 guard（顶层写/系统工具仍被拦截；fail-closed）',
            result.error,
          )
          return dispose
        } catch (guardError) {
          result = { error: guardError, restrictError: result.error }
        }
      } else {
        result = { error: new Error('ctx.tools.guard 不可用'), restrictError: result.error }
      }
      throw new Error(
        'rea-tool-policy: restrict 与 guard 均不可用；已按 fail-closed 阻断预设',
        { cause: result.error },
      )
    }

    ctx.logger?.info?.(
      'rea-tool-policy: 叶子作业会话已完全移除 %d 个写/系统类工具'
        + '（restrict 会让 ctx.tools.get() 读作 absent —— 因此连 rea_workbench 的 invoke 也拿不到它们，'
        + '这是作业预设的**有意**行为；主预设请用 rea-tool-guard，见 ADR-0008）',
      usedDeny.length,
    )
    return result.dispose
  })
}

export default { name, inject, apply }
