/**
 * Client 渲染冒烟测试：用极简 React 钩子桩在 Node 里渲染面板，
 * 验证创造模式开关、物品栏目录、工具运行器与确认弹窗不会抛错。
 * 这不是浏览器渲染：只覆盖组件函数体与交互回调。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const source = fs.readFileSync(join(here, '..', 'rea-workbench', 'client.js'), 'utf8')

let entry = null
const window = {
  __ModuleLoader__: { load(value) { entry = value } },
  addEventListener() {},
  removeEventListener() {},
  confirm() { return true },
}

globalThis.localStorage = {
  store: new Map(),
  getItem(key) { return this.store.has(key) ? this.store.get(key) : null },
  setItem(key, value) { this.store.set(key, String(value)) },
  removeItem(key) { this.store.delete(key) },
}
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { clipboard: { writeText: async () => {} } },
})
globalThis.document = {
  body: { appendChild() {} },
  createElement() {
    return { click() {}, remove() {}, set href(value) {}, set download(value) {} }
  },
}
globalThis.URL.createObjectURL = () => 'blob:test'
globalThis.URL.revokeObjectURL = () => {}

const TOOLS = [
  { name: 'list_procedures', wire: 'mcp__rea__list_procedures', category: 'function', risk: 'read', description: 'List analyzed procedures' },
  { name: 'set_comment', wire: 'mcp__rea__set_comment', category: 'annotate', risk: 'write', description: 'Write a comment at an address' },
  { name: 'capture_adb_screen', wire: 'mcp__rea__capture_adb_screen', category: 'device', risk: 'system', description: 'Capture one frame of the device screen' },
]
const SCHEMAS = {
  list_procedures: { type: 'object', properties: {} },
  set_comment: {
    type: 'object',
    properties: {
      address: { type: 'string', description: 'Address to comment' },
      comment: { type: 'string', description: 'Comment text' },
    },
    required: ['address', 'comment'],
  },
  capture_adb_screen: { type: 'object', properties: { serial: { type: 'string' } } },
}

let invoked = []
function respond(body) {
  const op = body.op
  if (op === 'status') {
    return {
      ok: true, op,
      status: { open: true, provider: 'ghidra', providerName: 'Ghidra' },
      target: { path: 'C:/samples/app.exe', sha256: 'a'.repeat(64), format: 'PE', architecture: 'x86_64' },
      creative: { enabled: false, since: null },
      capabilities: [],
      gates: [{ gate: 'rea-tool-guard', status: 'degraded', mode: 'restrict', reason: 'simulated gate failure' }],
    }
  }
  if (op === 'overview') {
    return {
      ok: true, op,
      overview: { procedure_count: 2, string_count: 1, segment_count: 1, image_base: '0x140000000', document: 'app.exe', segments: [] },
      target: { path: 'C:/samples/app.exe', sha256: 'a'.repeat(64), format: 'PE', architecture: 'x86_64' },
    }
  }
  if (op === 'catalog') {
    return {
      ok: true, op, tools: TOOLS, total: TOOLS.length,
      categories: [{ id: 'function', count: 1 }, { id: 'annotate', count: 1 }, { id: 'device', count: 1 }],
      creative: { enabled: false, since: null }, source: 'tools', generatedAt: '2026-01-01T00:00:00.000Z',
    }
  }
  if (op === 'tool_schema') {
    return { ok: true, op, name: body.tool, risk: TOOLS.find((tool) => tool.name === body.tool)?.risk ?? 'read', parameters: SCHEMAS[body.tool] ?? null }
  }
  if (op === 'invoke') {
    invoked.push({ tool: body.tool, args: body.args, confirm: body.confirm })
    return {
      ok: true, op, tool: body.tool, risk: 'read', ms: 12,
      text: JSON.stringify([{ address: '0x1000', value: 'main' }, { address: '0x1100', value: 'helper' }]),
      truncated: false, evidenceId: 'ev_test', limitations: [],
    }
  }
  if (op === 'creative') {
    return {
      ok: true, op,
      creative: body.enabled === true
        ? {
          enabled: true,
          since: '2026-01-01T00:00:00.000Z',
          capabilities: Array.isArray(body.capabilities) ? body.capabilities : ['write'],
          expiresAt: '2099-01-01T00:00:00.000Z',
          targetPrefix: typeof body.targetPrefix === 'string' && body.targetPrefix !== '' ? body.targetPrefix : null,
        }
        : { enabled: false, since: null, capabilities: [], expiresAt: null, targetPrefix: null },
    }
  }
  if (op === 'activity') return { ok: true, op, entries: [] }
  if (op === 'authorization') return { ok: true, op, authorization: null, active: false }
  if (op === 'authorize') {
    return {
      ok: true, op, active: true,
      authorization: {
        product: body.product, version: body.version || null, basis: body.basis,
        reference: body.reference || null, scope: body.scope || null,
        declaredAt: '2026-01-01T00:00:00.000Z', expiresAt: body.expiresAt || null,
      },
    }
  }
  if (op === 'revoke-authorization') return { ok: true, op, authorization: null, active: false }
  if (op === 'ledger') {
    return {
      ok: true, op, total: 1,
      entries: [{
        at: '2026-01-01T00:00:00.000Z',
        tool: 'mcp__rea__inspect_artifact',
        evidenceId: `ev_${'a'.repeat(64)}`,
        limitations: ['ledger-limited'],
        unknowns: [{ id: 'unk_1', question: 'q?' }],
        target: { path: 'sample.zip', sha256: 'b'.repeat(64), format: 'zip' },
      }],
    }
  }
  if (op === 'evidence_view') return { ok: true, op, evidenceId: body.evidenceId, data: { kind: 'summary' }, limitations: [] }
  if (op === 'readiness') return { ok: true, op, platform: 'win32', session: { open: true }, toolAvailability: null, notes: [] }
  if (op === 'unknowns') return { ok: true, op, data: [] }
  if (op === 'segments') {
    return {
      ok: true, op,
      segments: [{
        name: '.text',
        start: '0x1000',
        end: '0x2000',
        length: 4096,
        readable: true,
        writable: false,
        executable: true,
        permissions: { available: true, source: 'ghidra-memory-block' },
      }],
    }
  }
  if (op === 'names') {
    return { ok: true, op, items: [{ address: '0x1000', name: 'main' }], total: 1, offset: 0, limit: 100 }
  }
  if (op === 'coverage') {
    return { ok: true, op, total: 10, local: 8, external: 2, analyzed: 3, remaining: 5, next: [] }
  }
  if (op === 'proxy_status') {
    return {
      ok: true, op, available: false, running: false, port: null,
      caPath: 'C:/tmp/mitmproxy-ca-cert.pem', flowPath: null,
      hint: '未安装 mitmproxy',
    }
  }
  if (op === 'deep_scan') {
    return { ok: true, op, rows: [], analyzed: 4, total: 8, remaining: 4, done: false }
  }
  if (op === 'procedures') return { ok: true, op, items: [{ address: '0x1000', name: 'main' }], total: 1, offset: 0, limit: 80 }
  if (op === 'function_detail') {
    return {
      ok: true, op, procedure: '0x1000', address: '0x1000',
      info: { name: 'main', entrypoint: '0x1000', basicblock_count: 2, length: 32, signature: 'void main(void)' },
      pseudocode: 'int main(void) { return 0; }',
      assembly: '0x1000: RET',
      callers: [], callees: [], xrefs: [],
    }
  }
  if (op === 'cfg') {
    return {
      ok: true, op, procedure: '0x1000', name: 'main', entry: '0x1000',
      blocks: [
        { start: '0x1000', end: '0x1010', successors: ['0x1010'] },
        { start: '0x1010', end: '0x1020', successors: [] },
      ],
    }
  }
  if (op === 'strings') return { ok: true, op, items: [], total: 0, offset: 0, limit: 100 }
  if (op === 'segments') return { ok: true, op, segments: [] }
  if (op === 'names') return { ok: true, op, items: [], total: 0, offset: 0, limit: 100 }
  if (op === 'browse') return { ok: true, op, path: 'C:/', parent: 'C:/', entries: [], selectedFile: false }
  return { ok: false, error: `unexpected op ${op}`, code: null }
}

globalThis.fetch = async (_url, init) => {
  const body = init && init.body ? JSON.parse(init.body) : {}
  const payload = respond(body)
  return { ok: true, status: 200, async json() { return payload } }
}

// ---- 极简 React 桩 ----
const stores = new Map()
const effectCache = new Map()
const pendingEffects = []
const cleanups = []
let currentId = 'root'
let cursor = 0

class Component {
  constructor(props) {
    this.props = props || {}
    this.state = {}
  }

  setState(next) {
    this.state = { ...this.state, ...(typeof next === 'function' ? next(this.state) : next) }
  }
}

const React = {
  Component,
  createElement(type, props, ...children) {
    const merged = { ...(props || {}) }
    if (children.length === 1) merged.children = children[0]
    else if (children.length > 1) merged.children = children
    return { type, props: merged }
  },
  useState(init) {
    const key = `${currentId}:${cursor++}`
    let store = stores.get(key)
    if (!store) {
      store = { value: typeof init === 'function' ? init() : init }
      stores.set(key, store)
    }
    store.set = (next) => {
      store.value = typeof next === 'function' ? next(store.value) : next
    }
    return [store.value, store.set]
  },
  useRef(init) {
    const key = `${currentId}:${cursor++}`
    let store = stores.get(key)
    if (!store) {
      store = { value: init }
      stores.set(key, store)
    }
    return store
  },
  useMemo(fn) {
    cursor += 1
    return fn()
  },
  useCallback(fn) {
    cursor += 1
    return fn
  },
  useEffect(fn, deps) {
    const key = `${currentId}:${cursor++}`
    pendingEffects.push({ key, fn, deps })
  },
}

function runEffects() {
  const list = pendingEffects.splice(0)
  for (const { key, fn, deps } of list) {
    const sig = deps === undefined ? null : JSON.stringify(deps)
    if (effectCache.has(key) && effectCache.get(key) === sig) continue
    effectCache.set(key, sig)
    try {
      const cleanup = fn()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
    } catch (error) {
      throw new Error(`effect ${key} failed: ${error?.message ?? error}`)
    }
  }
}

function renderNode(node, counters) {
  if (node === null || node === undefined || typeof node === 'boolean') return null
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map((child) => renderNode(child, counters)).filter((child) => child !== null)
  if (typeof node.type === 'function') {
    if (node.type.prototype && typeof node.type.prototype.render === 'function') {
      const instance = new node.type(node.props)
      instance.props = node.props
      if (instance.state === undefined) instance.state = {}
      return renderNode(instance.render(), counters)
    }
    const name = node.type.name || 'Anonymous'
    const ordinal = (counters.get(name) ?? 0) + 1
    counters.set(name, ordinal)
    const previousId = currentId
    const previousCursor = cursor
    currentId = `${name}#${ordinal}`
    cursor = 0
    let output
    try {
      output = node.type(node.props)
    } finally {
      currentId = previousId
      cursor = previousCursor
    }
    return renderNode(output, counters)
  }
  return {
    tag: node.type,
    props: node.props,
    children: renderNode(node.props?.children, counters),
  }
}

function walk(node, visit) {
  if (node === null || node === undefined) return
  if (typeof node === 'string') return
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit)
    return
  }
  visit(node)
  walk(node.children, visit)
}

function findButton(tree, label) {
  let found = null
  walk(tree, (node) => {
    if (found || !node.tag || node.tag !== 'button') return
    const text = flatten(node)
    if (text === label) found = node
  })
  return found
}

function findButtonContaining(tree, label) {
  let found = null
  walk(tree, (node) => {
    if (found || !node.tag || node.tag !== 'button') return
    if (flatten(node).includes(label)) found = node
  })
  return found
}

function flatten(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(flatten).join('')
  return flatten(node.children)
}

function collectText(tree) {
  return flatten(tree)
}

// ---- 运行 ----
const load = new Function('window', 'require', 'module', 'exports', source)
const moduleObject = { exports: {} }
load(window, (id) => {
  if (id === 'react') return React
  throw new Error(`unexpected require(${id})`)
}, moduleObject, moduleObject.exports)

assert.ok(entry, 'client 模块应注册到 __ModuleLoader__')
const clientModule = entry.factory((id) => {
  if (id === 'react') return React
  throw new Error(`unexpected require(${id})`)
})

const registrations = []
const ctx = {
  effect(fn) {
    const dispose = fn()
    return typeof dispose === 'function' ? dispose : () => {}
  },
  locale: {
    register() {},
    bind() { return (key) => key },
  },
  slots: {
    inject(_owner, callback) { return callback() },
    register(options, render) {
      registrations.push({ options, render })
      return () => {}
    },
  },
}
clientModule.apply(ctx)

const main = registrations.find((item) => item.options.name === 'main')
const sidebar = registrations.find((item) => item.options.name === 'sidebar.panellist')
assert.ok(main, 'main 槽位应注册')
assert.ok(sidebar, 'sidebar.panellist 槽位应注册')

const root = () => renderNode(main.render({}), new Map())

let tree = root()
runEffects()
await new Promise((resolve) => setTimeout(resolve, 5))
tree = root()
runEffects()
await new Promise((resolve) => setTimeout(resolve, 5))
tree = root()

const checks = []
function check(label, fn) {
  checks.push({ label, fn })
}

check('面板首屏是三条任务流，可展开全部高级标签', () => {
  const text = collectText(tree)
  for (const word of ['flowSee', 'flowCompare', 'flowReport']) {
    assert.ok(text.includes(word), `缺少任务流 ${word}`)
  }
  assert.ok(text.includes('creative'), '缺少创造模式开关')
  assert.ok(text.includes('rea-tool-guard'), '门禁失败状态应显示在横幅中')
  assert.ok(text.includes('simulated gate failure'), '门禁失败原因应可见')
  assert.ok(!text.includes('evidenceTab'), '首屏应隐藏高级标签')
  const toggle = findButtonContaining(tree, 'showAllTabs')
  assert.ok(toggle, '找不到“全部标签”按钮')
  toggle.props.onClick()
  tree = root()
  runEffects()
  const opened = collectText(tree)
  for (const word of ['overview', 'palette', 'functions', 'strings', 'data', 'graph', 'report', 'log']) {
    assert.ok(opened.includes(word), `展开后缺少标签 ${word}`)
  }
})

check('任务流按钮切换页面并收起高级标签', () => {
  const compare = findButtonContaining(tree, 'flowCompare')
  assert.ok(compare, '找不到“版本对比”任务流')
  compare.props.onClick()
  tree = root()
  runEffects()
  assert.ok(findButtonContaining(tree, 'flowCompare').props.className.includes('active'), '版本对比应处于选中态')
  assert.equal(findButton(tree, 'analysisTab'), null, '选择任务流后应收起高级标签')
  const toggle = findButtonContaining(tree, 'showAllTabs')
  assert.ok(toggle, '收起后仍应能重新展开全部标签')
  toggle.props.onClick()
  tree = root()
  runEffects()
  assert.ok(findButton(tree, 'analysisTab'), '重新展开后应看到高级标签')
})

check('授权范围按钮打开声明弹窗', async () => {
  const button = findButtonContaining(tree, 'authorization')
  assert.ok(button, '找不到授权范围按钮')
  button.props.onClick()
  tree = root()
  runEffects()
  const text = collectText(tree)
  assert.ok(text.includes('authTitle'), '应打开授权声明弹窗')
  assert.ok(text.includes('authProduct'), '弹窗应包含产品字段')
  assert.ok(text.includes('authBasisOwn'), '弹窗应包含权利基础选项')
  const cancel = findButton(tree, 'cancel')
  assert.ok(cancel, '弹窗应有取消按钮')
  cancel.props.onClick()
  tree = root()
  runEffects()
  assert.ok(!collectText(tree).includes('authTitle'), '取消后应关闭弹窗')
})

check('证据标签显示台账并可查看父证据', async () => {
  const tabButton = findButton(tree, 'evidenceTab')
  assert.ok(tabButton, '找不到证据标签按钮')
  tabButton.props.onClick()
  tree = root()
  runEffects()
  await new Promise((resolve) => setTimeout(resolve, 10))
  tree = root()
  runEffects()
  const text = collectText(tree)
  assert.ok(text.includes('ledgerTool'), '证据页应显示台账表头')
  assert.ok(text.includes('ledgerEvidence'), '证据页应显示证据 ID 列')
  const viewButton = findButton(tree, 'viewEvidence')
  assert.ok(viewButton, '台账行应有查看父证据按钮')
  viewButton.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 10))
  tree = root()
  runEffects()
  assert.ok(collectText(tree).includes('evidenceViewTitle'), '应打开父证据视图弹窗')
  assert.ok(collectText(tree).includes('父证据的摘要视图'), '弹窗应包含中文摘要')
  const close = findButton(tree, 'closeDialog')
  if (close) close.props.onClick()
  tree = root()
  runEffects()
})

check('分析标签渲染配方/对比/批量/未解', async () => {
  const tabButton = findButton(tree, 'analysisTab')
  assert.ok(tabButton, '找不到分析标签按钮')
  tabButton.props.onClick()
  tree = root()
  runEffects()
  await new Promise((resolve) => setTimeout(resolve, 10))
  tree = root()
  runEffects()
  const text = collectText(tree)
  for (const key of ['recipes', 'deepCoverage', 'diffFunctions', 'batchAnalyze', 'annotatePlan', 'unknowns']) {
    assert.ok(text.includes(key), `分析页缺少「${key}」`)
  }
  assert.ok(text.includes('deepAnalyzed'), '分析页应显示覆盖进度')
})

check('函数页渲染 CFG 基本块', async () => {
  const tabButton = findButton(tree, 'functions')
  assert.ok(tabButton, '找不到函数标签')
  tabButton.props.onClick()
  tree = root()
  runEffects()
  await new Promise((resolve) => setTimeout(resolve, 10))
  tree = root()
  runEffects()
  const row = findButtonContaining(tree, 'main')
  assert.ok(row, '找不到函数行')
  row.props.onClick()
  tree = root()
  runEffects()
  await new Promise((resolve) => setTimeout(resolve, 10))
  tree = root()
  runEffects()
  const cfgTab = findButton(tree, 'cfg')
  assert.ok(cfgTab, '找不到 CFG 子标签')
  cfgTab.props.onClick()
  tree = root()
  runEffects()
  await new Promise((resolve) => setTimeout(resolve, 10))
  tree = root()
  runEffects()
  const text = collectText(tree)
  assert.ok(text.includes('0x1010') || text.includes('cfgBlocks'), 'CFG 应渲染基本块')
})

check('数据标签渲染内存段', async () => {
  const tabButton = findButton(tree, 'data')
  assert.ok(tabButton, '找不到数据标签按钮')
  tabButton.props.onClick()
  tree = root()
  runEffects()
  await new Promise((resolve) => setTimeout(resolve, 10))
  tree = root()
  runEffects()
  const text = collectText(tree)
  assert.ok(text.includes('segments'), '数据页应显示内存段标题')
  assert.ok(text.includes('.text'), '数据页应显示段名')
  assert.ok(text.includes('r-x'), '权限对象应渲染为 r-x，而不是对象')
})

check('抓包标签显示代理状态', async () => {
  const tabButton = findButton(tree, 'proxyTab')
  assert.ok(tabButton, '找不到抓包标签')
  tabButton.props.onClick()
  tree = root()
  runEffects()
  await new Promise((resolve) => setTimeout(resolve, 10))
  tree = root()
  runEffects()
  const text = collectText(tree)
  assert.ok(text.includes('proxyTitle'), '抓包页应显示标题')
  assert.ok(text.includes('proxyNotInstalled'), '未安装时应显示提示')
})

check('切到物品栏可以列出工具目录', async () => {
  const tab = findButton(tree, 'palette')
  assert.ok(tab, '找不到物品栏标签按钮')
  tab.props.onClick()
  tree = root()
  runEffects()
  await new Promise((resolve) => setTimeout(resolve, 5))
  tree = root()
  runEffects()
  const text = collectText(tree)
  for (const name of ['list_procedures', 'set_comment', 'capture_adb_screen']) {
    assert.ok(text.includes(name), `目录缺少 ${name}`)
  }
  assert.ok(text.includes('read') && text.includes('write') && text.includes('system'), '缺少风险标签')
})

check('选中只读工具后可以运行并渲染结果', async () => {
  const row = findButtonContaining(tree, 'list_procedures')
  assert.ok(row, '找不到 list_procedures 行')
  row.props.onClick()
  tree = root()
  runEffects()
  await new Promise((resolve) => setTimeout(resolve, 5))
  tree = root()
  runEffects()
  const run = findButtonContaining(tree, 'runTool')
  assert.ok(run, '找不到运行按钮')
  assert.equal(run.props.disabled, false, '只读工具不应被禁用')
  run.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 10))
  tree = root()
  runEffects()
  const text = collectText(tree)
  assert.ok(text.includes('0x1000'), '结果里应出现表格数据')
  assert.ok(text.includes('ev_test'), '结果里应出现证据 ID')
  assert.equal(invoked.length, 1)
  assert.equal(invoked[0].tool, 'list_procedures')
})

check('选中写工具时被创造模式挡住，确认后开关生效', async () => {
  const row = findButtonContaining(tree, 'set_comment')
  assert.ok(row, '找不到 set_comment 行')
  row.props.onClick()
  tree = root()
  runEffects()
  await new Promise((resolve) => setTimeout(resolve, 5))
  tree = root()
  runEffects()
  let text = collectText(tree)
  assert.ok(text.includes('creativeRequired'), '应提示需要创造模式')
  const run = findButtonContaining(tree, 'runTool')
  assert.ok(run, '找不到运行按钮')
  assert.equal(run.props.disabled, true, '写工具在关闭时不应可运行')

  const enable = findButton(tree, 'goEnableCreative')
  assert.ok(enable, '找不到“去开启”按钮')
  enable.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 5))
  tree = root()
  runEffects()
  text = collectText(tree)
  assert.ok(text.includes('creativeTitle'), '应弹出创造模式确认框')
  for (const key of ['creativeCaps', 'creativeCapWrite', 'creativeCapSystem', 'creativeCapNetwork', 'creativeTtl', 'creativeTarget', 'creativeGrantHint']) {
    assert.ok(text.includes(key), `授权弹窗缺少「${key}」`)
  }

  const confirm = findButton(tree, 'creativeEnable')
  assert.ok(confirm, '找不到确认按钮')
  confirm.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 10))
  tree = root()
  runEffects()
  text = collectText(tree)
  assert.ok(text.includes('creativeOnHint'), '开启后应显示创造模式横幅')
})

check('写工具执行前弹出确认，确认后才调用', async () => {
  const row = findButtonContaining(tree, 'set_comment')
  if (row) {
    row.props.onClick()
    tree = root()
    runEffects()
    await new Promise((resolve) => setTimeout(resolve, 5))
    tree = root()
  }
  // 填必填参数（跳过顶部搜索框：它带 placeholder；comment 是 textarea）
  const inputs = []
  walk(tree, (node) => {
    if (node.tag !== 'input' && node.tag !== 'textarea') return
    if (typeof node.props.onChange !== 'function') return
    if (node.props.type === 'checkbox' || node.props.type === 'file') return
    if (node.props.placeholder) return
    inputs.push(node)
  })
  assert.ok(inputs.length >= 2, `应有至少两个参数输入框，实际 ${inputs.length}`)
  inputs[0].props.onChange({ target: { value: '0x140001000' } })
  inputs[1].props.onChange({ target: { value: 'entry point' } })
  tree = root()
  runEffects()
  await new Promise((resolve) => setTimeout(resolve, 5))
  tree = root()
  runEffects()

  const run = findButtonContaining(tree, 'runTool')
  assert.ok(run, '找不到运行按钮')
  assert.equal(run.props.disabled, false, '开启创造模式后写工具可运行')
  run.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 5))
  tree = root()
  runEffects()
  const text = collectText(tree)
  assert.ok(text.includes('creativeConfirmTitle'), '执行前应弹出确认框')

  const confirm = findButton(tree, 'confirmRun')
  assert.ok(confirm, '找不到确认执行按钮')
  confirm.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 10))
  tree = root()
  runEffects()
  assert.equal(invoked.length, 2)
  assert.equal(invoked[1].tool, 'set_comment')
  assert.equal(invoked[1].args.address, '0x140001000')
  assert.equal(invoked[1].confirm, true)
})

check('只授权 write 时 system 工具仍被挡住', async () => {
  const row = findButtonContaining(tree, 'capture_adb_screen')
  assert.ok(row, '找不到 capture_adb_screen 行')
  row.props.onClick()
  tree = root()
  runEffects()
  await new Promise((resolve) => setTimeout(resolve, 5))
  tree = root()
  runEffects()
  const text = collectText(tree)
  assert.ok(text.includes('creativeRequired'), 'system 工具在只有 write 授权时应提示需要创造模式')
  const run = findButtonContaining(tree, 'runTool')
  assert.ok(run, '找不到运行按钮')
  assert.equal(run.props.disabled, true, 'system 工具在只有 write 授权时不应可运行')
})

check('报告页包含参考实现与取舍模板', async () => {
  const tabButton = findButton(tree, 'report')
  assert.ok(tabButton, '找不到报告标签')
  tabButton.props.onClick()
  tree = root()
  runEffects()
  const text = collectText(tree)
  assert.ok(text.includes('reportTemplate'), '报告页应显示报告模板选择')
  assert.ok(text.includes('tplReference'), '报告模板应包含参考实现与取舍')
})

let failed = 0
for (const { label, fn } of checks) {
  try {
    await fn()
    console.log(`PASS  ${label}`)
  } catch (error) {
    failed += 1
    console.log(`FAIL  ${label}`)
    console.log(`      ${error?.message ?? error}`)
  }
}
for (const cleanup of cleanups) {
  try { cleanup() } catch { /* ignore */ }
}
console.log(`\n${checks.length - failed}/${checks.length} passed`)
if (failed > 0) process.exitCode = 1
