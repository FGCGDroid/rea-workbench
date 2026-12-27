/**
 * 预设作用域内的工具收敛（叶子执行角色 `preset-rea-reverse-worker`）。
 *
 * ⚠️ 这个入口只应挂进叶子执行角色 `preset-rea-reverse-worker` 的 plugins 列表；
 * 挂在全局层会影响其它预设，挂在主预设会掐断 rea_workbench 的写通路。
 *
 * fail-closed 事务（DSH 0.4.0-rc.1 真实契约）：
 *   · apply 阶段先挂 restrict（deny 接受任意名字，可覆盖尚未注册的 MCP 工具）；
 *   · 此时没有真实 Agent、MCP 工具也可能还没注册，所以验证推迟到
 *     `agent/created`（拿真实 Agent scope）与 `tools/change`（新工具出现）；
 *   · `getAll(agent)` / `getRegistration(name, agent)` 验证写/系统类 REA 工具
 *     确实对该 Agent 不可见；restrict 验证失败时先撤销全部 restrict，
 *     再挂 guard 并用真实 checkGuards 验证；两者都失败则写 failed 并抛错阻止
 *     该 Agent 创建。
 *   · 失败状态通过 gate-status.json 与 `rea_workbench status.gates` 可见。
 */

import { installGate } from './guard.js'

export const name = 'rea-tool-policy'

/** 硬依赖：没有 ctx.tools 就无从收敛。 */
export const inject = ['tools']

export function apply(ctx) {
  ctx.effect(() => installGate(ctx, { gate: 'rea-tool-policy', primary: 'restrict', presetId: 'rea-reverse-worker' }))
}

export default { name, inject, apply }
