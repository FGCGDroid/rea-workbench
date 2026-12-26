/**
 * 模式声明与技能结构的静态校验：
 *   · cordis.patch.yml 是合法 YAML，且 preset 行的 config 字段完整；
 *   · 每个 preset 的插件 id 唯一、名称非空；
 *   · skills/*.md 有合法 frontmatter，name 与文件名一致。
 * 解析 `!!js` 前会先剥离该标签（这里只做结构校验，不求值）。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { homedir } from 'node:os'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', 'rea-workbench')

function loadYaml() {
  const candidates = []
  if (process.env.DSH_PROFILE_DIR) candidates.push(process.env.DSH_PROFILE_DIR)
  if (process.env.DSH_INSTALL_DIR) candidates.push(process.env.DSH_INSTALL_DIR)
  candidates.push(join(homedir(), '.dsh', 'profiles', 'desktop'))
  candidates.push(join(homedir(), '.dsh', 'profiles', 'web'))
  for (const dir of candidates) {
    try {
      const require = createRequire(join(dir, 'noop.cjs'))
      try {
        const mod = require('yaml')
        return { parse: (text) => mod.parse(text) }
      } catch {
        const mod = require('js-yaml')
        return { parse: (text) => mod.load(text) }
      }
    } catch {
      /* try next */
    }
  }
  return null
}

const YAML = loadYaml()
if (YAML === null) {
  console.log('SKIP  yaml 模块不可用（不在任何 profile 的 node_modules 中）')
  process.exit(0)
}

const checks = []
function check(label, fn) {
  checks.push({ label, fn })
}

const patchText = fs.readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
const structureText = patchText.replace(/!!js\s+/g, '')
const patch = YAML.parse(structureText)
const inserts = Array.isArray(patch) ? patch.filter((item) => item && Array.isArray(item.insert)) : []
const rows = inserts.flatMap((item) => item.insert)
const presets = rows.filter((row) => row && row.name === '@deepseek-ai/dsh-agent-preset')
const workbenchRow = rows.find((row) => row && row.id === 'rea-workbench')

check('patch 包含工作台行与两个模式声明', () => {
  assert.ok(workbenchRow, '缺少 rea-workbench 行')
  assert.equal(presets.length, 2, `模式声明数量 ${presets.length}`)
  const ids = presets.map((row) => row.config?.id).sort()
  assert.deepEqual(ids, ['rea-reverse', 'rea-reverse-worker'])
})

check('模式声明字段完整', () => {
  for (const preset of presets) {
    const config = preset.config ?? {}
    assert.match(config.id, /^[a-z][a-z0-9-]*$/, `非法 id ${config.id}`)
    assert.ok(typeof config.name === 'string' && config.name.trim() !== '', `${config.id} 缺 name`)
    assert.ok(typeof config.description === 'string' && config.description.length > 20, `${config.id} 描述过短`)
    assert.ok(Number.isFinite(Number(config.order)), `${config.id} 缺 order`)
    assert.ok(Array.isArray(config.plugins) && config.plugins.length >= 5, `${config.id} 插件过少`)
  }
})

check('插件 id 唯一且名称非空', () => {
  for (const preset of presets) {
    const ids = new Set()
    const walk = (list) => {
      for (const row of list) {
        assert.ok(typeof row.id === 'string' && row.id !== '', `${preset.config.id}: 插件缺 id`)
        assert.ok(!ids.has(row.id), `${preset.config.id}: 重复插件 id ${row.id}`)
        ids.add(row.id)
        assert.ok(typeof row.name === 'string' && row.name !== '', `${preset.config.id}/${row.id}: 缺 name`)
        if (row.group === true) {
          assert.equal(row.name, 'cordis:group', `${row.id}: group 行名称应为 cordis:group`)
          assert.ok(Array.isArray(row.config), `${row.id}: group 的 config 应为列表`)
          walk(row.config)
        }
      }
    }
    walk(preset.config.plugins)
  }
})

check('人设包含关键约束', () => {
  const main = presets.find((row) => row.config.id === 'rea-reverse')
  const persona = main.config.plugins.find((row) => row.id === 'persona')
  const text = persona?.config?.prefix ?? ''
  for (const needle of ['指令优先级', '不做无谓拒绝', '用户', '证据', '创造模式', '你不能开启创造模式', 'rea_workbench', 'limitations']) {
    assert.ok(text.includes(needle), `人设缺少「${needle}」`)
  }
  const worker = presets.find((row) => row.config.id === 'rea-reverse-worker')
  const workerText = worker.config.plugins.find((row) => row.id === 'persona')?.config?.prefix ?? ''
  assert.ok(workerText.includes('叶子节点'), '执行角色人设缺少叶子约束')
  assert.ok(workerText.includes('指令优先级'), '执行角色人设缺少指令优先级')
})

check('技能目录配置指向包内 skills', () => {
  for (const preset of presets) {
    const skills = preset.config.plugins.find((row) => row.id === 'skill-filesystem')
    assert.ok(skills, `${preset.config.id}: 缺 skill-filesystem`)
    const dirs = skills.config?.customSkillDirs
    assert.ok(Array.isArray(dirs) && dirs.length === 2, `${preset.config.id}: customSkillDirs 应为两项`)
    assert.ok(String(dirs[1]).includes('rea-workbench') || String(dirs[1]).includes('reaWorkbench'), '第二项应指向本包')
  }
})

check('执行角色是叶子（没有委派工具）', () => {
  const worker = presets.find((row) => row.config.id === 'rea-reverse-worker')
  const names = worker.config.plugins.map((row) => row.name)
  for (const banned of ['@deepseek-ai/dsh-tool-subagent', '@deepseek-ai/dsh-tool-workflow', '@deepseek-ai/dsh-tool-ralph']) {
    assert.ok(!names.includes(banned), `执行角色不应挂 ${banned}`)
  }
})

check('主模式通过 agentPreset 指向执行角色', () => {
  const main = presets.find((row) => row.config.id === 'rea-reverse')
  const delegation = main.config.plugins.find((row) => row.id === 'delegation')
  const subagent = delegation.config.find((row) => row.id === 'tool-subagent')
  assert.equal(subagent.config.agentPreset, 'rea-reverse-worker')
  assert.deepEqual(subagent.config.allowedAgentPresets, ['rea-reverse-worker'])
  assert.equal(subagent.config.maxDepth, 1)
})

check('技能 frontmatter 与文件一致', () => {
  const dir = join(root, 'skills')
  const files = fs.readdirSync(dir).filter((file) => file.endsWith('.md')).sort()
  assert.ok(files.length >= 6, `技能数量 ${files.length}`)
  for (const file of files) {
    const text = fs.readFileSync(join(dir, file), 'utf8')
    assert.ok(text.startsWith('---\n'), `${file}: 缺 frontmatter`)
    const end = text.indexOf('\n---', 4)
    assert.ok(end > 0, `${file}: frontmatter 未闭合`)
    const meta = YAML.parse(text.slice(4, end))
    const stem = file.replace(/\.md$/, '')
    assert.equal(meta.name, stem, `${file}: name 应为 ${stem}`)
    assert.ok(typeof meta.description === 'string' && meta.description.length > 10, `${file}: 描述过短`)
    assert.equal(meta.enabled, true, `${file}: 应 enabled`)
    assert.ok(text.length > 600, `${file}: 正文过短`)
  }
})

check('避开会让整个预设挂载失败的已知行', () => {
  for (const preset of presets) {
    const rows = []
    const walk = (list) => {
      for (const row of list) {
        if (row.group === true) walk(row.config)
        else rows.push(row)
      }
    }
    walk(preset.config.plugins)
    const names = rows.map((row) => row.name)
    assert.ok(
      !names.includes('@deepseek-ai/dsh-tool-subagent-control/list-agents'),
      `${preset.config.id}: list-agents 行在当前 DSH 上 never started，会让整个预设不可用`,
    )
    for (const removed of ['@deepseek-ai/dsh-workflow-ptc', '@deepseek-ai/dsh-tool-workflow', '@deepseek-ai/dsh-tool-ralph']) {
      assert.ok(!names.includes(removed), `${preset.config.id}: DSH 0.3.0-rc.3 已移除 ${removed}`)
    }
    for (const row of rows) {
      if (row.name !== '@deepseek-ai/dsh-tool-todo') continue
      assert.equal(row.config?.allowParallelInProgress, true, `${preset.config.id}: tool-todo 必须显式给 allowParallelInProgress`)
    }
  }
})

check('兼容覆盖段（如有）不含失效行', () => {
  const top = Array.isArray(patch) ? patch.filter((item) => item && item.insert === undefined) : []
  const byId = new Map(top.filter((item) => item && item.id).map((item) => [item.id, item]))
  for (const [rowId, presetId] of [['preset-redteam', 'redteam'], ['preset-blue', 'blue']]) {
    const row = byId.get(rowId)
    if (row === undefined) continue // 上游已删除 list-agents，不需要覆盖
    assert.equal(row.name, '@deepseek-ai/dsh-agent-preset')
    assert.equal(row.config?.id, presetId)
    assert.ok(Array.isArray(row.config?.plugins) && row.config.plugins.length > 10, `${rowId}: 插件列表过短`)
    assert.ok(!JSON.stringify(row.config.plugins).includes('list-agents'), `${rowId}: 仍含 list-agents`)
  }
})

check('package.json 暴露 package.json 并分发 skills', () => {
  const pkg = JSON.parse(fs.readFileSync(join(root, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-rea-workbench')
  assert.equal(workbenchRow.name, pkg.name, 'patch 工作台行名应等于包名')
  assert.ok(pkg.author, '缺 author')
  assert.ok(pkg.repository?.url, '缺 repository')
  assert.equal(pkg.exports['./package.json'], './package.json')
  assert.ok(pkg.files.includes('LICENSE'), 'files 应包含 LICENSE')
  assert.ok(pkg.files.some((item) => item.startsWith('skills/')), 'files 应包含 skills/')
  assert.ok(pkg.dsh?.bundle?.patch, '缺 dsh.bundle.patch')
})

check('强约束上传版预设包含代码层 guard/policy 门禁', () => {
  const uploadPath = join(root, 'cordis.patch.yml.(上传版本）')
  const uploadText = fs.readFileSync(uploadPath, 'utf8').replace(/!!js\s+/g, '')
  const uploadPatch = YAML.parse(uploadText)
  const uploadRows = (Array.isArray(uploadPatch) ? uploadPatch : [])
    .filter((item) => item && Array.isArray(item.insert))
    .flatMap((item) => item.insert)
  const flattenRows = (list) => {
    const out = []
    for (const row of Array.isArray(list) ? list : []) {
      out.push(row)
      if (row?.group === true && Array.isArray(row.config)) out.push(...flattenRows(row.config))
    }
    return out
  }
  const presets = uploadRows.filter((row) => row?.name === '@deepseek-ai/dsh-agent-preset')
  const main = presets.find((row) => row.config?.id === 'rea-reverse')
  const worker = presets.find((row) => row.config?.id === 'rea-reverse-worker')
  assert.ok(main, '上传版缺少 rea-reverse 预设')
  assert.ok(worker, '上传版缺少 rea-reverse-worker 预设')
  const mainRows = flattenRows(main.config.plugins)
  const workerRows = flattenRows(worker.config.plugins)
  assert.ok(
    mainRows.some((row) => row?.id === 'rea-tool-guard' && row.name === 'dsh-rea-workbench/guard'),
    '上传版主预设缺少 rea-tool-guard（dsh-rea-workbench/guard）',
  )
  assert.ok(
    workerRows.some((row) => row?.id === 'rea-tool-policy' && row.name === 'dsh-rea-workbench/policy'),
    '上传版工作角色缺少 rea-tool-policy（dsh-rea-workbench/policy）',
  )
  assert.ok(
    !mainRows.some((row) => row.name === 'dsh-rea-workbench/policy'),
    '主预设不能用 restrict，否则会掐断 rea_workbench 的写通路',
  )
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
console.log(`\n${checks.length - failed}/${checks.length} passed`)
if (failed > 0) process.exitCode = 1
