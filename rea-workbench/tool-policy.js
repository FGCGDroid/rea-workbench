/**
 * 门禁工具名集合 —— **唯一真源**。
 *
 * 消费者必须共用这一份，否则会漂移（ADR-0007 §4.1）：
 *   1. `index.js`   —— `rea_workbench` 的 action 门禁判定
 *   2. `guard.js`   —— 主预设的 `ctx.tools.guard` 顶层直呼拦截
 *   3. `policy.js`  —— 叶子预设作用域内的 `ctx.tools.restrict` 收敛
 *
 * 判据来源：REA MCP 工具的写/系统语义。清理类工具**始终放行**——
 * 关闭会话、读取会话状态不该被"创造模式"挡住，否则出错后连收尾都做不了。
 */

/** 写操作：修改 REA 分析数据库、证据包或未知项清单。 */
export const WRITE_TOOLS = new Set([
  'set_address_name', 'set_addresses_names', 'set_comment', 'set_inline_comment',
  'annotate_native_function', 'set_bookmark', 'unset_bookmark',
  'record_unknown', 'update_unknown',
  'import_evidence_bundle', 'import_managed_reconstruction', 'export_evidence_bundle',
])

/** 系统操作：启动进程/调试器/浏览器、写入文件、操作设备。 */
export const SYSTEM_TOOLS = new Set([
  'extract_artifact', 'extract_firmware', 'export_web_scripts', 'recover_javascript_sources',
  'capture_browser_scenario', 'capture_electron_scenario', 'capture_process_scenario',
  'capture_native_ui_scenario', 'capture_adb_screen', 'collect_adb_bugreport',
  'pull_adb_file', 'pull_adb_package', 'push_adb_file',
  'install_adb_package', 'uninstall_adb_package',
  'start_adb_activity', 'start_adb_app', 'stop_adb_app',
  'instrument_with_frida', 'start_frida_session', 'load_frida_script', 'unload_frida_script', 'resume_frida_session',
  'start_gdb_session', 'gdb_console',
  'start_rizin_debug_session', 'rizin_debug_command', 'execute_rizin_command', 'cutter_command',
  'inspect_with_objdump', 'open_jeb_project', 'observe_native_calls',
])

/** 清理与状态查询始终可用。 */
export const CLEANUP_TOOLS = new Set([
  'close_gdb_session', 'close_rizin_debug_session', 'close_frida_session', 'close_binary',
  'gdb_session_status', 'rizin_debug_session_status', 'frida_session_status',
])

export const WRITE_PATTERN = /^(set_|annotate_|record_|update_|import_|patch_|rename_|delete_|remove_)/
export const SYSTEM_PATTERN = /^(capture_|start_|stop_|install_|uninstall_|push_|pull_|collect_|instrument_|load_|unload_|resume_|execute_|gdb_|rizin_|cutter_|jeb_|frida_|export_web_|recover_|extract_)/

/**
 * `ctx.tools` 注册的是 REA MCP 的公共工具名：`mcp__rea__${rawName}`
 * （见 index.js 的 resolveReaTool / invoke）。上面的集合与正则以裸名定义，
 * 因此判定前必须先剥掉这一层公共命名空间；否则 guard 看到
 * `mcp__rea__set_bookmark` 会误判为只读工具，policy 也会得到空 deny。
 *
 * 注意：只用于“判定”。传给 `ctx.tools.restrict({ deny })` 的仍必须是
 * 注册表里的真实公共名（带前缀），不能把裸名交给 restrict。
 */
export const REA_TOOL_PREFIX = 'mcp__rea__'

/** 把 REA 公共工具名还原为策略表里的裸名；非字符串原样返回。 */
export function bareToolName(name) {
  return typeof name === 'string' && name.startsWith(REA_TOOL_PREFIX)
    ? name.slice(REA_TOOL_PREFIX.length)
    : name
}

/** 把裸名转成注册表里的公共名；已经是公共名则原样返回。 */
export function publicToolName(name) {
  if (typeof name !== 'string' || name === '') return name
  return name.startsWith(REA_TOOL_PREFIX) ? name : `${REA_TOOL_PREFIX}${name}`
}

/**
 * 读取 ctx.tools 当前可见的工具名。
 * - 不传 scope：读 unscoped 视图（用于发现真实注册的 REA 工具集合）；
 * - 传 agent/scope：读该 Agent 作用域按 restrict 过滤后的视图（用于验证权限确实收紧）。
 * 读不到时抛错，由调用方决定如何 fail-closed。
 */
export function readRegisteredToolNames(tools, scope) {
  const definitions = typeof tools?.getAll === 'function'
    ? (scope === undefined ? tools.getAll() : tools.getAll(scope))
    : (typeof tools?.definitions === 'function' ? tools.definitions() : [])
  return [...new Set((Array.isArray(definitions) ? definitions : [])
    .map((definition) => definition?.name)
    .filter((name) => typeof name === 'string' && name !== ''))]
}

/**
 * 门禁 deny 清单：固定写/系统清单 → 公共名，再叠加当前已注册且命中规则的
 * 写/系统工具（可发现新增 MCP 工具）。清理类由 isGatedTool 排除。
 */
export function gatedDenyList(registered = []) {
  return [...new Set([
    ...GATED_TOOL_NAMES.map(publicToolName),
    ...(Array.isArray(registered) ? registered : []).filter(isGatedRegisteredTool),
  ])].sort()
}

/** 给 `ctx.tools.restrict({ deny })` 用的裸工具名扁平数组（去重 + 排序，便于 diff 与断言） */
export const GATED_TOOL_NAMES = Object.freeze(
  [...new Set([...WRITE_TOOLS, ...SYSTEM_TOOLS])].sort(),
)

/**
 * 该工具是否应受门禁约束（同时接受裸名与真实公共名 `mcp__rea__*`）。
 * 清理类一律放行，即使它的名字命中了前缀正则。
 */
export function isGatedTool(name) {
  if (typeof name !== 'string' || name === '') return false
  const bare = bareToolName(name)
  if (bare === '') return false
  if (CLEANUP_TOOLS.has(bare)) return false
  return WRITE_TOOLS.has(bare) || SYSTEM_TOOLS.has(bare) || WRITE_PATTERN.test(bare) || SYSTEM_PATTERN.test(bare)
}

/**
 * 已注册工具（真实注册表里的公共名）是否属于门禁范围。
 *
 * 与 isGatedTool 的区别：注册表里混有 DSH 内置工具、其它插件工具，
 * 不能把 REA 的裸名前缀模式套到它们头上（例如 DSH 内置只读工具
 * `load_workspace_dependencies` 会被 `^load_` 误伤）。因此：
 *   - `mcp__rea__*` 公共名按完整规则判定（覆盖新增 REA 工具）；
 *   - 其它名称只认固定写/系统清单里的裸名（兼容旧注册表与测试）。
 */
export function isGatedRegisteredTool(name) {
  if (typeof name !== 'string' || name === '') return false
  if (name.startsWith(REA_TOOL_PREFIX)) return isGatedTool(name)
  return WRITE_TOOLS.has(name) || SYSTEM_TOOLS.has(name)
}
