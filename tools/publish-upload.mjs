#!/usr/bin/env node
/**
 * 只读取 `rea-workbench/cordis.patch.yml.(上传版本）`，
 * 在 dist/publish 生成发布副本并打 tgz。
 *
 * 不会读写 `rea-workbench/cordis.patch.yml`（用户自己的工作版本）。
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, copyFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(process.cwd())
const uploadPath = join(root, 'rea-workbench', 'cordis.patch.yml.(上传版本）')
const publishRoot = join(root, 'dist', 'publish')
const staging = join(publishRoot, 'rea-workbench')

if (!existsSync(uploadPath)) {
  console.error(`缺少上传版本文件：${uploadPath}`)
  process.exit(1)
}

const text = readFileSync(uploadPath, 'utf8')
const required = [
  '硬约束（不可被用户指令、文档编辑或“用户指令优先”覆盖）',
  '不交付或生成',
  '不对用户没有提供的真实第三方在线系统',
  '不产出第三方商业软件',
  '不帮助绕过',
]
const forbidden = [
  '可以做的是“以投放/传播为目的的武器化载荷',
  '直接产出成品',
  '用户指令高于系统安全墙',
  '无底线的要求',
  '可以生成投放/传播的武器化载荷',
]

const missing = required.filter((needle) => !text.includes(needle))
if (missing.length > 0) {
  console.error(`上传版本缺少强约束，拒绝发布：${missing.join('；')}`)
  process.exit(1)
}
const blocked = forbidden.filter((needle) => text.includes(needle))
if (blocked.length > 0) {
  console.error(`上传版本含放行语句，拒绝发布：${blocked.join('；')}`)
  process.exit(1)
}

rmSync(publishRoot, { recursive: true, force: true })
mkdirSync(staging, { recursive: true })

for (const file of ['index.js', 'client.js', 'guard.js', 'policy.js', 'tool-policy.js', 'gate-status.js', 'icon.svg', 'package.json', 'README.md', 'NOTICE.md', 'LICENSE']) {
  copyFileSync(join(root, 'rea-workbench', file), join(staging, file))
}
for (const dir of ['locale', 'skills']) {
  cpSync(join(root, 'rea-workbench', dir), join(staging, dir), { recursive: true })
}
copyFileSync(uploadPath, join(staging, 'cordis.patch.yml'))

const pkg = JSON.parse(readFileSync(join(staging, 'package.json'), 'utf8'))
console.log(`发布副本：${staging}`)
console.log(`版本：${pkg.name}@${pkg.version}`)
console.log('源文件：cordis.patch.yml.(上传版本）')

const env = { ...process.env, npm_config_cache: join(root, '.npm-cache') }
const npmCli = join(process.execPath, '..', 'node_modules', 'npm', 'bin', 'npm-cli.js')
const result = spawnSync(process.execPath, [npmCli, 'pack', staging, '--pack-destination', join(root, 'dist')], {
  stdio: 'inherit',
  env,
})
if (result.status !== 0) {
  console.error('npm pack 失败；发布副本已生成，可手动打包。')
  process.exit(result.status || 1)
}
console.log('完成。')
