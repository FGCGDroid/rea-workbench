import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const memory = new Map()

function statusFile() {
  const home = process.env.DSH_HOME && process.env.DSH_HOME.trim() !== ''
    ? process.env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  return join(home, 'rea-workbench', 'gate-status.json')
}

function readDisk() {
  try {
    const raw = readFileSync(statusFile(), 'utf8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/** 记录门禁挂载/降级/失败状态；写盘失败不能影响门禁本身。 */
export function setGateStatus(gate, value) {
  const entry = {
    gate,
    status: 'ok',
    mode: null,
    reason: null,
    ...value,
    updatedAt: new Date().toISOString(),
  }
  memory.set(gate, entry)
  try {
    const path = statusFile()
    const disk = readDisk()
    disk[gate] = entry
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify(disk, null, 2))
  } catch {
    /* 状态展示失败不能反过来阻断预设 */
  }
  return entry
}

/** 合并磁盘与进程内状态，供 rea_workbench status / 工作台横幅读取。 */
export function getGateStatuses() {
  const merged = new Map(Object.entries(readDisk()))
  for (const [gate, entry] of memory) merged.set(gate, entry)
  return [...merged.values()].sort((a, b) => String(a.gate).localeCompare(String(b.gate)))
}
