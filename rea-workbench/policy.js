/**
 * 预设作用域内的工具收敛（ADR-0007）。
 *
 * ⚠️ 这个入口只应挂进叶子执行角色 `preset-rea-reverse-worker` 的 plugins 列表；
 * 挂在全局层会影响其它预设，挂在主预设会掐断 rea_workbench 的写通路。
 *
 * fail-closed：restrict 挂载并独立验证；失败先回滚，再降级到 guard；
 * 两者都失败或第一级部分挂载无法撤销时，抛错阻断预设。
 */

import { mountGuardLayer, mountRestrictLayer } from './guard.js'
import { setGateStatus } from './gate-status.js'

export const name = 'rea-tool-policy'

/** 硬依赖：没有 ctx.tools 就无从收敛。 */
export const inject = ['tools']

function messageOf(error) {
  return error && error.message ? error.message : String(error)
}

export function apply(ctx) {
  ctx.effect(() => {
    if (!ctx.tools) {
      const reason = '缺少 ctx.tools，无法挂载门禁'
      setGateStatus('rea-tool-policy', { status: 'failed', mode: 'blocked', reason })
      throw new Error(`rea-tool-policy: ${reason}；已按 fail-closed 阻断预设`)
    }

    const restrictResult = mountRestrictLayer(ctx)
    if (restrictResult.ok) {
      setGateStatus('rea-tool-policy', {
        status: 'ok', mode: 'restrict', checked: restrictResult.verified,
      })
      ctx.logger?.info?.(
        'rea-tool-policy: 叶子作业会话已移除 %d 个写/系统类工具并完成独立验证',
        restrictResult.verified,
      )
      return restrictResult.dispose
    }

    const restrictError = messageOf(restrictResult.error)
    if (restrictResult.partial || restrictResult.rollbackFailed) {
      const reason = `restrict 失败且无法安全撤销/确认：${restrictError}`
      setGateStatus('rea-tool-policy', { status: 'failed', mode: 'blocked', reason })
      throw new Error(`rea-tool-policy: ${reason}；已按 fail-closed 阻断预设`, { cause: restrictResult.error })
    }

    ctx.logger?.warn?.(
      'rea-tool-policy: restrict 收敛/验证失败，降级为 guard（顶层写/系统工具仍被拦截；fail-closed）',
      restrictResult.error,
    )
    const guardResult = mountGuardLayer(ctx)
    if (guardResult.ok) {
      setGateStatus('rea-tool-policy', {
        status: 'degraded',
        mode: 'guard',
        reason: `restrict 失败：${restrictError}；已降级 guard（顶层写/系统工具仍被拦截）`,
        checked: guardResult.checked,
      })
      return guardResult.dispose
    }

    const guardError = messageOf(guardResult.error)
    const reason = `restrict 失败：${restrictError}；guard 失败：${guardError}`
    setGateStatus('rea-tool-policy', { status: 'failed', mode: 'blocked', reason })
    throw new Error(
      `rea-tool-policy: restrict 与 guard 均失败；已按 fail-closed 阻断预设：${reason}`,
      { cause: guardResult.error },
    )
  })
}

export default { name, inject, apply }
