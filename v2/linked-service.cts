'use strict'
// A coordinator can only talk to the two participants resolved by the native host.
import type { LinkedTask, Selection } from '../v2-ui/src/linkedTask'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { existsSync } from 'node:fs'

type Source = 'git' | 'session'
type Roots = Record<Source, string>
type Peer = { call(method: string, ...args: unknown[]): Promise<unknown>; close(): void }
type Pending = { resolve(value: unknown): void; reject(error: Error): void; timer: NodeJS.Timeout }
type Review = { folder: string; id: string } | { agent: string; id: string }
type Coordinator = {
  readonly state?: LinkedTask
  gate(action: string, token: unknown): Promise<unknown>
  progress(items: unknown[]): void
  counts(folder: string): Promise<Record<string, { total: number; active: boolean }>>
  review(source: Source, data: Review): Promise<void>
  execute(args: Selection): Promise<void>
}
type Request = { protocol: number; id: string } & (
  | { method?: undefined; value?: unknown; error?: string }
  | { method: '$hello' | 'state'; args: unknown[] }
  | { method: 'init'; args: [Roots] }
  | { method: 'counts'; args: [{ folder: string }, Source] }
  | { method: 'review'; args: [Review, Source] }
  | { method: 'execute'; args: [Selection, 'host'] }
)
type CoordinatorModule = {
  createLinked(options: {
    notify(): void
    call(source: Source, method: string, ...args: unknown[]): Promise<unknown>
  }): Coordinator
}
const send = (msg: unknown) => process.stdout.write(JSON.stringify(msg) + '\n')
const requests = new Map<string, Pending>()
const peers = new Map<Source, Peer>()
const coordinator = (require('./linked.cjs') as CoordinatorModule).createLinked({
  notify() {
    send({ event: 'linked', value: coordinator.state })
  },
  call(source, method, ...args) {
    const peer = peers.get(source)
    if (!peer) throw Error('关联插件未就绪')
    return peer.call(method, ...args)
  },
})
async function init(roots: Roots) {
  if (peers.size) throw Error('重复初始化')
  for (const source of ['git', 'session'] as const) {
    const root = roots[source],
      manifest = require(join(root, 'plugin.json'))
    const expected = source === 'git' ? 'git-branch-manager' : 'harness-sessions'
    if (manifest.id !== expected || manifest.protocol !== 2 || manifest.contributes.linkedCleanup !== 1)
      throw Error('不支持关联审查')
    const service = join(root, 'runtime/service.cjs')
    if (!existsSync(service)) throw Error('此版本的插件暂不支持关联审查')
    peers.set(
      source,
      await require(service).connect({
        root,
        manifest,
        worker: join(root, 'runtime/worker.cjs'),
        event(name: string, value: { items: unknown[] }) {
          if (source === 'git' && name === 'cleanup-progress') coordinator.progress(value.items)
        },
        failed: () => process.exit(1),
        native(action: string, value: unknown) {
          if (source === 'git' && ['linked-archive', 'linked-check'].includes(action))
            return coordinator.gate(action, value)
          if (action !== 'confirm') throw Error('关联任务无权执行该操作')
          return new Promise((resolve, reject) => {
            const id = randomUUID()
            const timer = setTimeout(() => {
              requests.delete(id)
              reject(Error('等待确认超时'))
            }, 120000)
            requests.set(id, { resolve, reject, timer })
            send({ id, action, value })
          })
        },
      }),
    )
  }
}
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
lines.on('close', () => {
  for (const p of peers.values()) p.close()
  process.exit(0)
})
lines.on('line', async (line) => {
  let id: string | undefined
  try {
    const msg: Request = JSON.parse(line)
    id = msg.id
    if (msg.protocol !== 2 || typeof id !== 'string') throw Error('协议错误')
    if (!msg.method) {
      const job = requests.get(id)
      if (!job) return
      clearTimeout(job.timer)
      requests.delete(id)
      return msg.error ? job.reject(Error(msg.error)) : job.resolve(msg.value)
    }
    let value
    switch (msg.method) {
      case '$hello':
        value = { protocol: 2, id: 'harness-desk' }
        break
      case 'init':
        await init(msg.args[0])
        break
      case 'state':
        value = coordinator.state
        break
      case 'counts':
        value = await coordinator.counts(msg.args[0].folder)
        break
      case 'review':
        await coordinator.review(msg.args[1], msg.args[0])
        break
      case 'execute':
        await coordinator.execute(msg.args[0])
        break
      default:
        throw Error('不支持的操作')
    }
    send({ id, value: value ?? null })
  } catch (e) {
    send({ id, error: e instanceof Error ? e.message : '协议错误' })
  }
})
