import { useEffect, useRef, useSyncExternalStore } from 'react'
import { invoke, type Plugin } from './host'
import type { indexPlugins } from './Plugins'
import type { Usage } from './usage'
import type { Run } from './shared'

// Auto-update lives at application level (App mounts <useAutoUpdater/>), so safe updates are
// installed whenever HD is open - not only while the plugin center page happens to be mounted.
const SETTING_KEY = 'hd-auto-update-plugins'
const RESULT_KEY = 'hd-auto-update-last'

export type AutoUpdateResult = {
  at: number
  installed: string[]
  failed: string[]
  skipped: { name: string; reason: string }[]
}

const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function readAutoUpdate(): boolean {
  try {
    const raw = localStorage.getItem(SETTING_KEY)
    return raw === null ? true : raw === 'true'
  } catch { return true }
}
export function writeAutoUpdate(next: boolean) {
  try { localStorage.setItem(SETTING_KEY, String(next)) } catch {}
  emit()
}

let cached: { raw: string | null; value: AutoUpdateResult | null } = { raw: null, value: null }
function readResult(): AutoUpdateResult | null {
  let raw: string | null = null
  try { raw = localStorage.getItem(RESULT_KEY) } catch {}
  if (raw === cached.raw) return cached.value
  let value: AutoUpdateResult | null = null
  try { value = raw ? JSON.parse(raw) : null } catch {}
  cached = { raw, value }
  return value
}
function writeResult(value: AutoUpdateResult) {
  try { localStorage.setItem(RESULT_KEY, JSON.stringify(value)) } catch {}
  emit()
}

export const useAutoUpdateSetting = () =>
  [useSyncExternalStore(subscribe, readAutoUpdate), writeAutoUpdate] as const
export const useAutoUpdateResult = () => useSyncExternalStore(subscribe, readResult)

export function describeResult(r: AutoUpdateResult | null): string {
  if (!r) return ''
  const parts: string[] = []
  if (r.installed.length) parts.push(`已更新 ${r.installed.join('、')}`)
  if (r.failed.length) parts.push(`失败 ${r.failed.join('、')}`)
  if (r.skipped.length) parts.push(`需手动处理 ${r.skipped.map(s => `${s.name}（${s.reason}）`).join('、')}`)
  const when = new Date(r.at).toLocaleString('zh-CN', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  return `自动更新 ${when} · ${parts.join('；') || '已是最新'}`
}

type Index = ReturnType<typeof indexPlugins>
type Options = {
  index: Index
  usage: Usage
  run: Run
  checking: boolean
  busy: string
  ready: boolean
}

function extraPermissions(index: Index, p: Plugin) {
  const entry = index.entries.get(p.id)
  const current = new Set(p.permissions ?? [])
  return (entry?.permissions ?? []).some(permission => !current.has(permission))
}

export function useAutoUpdater({ index, usage, run, checking, busy, ready }: Options) {
  const enabled = useSyncExternalStore(subscribe, readAutoUpdate)
  const inUse = useSyncExternalStore(usage.subscribe, usage.snapshot)
  const attempted = useRef(new Set<string>())
  const running = useRef(false)
  const lastSkipped = useRef('')

  useEffect(() => { if (enabled) attempted.current.clear() }, [enabled])

  useEffect(() => {
    if (!enabled || !ready || checking || busy || running.current) return
    const candidates = [...index.installed.values()].filter(p => index.upgrades.has(p.id))
    const eligible: Plugin[] = []
    const skipped: { name: string; reason: string }[] = []
    for (const p of candidates) {
      const entry = index.entries.get(p.id)
      if (!entry) continue
      if (p.locked) skipped.push({ name: p.name, reason: '已锁定版本' })
      else if (inUse.has(p.id)) skipped.push({ name: p.name, reason: '正在使用' })
      else if (extraPermissions(index, p)) skipped.push({ name: p.name, reason: '新增权限需确认' })
      else if (!attempted.current.has(`${p.id}@${entry.version}`)) eligible.push(p)
    }
    if (!eligible.length) {
      // Record what is waiting for the user once, so the plugin center can explain it.
      const key = skipped.map(s => `${s.name}:${s.reason}`).join('|')
      if (key && key !== lastSkipped.current) {
        lastSkipped.current = key
        writeResult({ at: Date.now(), installed: [], failed: [], skipped: skipped })
      }
      return
    }
    running.current = true
    void (async () => {
      const installed: string[] = []
      const failed: string[] = []
      for (const p of eligible) {
        const entry = index.entries.get(p.id)!
        attempted.current.add(`${p.id}@${entry.version}`)
        const ok = await run('plugin-update', () => invoke('hd_install', { id: p.id, version: entry.version }), p.id)
        ;(ok ? installed : failed).push(`${p.name} ${entry.version}`)
      }
      lastSkipped.current = skipped.map(s => `${s.name}:${s.reason}`).join('|')
      running.current = false
      writeResult({ at: Date.now(), installed, failed, skipped })
    })()
  }, [enabled, ready, checking, busy, index, inUse])
}
