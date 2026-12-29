import { Button, Input } from './hd/controls'
import gt from 'semver/functions/gt'
import valid from 'semver/functions/valid'
import type { Usage } from './usage'
import { useState, useSyncExternalStore } from 'react'
import { ArrowRight, Check, ChevronRight, Copy, Download, FolderOpen, RefreshCw, Search, ShieldCheck } from 'lucide-react'
import { Mark } from './brand'
import { invoke, type Check as Result, type Entry, type Plugin } from './host'
import { Dialog, Notice, Switch, type Actions } from './shared'
import { describeResult, useAutoUpdateResult, useAutoUpdateSetting } from './autoUpdate'
import { ReleaseNotes } from './ReleaseNotes'
import { version as deskVersion } from '../package.json'
import './plugins.css'

type Props = Actions & {
  showDeskUpdate: () => void
  usage: Usage
  plugins: Plugin[]
  catalog: Entry[]
  index: ReturnType<typeof indexPlugins>
  checking: boolean
  checked: string
  catalogError: string
  refresh: () => void
  initial?: string
  open: (plugin: Plugin) => void
}

// Rust selects the stable or preview feed. Compare versions within that feed.
function newer(entry?: Entry, installed?: Plugin) {
  const next = valid(entry?.version)
  const current = valid(installed?.version)
  return !!next && !!current && gt(next, current)
}

function requirement(entry: Entry) {
  const min = valid(entry.minDeskVersion)
  return min && gt(min, deskVersion) ? '需 HD ' + min + ' 或更高版本' : '需更新 HD'
}

function hasExtraPermissions(entry?: Entry, installed?: Plugin) {
  if (!entry || !installed) return false
  const current = new Set(installed.permissions ?? [])
  return (entry.permissions ?? []).some(permission => !current.has(permission))
}

export function indexPlugins(plugins: Plugin[], catalog: Entry[]) {
  const entries = new Map(catalog.map(t => [t.id, t]))
  const installed = new Map(plugins.map(t => [t.id, t]))
  // Quick, batch and automatic updates all use this set. An older installed
  // version stays usable while the catalogue advertises a newer host requirement.
  const upgrades = new Set(plugins.filter(t => {
    const entry = entries.get(t.id)
    return !entry?.requiresDeskUpdate && newer(entry, t)
  }).map(t => t.id))
  const updates = plugins.filter(t => !t.locked && upgrades.has(t.id))
  return { entries, installed, upgrades, updates }
}
const statuses = new Map([['ok', '正常'], ['expiring', '即将过期'], ['invalid', '已失效'], ['unknown', '待核实']])
const verbs = { install: '安装', update: '更新', rollback: '回退', uninstall: '卸载' }
type Operation = keyof typeof verbs
const filters = ['已安装', '发现', '可更新'] as const
type Filter = typeof filters[number]

type BatchState = {
  active: boolean
  done: number
  total: number
  currentName: string
  failed: { id: string; name: string; version: string }[]
  message: string
}

export function Plugins(props: Props) {
  const { plugins, catalog, initial, checking, checked, catalogError, refresh, busy, run, open } = props
  const inUse = useSyncExternalStore(props.usage.subscribe, props.usage.snapshot)
  const [filter, choose] = useState<Filter>(initial === 'updates' ? '可更新' : '已安装')
  const [query, search] = useState('')
  const [selected, select] = useState(initial === 'updates' ? '' : initial)
  const [autoUpdate, setAutoUpdate] = useAutoUpdateSetting()
  const autoResult = useAutoUpdateResult()
  const [updatingId, setUpdatingId] = useState('')
  const [doneIds, setDoneIds] = useState<Set<string>>(() => new Set())
  const [batch, setBatch] = useState<BatchState | null>(null)
  const { entries, installed, upgrades, updates } = props.index
  const list = filter === '已安装' ? plugins : filter === '发现' ? catalog : updates
  const results = list.filter(t => [t.id, t.name, entries.get(t.id)?.label, installed.get(t.id)?.contributes?.label].join(' ')
    .toLowerCase().includes(query.trim().toLowerCase()))
  const selectedItem = selected && (installed.get(selected) || entries.get(selected))

  const eligibleUpdates = updates.filter(p => {
    const entry = entries.get(p.id)
    return !!entry && !inUse.has(p.id) && !hasExtraPermissions(entry, p)
  })

  async function installOne(id: string, version: string) {
    if (entries.get(id)?.requiresDeskUpdate) return false
    setUpdatingId(id)
    const ok = await run('plugin-update', () => invoke('hd_install', { id, version }), id)
    setUpdatingId('')
    if (ok) {
      setDoneIds(prev => new Set(prev).add(id))
      setTimeout(() => {
        setDoneIds(prev => {
          const next = new Set(prev)
          next.delete(id)
          return next
        })
      }, 2400)
    }
    return ok
  }

  async function updateBatch(targets: Plugin[]) {
    if (!targets.length || batch?.active || busy) return
    const failed: { id: string; name: string; version: string }[] = []
    let done = 0
    setBatch({ active: true, done: 0, total: targets.length, currentName: targets[0].name, failed: [], message: '' })
    for (const p of targets) {
      const entry = entries.get(p.id)
      if (!entry) continue
      setBatch({ active: true, done, total: targets.length, currentName: p.name, failed, message: '' })
      const ok = await installOne(p.id, entry.version)
      if (!ok) failed.push({ id: p.id, name: p.name, version: entry.version })
      done++
    }
    setBatch({
      active: false,
      done,
      total: targets.length,
      currentName: '',
      failed,
      message: failed.length
        ? `已更新 ${done - failed.length} 个，${failed.length} 个失败`
        : `已全部更新 ${done} 个插件`
    })
  }

  const percent = batch && batch.total > 0 ? Math.round((batch.done / batch.total) * 100) : 0

  return <article className="page">
    <header className="page-title row">
      <div className="grow"><h1>插件中心</h1>
        <p role="status" className="tabular">{checking ? '正在检查官方目录…' : checked ? '上次检查 ' + checked : '本地插件'}
          {'　'}{plugins.filter(t => t.enabled).length} 个已启用</p>
        {autoUpdate && autoResult && <p className="tabular muted auto-update-status">{describeResult(autoResult)}</p>}
      </div>
      <div className="row plugin-header-actions">
        <label className="row auto-update-toggle" title="发现新版时自动下载并静默安装（跳过已锁定、运行中或新增权限的插件）">
          <span>自动更新</span>
          <Switch label="自动下载并安装最新插件" checked={autoUpdate} disabled={!!busy && !batch?.active}
            change={setAutoUpdate}/>
        </label>
        {eligibleUpdates.length > 0 && <Button variant="default" size="sm" className="primary plugin-action-btn" disabled={!!busy || !!batch?.active}
          onClick={() => void updateBatch(eligibleUpdates)}>
          <Download size={14}/>全部更新 ({eligibleUpdates.length})
        </Button>}
        <Button variant="outline" size="sm" onClick={refresh} disabled={checking || !!busy}>
          <RefreshCw className={checking ? 'spin' : ''}/>检查更新
        </Button>
      </div>
    </header>
    {batch && <section className={'plugin-progress-card' + (batch.failed.length ? ' has-error' : batch.active ? '' : ' is-done')} role="status">
      <div className="row">
        <strong className="grow">{batch.active
          ? `正在更新 ${batch.currentName}…`
          : batch.message}</strong>
        <span className="tabular muted">{batch.done} / {batch.total}</span>
        {!batch.active && batch.failed.length > 0 && <Button variant="ghost" size="sm" className="plain accent"
          onClick={() => {
            const retryTargets = batch.failed.map(f => installed.get(f.id)).filter((p): p is Plugin => !!p)
            void updateBatch(retryTargets)
          }}>重试失败项</Button>}
        {!batch.active && !batch.failed.length && <Button variant="ghost" size="sm" className="plain muted" onClick={() => setBatch(null)}>知道了</Button>}
      </div>
      {batch.active && <div className="plugin-progress-track"><div className="plugin-progress-fill" style={{ width: `${Math.max(8, percent)}%` }}/></div>}
    </section>}
    <Notice error={catalogError}/>
    <div className="filters row">
      {filters.map((label, i) => <button key={label} aria-pressed={filter === label} onClick={() => choose(label)}>
        {label}<small className="tabular">{[plugins, catalog, updates][i].length}</small>
      </button>)}
      <div className="grow"/>
      <label className="search row"><Search size={15}/><Input type="search" value={query}
        aria-label="搜索插件" placeholder="搜索名称或 ID" onChange={e => search(e.target.value)}/></label>
    </div>
    {!results.length && <div className="empty compact">
      {query ? <>没有匹配的插件<Button variant="outline" size="sm" onClick={() => search('')}>清空搜索</Button></>
        : checking && filter !== '已安装' ? '正在获取插件目录…'
        : filter === '已安装' ? <>还没有安装插件<Button variant="outline" size="sm" onClick={() => choose('发现')}>发现插件</Button></>
        : catalogError ? '无法确认目录，请重新检查。' : filter === '可更新' ? '暂无可用更新' : '目录暂时为空'}
    </div>}
    {results.map(item => {
      const p = installed.get(item.id), entry = entries.get(item.id), upgrade = upgrades.has(item.id)
      const blocked = entry?.requiresDeskUpdate && (!p || newer(entry, p) || p.error)
      const running = inUse.has(item.id)
      const extraPerm = hasExtraPermissions(entry, p)
      const isUpdating = updatingId === item.id
      const isDone = doneIds.has(item.id)
      const quickUpdate = !!p && upgrade && !p.locked && !running && !extraPerm && !!entry
      return <section key={item.id} className="plugin-item row">
        <Mark id={item.id} size={36}/>
        <div className="grow">
          <div className="row wrap"><strong>{item.name}</strong>{p?.builtin && <span className="tag">内置</span>}
            {p?.locked && <span className="tag">已锁定</span>}
            {blocked && <span className="tag tag-warn">{requirement(entry)}</span>}
            {extraPerm && upgrade && <span className="tag tag-warn">新增权限</span>}
          </div>
          <div className="row wrap meta tabular">
            <span>v{p?.version ?? item.version}</span>
            {(upgrade || (p && blocked)) && <span className="accent row"><ArrowRight size={13}/>v{entry?.version}</span>}
            {p && <span>{p.enabled ? '已启用' : '已停用'}</span>}
            {p?.contributes?.background && <span>后台服务</span>}
            {p?.error && <span className="warning">{p.error}</span>}
            {running && <span className="accent">请先关闭此插件的终端</span>}
          </div>
        </div>
        {p?.enabled && <Button variant="ghost" size="sm" className="plain open-tool" onClick={() => open(p)}>打开</Button>}
        {p && <Switch label={'启用 ' + p.name} checked={p.enabled} disabled={!!busy || running}
          change={enabled => void run('toggle', () => invoke('hd_toggle', { id: p.id, enabled }), p.id)}/>}
        {quickUpdate && entry && <Button variant="default" size="sm" className="primary plugin-action-btn" disabled={!!busy}
          onClick={() => void installOne(p.id, entry.version)}>
          {isUpdating ? <><RefreshCw size={13} className="spin"/>更新中…</>
            : isDone ? <><Check size={13}/>已更新</>
            : <>更新</>}
        </Button>}
        {blocked && !p && <Button variant="default" size="sm" className="primary" disabled={!!busy} onClick={props.showDeskUpdate}>更新 HD</Button>}
        <Button variant="outline" size="sm" className={(!p && !blocked) || (upgrade && p && !p.locked && !running && extraPerm) ? 'primary' : ''}
          onClick={() => select(item.id)} aria-label={'管理 ' + item.name}>
          {!p ? (blocked ? '详情' : '安装') : extraPerm && upgrade ? '审核更新' : '管理'}<ChevronRight/>
        </Button>
      </section>
    })}
    {selectedItem && <Details {...props} running={inUse.has(selectedItem.id)} key={JSON.stringify([selectedItem.id, entries.get(selectedItem.id)])} p={installed.get(selectedItem.id)}
      entry={entries.get(selectedItem.id)} close={() => select('')}/>}
  </article>
}

function Details({ p, entry, busy, run, close, error, running, showDeskUpdate }: Actions & {
  showDeskUpdate: () => void
  running: boolean; p?: Plugin; entry?: Entry; close: () => void
}) {
  const [op, confirm] = useState<Operation>()
  const [check, result] = useState<Result>()
  const [diagnosticsStatus, setDiagnosticsStatus] = useState('')
  const { id, name } = (p ?? entry)!
  const blocked = entry?.requiresDeskUpdate && (!p || newer(entry, p) || p.error)
  const canInstall = !!entry && !entry.requiresDeskUpdate && (!p || (newer(entry, p) && !p.locked))
  const current = p?.permissions ?? []
  const next = entry?.permissions ?? []
  const extra = canInstall || blocked ? next.filter(value => !current.includes(value)) : []
  async function apply(action: Operation) {
    const ok = await run(action === 'update' ? 'plugin-update' : action, () => {
      if (action === 'uninstall') return invoke('hd_uninstall', { id })
      if (action === 'rollback') return invoke('hd_rollback', { id })
      if (!entry || !canInstall) throw Error('此版本不可安装，请重新检查。')
      return invoke('hd_install', { id, version: entry.version })
    }, id)
    if (ok) close()
  }
  async function diagnostics(action: 'open-logs' | 'copy') {
    setDiagnosticsStatus('')
    await run('diagnostics', async () => setDiagnosticsStatus(await invoke('hd_plugin_diagnostics', { id, action })))
  }
  return <Dialog title={name} close={close} busy={!!busy}>
    <div className="sheet-body">
      <div className="row"><Mark id={id} size={34}/><div className="grow"><strong>{id}</strong>
        <p className="tabular">{p ? (p.builtin ? '内置' : '已安装') + ' v' + p.version : '尚未安装'}
          {entry && <span>　目录 v{entry.version}</span>}</p></div>
      </div>
      {blocked && <p className="warning" role="status">
        {requirement(entry)}，当前 HD {deskVersion}。{p && p.enabled ? '已安装的版本仍可使用。' : '更新并重启后即可重新检查安装条件。'}
      </p>}
      {p && <>
        <div className="setting row"><div className="grow"><strong>锁定当前版本</strong>
          <p>锁定后无法更新，需要先解除锁定。</p></div>
          <Switch label="锁定当前版本" disabled={!!busy || !!op} checked={p.locked}
            change={locked => void run('lock', () => invoke('hd_lock', { id, locked }))}/>
        </div>
        <div className="setting row">
          <div className="grow"><strong>{p.gui ? '图形界面' : '终端入口'}</strong>
            {check && <p role="status">{statuses.get(check.status) ?? check.status}　{check.message}</p>}
          </div>
          <Button variant="outline" size="sm" disabled={!!busy || !p.enabled} onClick={() => run('check', async () => result(await invoke('hd_check', { id })))}>
            <Check/>{busy === 'check' ? '检查中…' : '检查状态'}
          </Button>
        </div>
        <div className="setting">
          <div className="row wrap">
            <Button variant="outline" size="sm" type="button" disabled={!!busy} onClick={() => diagnostics('open-logs')}><FolderOpen/>打开插件日志目录</Button>
            <Button variant="outline" size="sm" type="button" disabled={!!busy} onClick={() => diagnostics('copy')}><Copy/>复制诊断信息</Button>
          </div>
          {diagnosticsStatus && <p role="status">{diagnosticsStatus}</p>}
        </div>
      </>}
      <h3 className="row"><ShieldCheck size={16}/>声明的权限</h3>
      <div className="row wrap">
        {current.map(permission => <code key={permission}>{permission}</code>)}
        {extra.map(permission => <code className="accent" key={permission}>新增 {permission}</code>)}
        {!extra.length && !current.length && <p>未声明权限</p>}
      </div>
      {entry && <><h3>v{entry.version} 更新说明</h3>
        <ReleaseNotes notes={entry.notes}/></>}
      {running && <p role="status" className="warning">请先关闭此插件的所有终端，再变更或移除版本。</p>}
      <Notice error={error}/>
    </div>
    {op && <p className="warning" role="status">
      {op === 'uninstall' ? '卸载将移除当前插件。请先保存工作，并确认已备份重要配置。'
        : op === 'rollback' ? '将尝试恢复上一个可用版本。请先保存当前工作。'
        : <>{op === 'update' && <>更新后将关闭旧版页面，请先保存工作。<br/></>}
          请核对版本和权限。受信任的本机程序能以当前用户身份运行。</>}
    </p>}
    <footer>{op ? <>
      <Button variant="outline" size="sm" disabled={!!busy} onClick={() => confirm(undefined)}>取消</Button>
      <Button variant="outline" size="sm" className={op === 'uninstall' ? 'danger' : 'primary'} disabled={!!busy || running}
        onClick={() => apply(op)}>{busy ? '处理中…' : '确认' + verbs[op]}</Button>
    </> : <>
      {p && !p.builtin && <Button variant="ghost" size="sm" className="plain warning" disabled={!!busy || p.locked || running} onClick={() => confirm('uninstall')}>卸载</Button>}
      <div className="grow"/>
      {p && <Button variant="outline" size="sm" disabled={!!busy || p.locked || running} onClick={() => confirm('rollback')}>回退版本</Button>}
      {blocked && <Button variant="default" size="sm" className="primary" disabled={!!busy} onClick={showDeskUpdate}>更新 HD</Button>}
      {canInstall && <Button variant="default" size="sm" className="primary" disabled={!!busy || running} onClick={() => confirm(p ? 'update' : 'install')}>
        {p ? '更新至' : '安装'} v{entry.version}
      </Button>}
    </>}</footer>
  </Dialog>
}
