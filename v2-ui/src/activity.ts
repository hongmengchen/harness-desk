import { invoke } from './host'

type Activity = 'attention' | 'waiting' | 'sync-error' | 'service-error' | 'credential'
export type Signal = { id: string; status: Activity; at: number }
export const titles: Record<Activity, string> = {
  attention: '有新会话提醒',
  waiting: '等待操作',
  'sync-error': '同步失败',
  'service-error': '服务异常',
  credential: '凭据需要检查',
}
export const tools: Record<string, string> = {
  'harness-sessions': '会话',
  'git-branch-manager': 'Git 分支',
  'harness-local': '本地服务',
  'harness-connect': '设备互联',
  'kube-token': 'Kubernetes',
  'npm-token': 'npm',
  'argo-token': 'Argo CD',
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}
function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

// Derive status in the main window. No labels, paths, titles or dynamic content
// from a plugin cross the activity window boundary.
export function statusFor(id: string, method: string, payload: unknown): Activity | 'clear' | undefined {
  const value = record(payload)
  if (method === 'alert') {
    if (id === 'harness-sessions') return record(value.data).live === 'waiting' ? 'waiting' : 'attention'
    if (['kube-token', 'npm-token', 'argo-token'].includes(id)) return 'credential'
  }
  if (id === 'git-branch-manager' && method === 'sync-failed') return 'sync-error'
  if (id === 'git-branch-manager' && ['state', 'initial', 'sync', 'toggle', 'cleanup-refresh'].includes(method)) {
    const jobs = record(value.state ?? value).jobs
    if (jobs && typeof jobs === 'object')
      return Object.values(jobs).some((job) => Number(record(job).failures) > 0) ? 'sync-error' : 'clear'
  }
  if (id === 'harness-local' && method === 'list' && Array.isArray(value.envs)) {
    const error = (x: unknown) =>
      ['unhealthy', 'crashed', 'issue', 'orphaned', 'error'].includes(String(record(x).state))
    return value.envs.some((env) => error(env) || list(record(env).services).some(error))
      ? 'service-error'
      : 'clear'
  }
  if (id === 'harness-sessions' && method === 'harness-overview' && Array.isArray(value.providers)) {
    const counts = value.providers.map((p) => record(record(p).counts))
    if (counts.some((x) => Number(x.waiting) > 0)) return 'waiting'
    if (counts.length > 0 && counts.every((x) => x.waiting === 0)) return 'clear'
  }
  if (id === 'npm-token' && method === 'check' && Array.isArray(value.items)) {
    const reports = value.items.map((item) => record(record(item).report))
    if (reports.some((r) => r.expired === true || r.revoked === true || r.valid === false)) return 'credential'
    if (reports.every((r) => r.valid === true)) return 'clear'
  }
  if (id === 'kube-token' && method === 'list' && Array.isArray(value.entries)) {
    const expiries = value.entries.map((item) => Number(record(item).expiresAt)).filter((n) => n > 0)
    if (expiries.some((at) => at <= Date.now() + 10 * 60_000)) return 'credential'
    if (expiries.length && !list(value.errors).length) return 'clear'
  }
  if (id === 'argo-token' && method === 'set' && value.verified) return 'clear'
  if (['kube-token', 'npm-token', 'argo-token'].includes(id) && ['check', 'verify'].includes(method)) {
    if (value.status === 'ok') return 'clear'
    if (['expiring', 'invalid'].includes(String(value.status))) return 'credential'
  }
}

// Only update the timestamp when a signal changes or a new notification arrives.
const previous = new Map<string, string>()
export function report(id: string, method: string, value?: unknown) {
  if (!Object.hasOwn(tools, id)) return
  const status = method === 'clear' ? 'clear' : statusFor(id, method, value)
  if (!status || (previous.get(id) === status && method !== 'alert')) return
  previous.set(id, status)
  void invoke('monitor_record', { id, status }).catch(() => previous.delete(id))
}
