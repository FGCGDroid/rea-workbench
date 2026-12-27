/**
 * Host 冒烟测试：在 Node 里用假的 ctx / 假 REA 工具跑通主要路径。
 * 覆盖：工具目录、创造模式门禁、授权声明、证据台账、就绪诊断、
 * 父证据视图、分析配方、函数对比、批量分析、未解问题、批量改名。
 * 不连接真实 Harness，也不触发任何真实分析。
 */
import assert from 'node:assert/strict'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { apply } from '../rea-workbench/index.js'
import { setGateStatus } from '../rea-workbench/gate-status.js'

// 授权声明写到 $DSH_HOME，用工作区内临时 home，避免污染真实 profile。
const authHome = join(process.cwd(), '.tmp-auth-home')
await rm(authHome, { recursive: true, force: true })
await mkdir(authHome, { recursive: true })
process.env.DSH_HOME = authHome

const calls = []

function reaTool(name, result) {
  return {
    name: `mcp__rea__${name}`,
    description: name,
    parameters: { type: 'object', properties: {} },
    async execute(args) {
      calls.push({ name, args })
      return { content: [{ type: 'text', text: JSON.stringify(result) }] }
    },
  }
}

const reaDefinitions = [
  reaTool('binary_session', {
    normalized_result: { open: true, analysis_provider_binding: { provider: { id: 'ghidra', name: 'Ghidra' } } },
    evidence_id: 'ev_session',
  }),
  reaTool('binary_overview', {
    normalized_result: { document: 'test.exe', procedure_count: 2, string_count: 1, segment_count: 1, segments: [] },
    evidence_id: 'ev_overview',
  }),
  reaTool('list_segments', {
    normalized_result: [{ name: 'code', start: '0x1000', end: '0x1100', readable: true, writable: false, executable: true }],
    evidence_id: 'ev_segments',
  }),
  reaTool('list_procedures', {
    normalized_result: [{ address: '0x1000', value: 'main' }, { address: '0x1100', value: 'helper' }],
    evidence_id: 'ev_procs',
  }),
  reaTool('set_comment', { normalized_result: { ok: true }, evidence_id: 'ev_comment' }),
  reaTool('capture_adb_screen', { normalized_result: { png: 'x' }, evidence_id: 'ev_screen' }),
  reaTool('list_unknowns', {
    normalized_result: [{ unknown_id: 'unk_1', question: 'q?', status: 'open', severity: 'high' }],
  }),
  reaTool('record_unknown', { normalized_result: { unknown_id: 'unk_new' }, evidence_id: 'ev_unknown' }),
  reaTool('analyze_function', {
    normalized_result: {
      procedure: { address: '0x1000', name: 'f', body: { total_bytes: 42 } },
      callers: [{ address: '0x900' }],
      callees: [{ address: '0x1100' }],
      basic_blocks: [
        { start: '0x1000', end: '0x1010', successors: ['0x1010'] },
        { start: '0x1010', end: '0x1020', successors: [] },
      ],
    },
    evidence_id: 'ev_analyze',
  }),
  reaTool('compare_functions', {
    normalized_result: { overall: 'changed', differences: ['x'] },
    evidence_id: 'ev_compare',
  }),
  reaTool('set_addresses_names', { normalized_result: { applied: 1 }, evidence_id: 'ev_names' }),
  reaTool('procedure_info', {
    normalized_result: { name: 'f', entrypoint: '0x1000', length: 16, basicblock_count: 1 },
  }),
  reaTool('procedure_pseudo_code', { normalized_result: 'void f(){}' }),
  reaTool('procedure_assembly', { normalized_result: '0x1000: RET' }),
  reaTool('procedure_callers', { normalized_result: ['0x900'] }),
  reaTool('procedure_callees', { normalized_result: ['0x1100'] }),
  reaTool('xrefs', { normalized_result: ['0x1200'] }),
  reaTool('search_strings', { normalized_result: [{ address: '0x5000', value: 'license' }] }),
  {
    name: 'mcp__rea__inspect_analysis_view',
    description: 'inspect analysis view',
    parameters: { type: 'object', properties: {} },
    async execute(args) {
      calls.push({ name: 'inspect_analysis_view', args })
      if (args?.source?.evidence_id === `ev_${'e'.repeat(64)}`) {
        throw new Error('Parent Evidence operation "inspect_analysis_view" does not support analysis views.')
      }
      const result = {
        normalized_result: {
          kind: 'summary',
          parent_evidence_id: 'ev_session',
          unknowns: [{ unknown_id: 'unk_test', question: 'test unknown?' }],
        },
        evidence_id: `ev_${'d'.repeat(64)}`,
        limitations: ['view-limited'],
      }
      return { content: [{ type: 'text', text: JSON.stringify(result) }] }
    },
  },
]

function createHarness() {
  const routes = new Map()
  const tools = new Map()
  const services = new Map()
  const ctx = {
    tools: {
      register(definition) { tools.set(definition.name, definition) },
      get(name) { return tools.get(name) },
      definitions() { return [...tools.values()] },
      getAll() { return [...tools.values()] },
    },
    webServer: {
      register(route) { routes.set(route.path, route); return () => {} },
    },
    effect(fn) { fn(); return () => {} },
    get(name) { return services.get(name) },
    provide(name, value) { services.set(name, value) },
  }
  services.set('agentPresets', {
    async list() { return [{ id: 'standard', name: 'Standard', order: 1 }] },
  })
  for (const definition of reaDefinitions) tools.set(definition.name, definition)
  apply(ctx)
  return { ctx, routes, tools, services }
}

const { routes, tools: toolDefs, services } = createHarness()
const api = routes.get('/rea-workbench/api')
assert.ok(api, 'API 路由应已注册')

async function post(body) {
  const req = Readable.from([Buffer.from(JSON.stringify(body), 'utf8')])
  req.method = 'POST'
  req.headers = { origin: 'http://127.0.0.1:1', host: '127.0.0.1:1' }
  req.socket = { remoteAddress: '127.0.0.1' }
  let status = 0
  let payload = ''
  const res = {
    writeHead(code) { status = code },
    end(text) { payload = String(text) },
  }
  await api.handler(req, res)
  return { status, json: JSON.parse(payload) }
}

const checks = []
function check(name, fn) { checks.push({ name, fn }) }

check('提供预设可解析的技能目录服务', () => {
  const service = services.get('reaWorkbench')
  assert.ok(service, '应提供 reaWorkbench 服务')
  assert.ok(typeof service.paths.skills === 'string' && service.paths.skills.length > 0)
})

check('catalog 列出 REA 工具并分级', async () => {
  const { json } = await post({ op: 'catalog' })
  assert.equal(json.ok, true, json.error)
  assert.ok(json.tools.length >= 4)
  assert.equal(json.source, 'tools')
  const byName = new Map(json.tools.map((tool) => [tool.name, tool]))
  assert.equal(byName.get('set_comment').risk, 'write')
})

check('只读 invoke 无需创造模式', async () => {
  const { json } = await post({ op: 'invoke', tool: 'binary_session', args: {} })
  assert.equal(json.ok, true, json.error)
})

check('写操作在创造模式关闭时被拒绝', async () => {
  const { json } = await post({ op: 'invoke', tool: 'set_comment', args: { address: '0x1', comment: 'x' }, confirm: true })
  assert.equal(json.ok, false)
  assert.equal(json.code, 'CREATIVE_REQUIRED')
})

check('创造模式开启后写操作仍需要 confirm', async () => {
  await post({ op: 'creative', enabled: true })
  const { json } = await post({ op: 'invoke', tool: 'set_comment', args: { address: '0x1', comment: 'x' } })
  assert.equal(json.ok, false)
  assert.equal(json.code, 'CONFIRM_REQUIRED')
  const good = await post({ op: 'invoke', tool: 'set_comment', args: { address: '0x1', comment: 'x' }, confirm: true })
  assert.equal(good.json.ok, true, good.json.error)
})

check('status 汇报创造模式状态', async () => {
  const { json } = await post({ op: 'status' })
  assert.equal(json.ok, true, json.error)
  assert.equal(json.creative.enabled, true)
  assert.deepEqual(json.creative.capabilities, ['write'])
  assert.ok(Number.isFinite(Date.parse(json.creative.expiresAt)), '应带自动到期时间')
})

check('status 暴露门禁失败状态，用户可见', async () => {
  setGateStatus('rea-tool-guard', {
    status: 'failed',
    mode: 'blocked',
    reason: 'simulated gate failure',
  })
  const { json } = await post({ op: 'status' })
  assert.equal(json.ok, true, json.error)
  assert.ok(Array.isArray(json.gates), 'status 应包含 gate 状态数组')
  const gate = json.gates.find((item) => item.gate === 'rea-tool-guard')
  assert.ok(gate, '应能读到失败的门禁')
  assert.equal(gate.status, 'failed')
  assert.equal(gate.mode, 'blocked')
  assert.match(gate.reason, /simulated gate failure/)
})

check('能力最小权限：write 授权不包含 system', async () => {
  await post({ op: 'creative', enabled: true, capabilities: ['write'] })
  const denied = await post({ op: 'invoke', tool: 'capture_adb_screen', args: {}, confirm: true })
  assert.equal(denied.json.ok, false)
  assert.equal(denied.json.code, 'CREATIVE_REQUIRED')
  await post({ op: 'creative', enabled: true, capabilities: ['system'] })
  const allowed = await post({ op: 'invoke', tool: 'capture_adb_screen', args: {}, confirm: true })
  assert.equal(allowed.json.ok, true, allowed.json.error)
})

check('授权目标前缀不匹配时拒绝 system 操作', async () => {
  const overview = await post({ op: 'overview' })
  assert.equal(overview.json.ok, true, overview.json.error)
  assert.equal(overview.json.target.path, 'test.exe')
  await post({ op: 'creative', enabled: true, capabilities: ['system'], targetPrefix: 'test' })
  const matched = await post({ op: 'invoke', tool: 'capture_adb_screen', args: {}, confirm: true })
  assert.equal(matched.json.ok, true, matched.json.error)
  await post({ op: 'creative', enabled: true, capabilities: ['system'], targetPrefix: 'C:\\other\\' })
  const denied = await post({ op: 'invoke', tool: 'capture_adb_screen', args: {}, confirm: true })
  assert.equal(denied.json.code, 'CREATIVE_REQUIRED')
})

check('授权到期后自动失效', async () => {
  await post({ op: 'creative', enabled: true, capabilities: ['system'], ttlMinutes: 1 })
  const realNow = Date.now
  try {
    Date.now = () => realNow() + 2 * 60 * 1000
    const expired = await post({ op: 'invoke', tool: 'capture_adb_screen', args: {}, confirm: true })
    assert.equal(expired.json.code, 'CREATIVE_REQUIRED')
    const status = await post({ op: 'status' })
    assert.equal(status.json.creative.enabled, false)
  } finally {
    Date.now = realNow
  }
})

check('至少授权一种能力', async () => {
  const result = await post({ op: 'creative', enabled: true, capabilities: [] })
  assert.equal(result.json.ok, false)
  assert.equal(result.json.code, 'CAPABILITY_REQUIRED')
  await post({ op: 'creative', enabled: false })
})

check('modes 列出 Agent 模式', async () => {
  const { json } = await post({ op: 'modes' })
  assert.equal(json.ok, true, json.error)
  assert.ok(Array.isArray(json.presets))
})

check('授权范围：未声明时为 null，界面可声明/撤销', async () => {
  const empty = await post({ op: 'authorization' })
  assert.equal(empty.json.authorization, null)
  const bad = await post({ op: 'authorize', product: '', basis: 'own' })
  assert.equal(bad.json.code, 'INVALID_AUTHORIZATION')
  const saved = await post({ op: 'authorize', product: 'MyApp', basis: 'own' })
  assert.equal(saved.json.ok, true, saved.json.error)
  assert.equal(saved.json.authorization.product, 'MyApp')
  const revoke = await post({ op: 'revoke-authorization' })
  assert.equal(revoke.json.ok, true, revoke.json.error)
})

check('模型工具不能代填授权声明', async () => {
  const tool = toolDefs.get('mcp__rea__rea_workbench') ?? toolDefs.get('rea_workbench')
  assert.ok(tool, '应注册 rea_workbench 工具')
  const denied = await tool.execute({ action: 'authorize', product: 'X', basis: 'own' })
  assert.equal(denied.ok, false)
  assert.match(denied.error, /未知操作|未知 action/)
})

check('证据台账记录证据/限制/未解项', async () => {
  await post({ op: 'evidence_view', evidenceId: `ev_${'c'.repeat(64)}` })
  const { json } = await post({ op: 'ledger', limit: 50 })
  assert.equal(json.ok, true, json.error)
  const withEvidence = json.entries.find((entry) => entry.evidenceId === `ev_${'d'.repeat(64)}`)
  assert.ok(withEvidence)
  assert.equal(withEvidence.viewableEvidence, false)
})

check('父证据视图拒绝递归展开', async () => {
  const bad = await post({ op: 'evidence_view', evidenceId: 'ev_bad' })
  assert.equal(bad.json.code, 'INVALID_EVIDENCE')
  const recursive = await post({ op: 'evidence_view', evidenceId: `ev_${'d'.repeat(64)}` })
  assert.equal(recursive.json.code, 'UNSUPPORTED_EVIDENCE_VIEW')
  const translated = await post({ op: 'evidence_view', evidenceId: `ev_${'e'.repeat(64)}` })
  assert.equal(translated.json.code, 'UNSUPPORTED_EVIDENCE_VIEW')
})

check('分析配方命中字符串与引用', async () => {
  const { json } = await post({ op: 'recipe', id: 'license' })
  assert.equal(json.ok, true, json.error)
  const group = (json.keywords ?? []).find((item) => item.keyword === 'license')
  assert.ok(group && group.hits.length > 0)
  assert.equal(group.hits[0].xrefs.length, 1)
})

check('函数对比返回比较结果', async () => {
  const { json } = await post({ op: 'diff_functions', left: 'main', right: 'helper' })
  assert.equal(json.ok, true, json.error)
  assert.equal(json.data.overall, 'changed')
})

check('批量分析返回每行结果', async () => {
  const { json } = await post({ op: 'analyze_batch', procedures: ['0x1000', '0x1100'] })
  assert.equal(json.ok, true, json.error)
  assert.equal(json.rows.length, 2)
  assert.equal(json.rows[0].name, 'f')
})

check('深度覆盖可分批推进并记录行', async () => {
  const coverage = await post({ op: 'coverage' })
  assert.equal(coverage.json.ok, true, coverage.json.error)
  assert.equal(coverage.json.total, 2)
  const first = await post({ op: 'deep_scan', limit: 1 })
  assert.equal(first.json.ok, true, first.json.error)
  assert.equal(first.json.analyzed, 1)
  assert.equal(first.json.rows[0].ok, true)
  assert.equal(first.json.rows[0].size, 42)
  assert.equal(first.json.rows[0].callers, 1)
  const rows = await post({ op: 'deep_rows' })
  assert.equal(rows.json.rows.length, 1)
  const second = await post({ op: 'deep_scan', limit: 2 })
  assert.equal(second.json.analyzed, 2)
  assert.equal(second.json.done, true)
})

check('CFG 返回基本块与后继边', async () => {
  const { json } = await post({ op: 'cfg', procedure: '0x1000' })
  assert.equal(json.ok, true, json.error)
  assert.equal(json.blocks.length, 2)
  assert.equal(json.blocks[0].successors[0], '0x1010')
  assert.equal(json.blocks[1].end, '0x1020')
})

check('抓包代理状态返回可用性', async () => {
  const { json } = await post({ op: 'proxy_status' })
  assert.equal(json.ok, true, json.error)
  assert.equal(typeof json.available, 'boolean')
  assert.equal(json.running, false)
})

check('抓包代理需要 system + network，且不套用目标路径前缀', async () => {
  await post({ op: 'creative', enabled: true, capabilities: ['system'], targetPrefix: 'test' })
  const missingNetwork = await post({ op: 'proxy_start', confirm: true })
  assert.equal(missingNetwork.json.code, 'CREATIVE_REQUIRED')
  await post({ op: 'creative', enabled: true, capabilities: ['system', 'network'], targetPrefix: 'C:\\unrelated\\' })
  const needConfirm = await post({ op: 'proxy_start' })
  assert.equal(needConfirm.json.code, 'CONFIRM_REQUIRED')
  await post({ op: 'creative', enabled: false })
})

check('报告包含段长度与 rwx 权限', async () => {
  const report = await post({ op: 'report', includeFunctions: false, includeStrings: false })
  assert.equal(report.json.ok, true, report.json.error)
  assert.match(report.json.markdown, /\| code \| 0x1000 \| 0x1100 \| 256 \| r-x \|/)
})

check('参考实现报告模板包含许可清单与取舍矩阵', async () => {
  const report = await post({ op: 'report', template: 'reference', includeFunctions: false, includeStrings: false })
  assert.equal(report.json.ok, true, report.json.error)
  assert.match(report.json.markdown, /参考实现与取舍/)
  assert.match(report.json.markdown, /许可与来源清单/)
  assert.match(report.json.markdown, /ADOPT \/ ADAPT \/ REIMPLEMENT \/ REJECT/)
  assert.match(report.json.markdown, /rea-reference-adoption/)
})

check('未解问题读取与登记', async () => {
  const list = await post({ op: 'unknowns', limit: 10 })
  assert.equal(list.json.ok, true, list.json.error)
  const denied = await post({ op: 'unknown_record', question: 'what is X?', severity: 'high', domain: 'test' })
  assert.equal(denied.json.code, 'CREATIVE_REQUIRED')
  await post({ op: 'creative', enabled: true, capabilities: ['write'] })
  const record = await post({ op: 'unknown_record', question: 'what is X?', severity: 'high', domain: 'test' })
  assert.equal(record.json.ok, true, record.json.error)
})

check('批量改名计划与应用门禁', async () => {
  const plan = await post({ op: 'annotate_plan', prefix: 'ren_' })
  assert.equal(plan.json.ok, true, plan.json.error)
  assert.equal(plan.json.items[0].proposed, 'ren_main')
  await post({ op: 'creative', enabled: false })
  const blocked = await post({ op: 'annotate_apply', items: plan.json.items })
  assert.equal(blocked.json.code, 'CREATIVE_REQUIRED')
  await post({ op: 'creative', enabled: true })
  const needConfirm = await post({ op: 'annotate_apply', items: plan.json.items })
  assert.equal(needConfirm.json.code, 'CONFIRM_REQUIRED')
  const applied = await post({ op: 'annotate_apply', items: plan.json.items, confirm: true })
  assert.equal(applied.json.ok, true, applied.json.error)
})

let failed = 0
for (const item of checks) {
  try {
    await item.fn()
    console.log(`PASS  ${item.name}`)
  } catch (error) {
    failed += 1
    console.log(`FAIL  ${item.name}`)
    console.log(`      ${String(error?.message || error).split('\n').join('\n      ')}`)
  }
}
console.log(`\n${checks.length - failed}/${checks.length} passed`)
await rm(authHome, { recursive: true, force: true })
if (failed > 0) process.exitCode = 1
