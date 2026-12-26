/**
 * 预设作用域内的工具收敛（ADR-0007）。
 *
 * ⚠️ 这个入口**只应被挂进叶子执行角色 `preset-rea-reverse-worker` 的 `plugins` 列表**。
 * 原因：`ctx.tools.restrict()` 作用于 **calling agent scope**。
 * 若把它挂在全局层，会把写/系统类工具对所有预设（含红队、蓝队）一起隐藏，
 * 属越权且会破坏其它模式；挂在主预设会掐断 `rea_workbench` 的写通路。
 *
 * 设计取舍：**安全增强失败时宁可不生效，也不能让用户开不出会话。**
 * 门禁列表里的工具在某些环境下根本没注册（例如 Windows 上 Ghidra P0 不提供
 * annotate_native_function），旧版 `restrict` 对未知名字会报错；所以这里先按
 * "当前真实注册集合"过滤，出错则降级放行。
 */

import { isGatedTool } from './tool-policy.js'

export const name = 'rea-tool-policy'

/** 硬依赖：没有 ctx.tools 就无从收敛。 */
export const inject = ['tools']

export function apply(ctx) {
  ctx.effect(() => {
    let registered
    try {
      const definitions = typeof ctx.tools.getAll === 'function'
        ? ctx.tools.getAll()
        : ctx.tools.definitions()
      const names = (Array.isArray(definitions) ? definitions : [])
        .map((definition) => definition?.name)
        .filter((toolName) => typeof toolName === 'string' && toolName !== '')
      registered = new Set(names)
    } catch (error) {
      ctx.logger?.warn?.('rea-tool-policy: 读取工具清单失败，跳过收敛（不阻断预设）', error)
      return () => {}
    }

    // 除固定清单外，也收纳命中了写/系统前缀的新注册工具（清理类始终放行）。
    const deny = [...registered].filter(isGatedTool).sort()
    if (deny.length === 0) {
      ctx.logger?.info?.('rea-tool-policy: 没有已注册的门禁工具，跳过收敛')
      return () => {}
    }

    try {
      const dispose = ctx.tools.restrict({ deny })
      ctx.logger?.info?.(
        'rea-tool-policy: 叶子作业会话已完全移除 %d 个写/系统类工具'
          + '（restrict 会让 ctx.tools.get() 读作 absent —— 因此连 rea_workbench 的 invoke 也拿不到它们，'
          + '这是作业预设的**有意**行为；主预设请用 rea-tool-guard，见 ADR-0008）',
        deny.length,
      )
      return dispose
    } catch (error) {
      ctx.logger?.warn?.('rea-tool-policy: 收敛失败，降级为放行（不阻断预设）', error)
      return () => {}
    }
  })
}

export default { name, inject, apply }
