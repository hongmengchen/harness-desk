import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Pin, PinOff, Radio, RefreshCw, X } from 'lucide-react'
import { Mark } from './brand'
import { invoke, errorText } from './host'
import { titles, tools } from './activity'
import { Button, Tooltip } from './hd/controls'
import './activity.css'

export function Activity() {
  const [pinned, pin] = useState(true)
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const feed = useQuery({
    queryKey: ['activity'],
    queryFn: () => invoke('monitor_read'),
    refetchInterval: 5000,
    networkMode: 'always',
    retry: false,
    select: (rows) => rows.slice().sort((a, b) => b.at - a.at),
  })
  async function run(fn: () => Promise<unknown>) {
    if (busy) return
    wait(true)
    fail('')
    try {
      await fn()
    } catch (reason) {
      fail(errorText(reason))
    } finally {
      wait(false)
    }
  }
  const label = pinned ? '取消置顶' : '窗口置顶'
  return (
    <main className="hd-activity">
      <header>
        <Radio size={17} />
        <h1>动态</h1>
        <Tooltip text={label}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={label}
            aria-pressed={pinned}
            disabled={busy}
            onClick={() =>
              run(async () => {
                await invoke('monitor_pin', { pinned: !pinned })
                pin(!pinned)
              })
            }
          >
            {pinned ? <Pin /> : <PinOff />}
          </Button>
        </Tooltip>
        <Button variant="ghost" size="icon" aria-label="关闭" onClick={() => run(() => invoke('monitor_close'))}>
          <X />
        </Button>
      </header>
      <section aria-label="最近动态">
        {(error || feed.error) && <p role="alert">{error || '未能获取动态，请刷新重试。'}</p>}
        {feed.data?.length === 0 && (
          <div className="hd-calm">
            <Mark id="harness-sessions" size={32} />
            <strong>暂无待处理动态</strong>
            <span>有新提醒时会显示在这里。</span>
          </div>
        )}
        {feed.isPending && <p role="status">正在读取动态…</p>}
        {feed.data?.map((item) => (
          <button
            type="button"
            className="hd-signal"
            key={item.id}
            disabled={busy}
            onClick={() => run(() => invoke('monitor_focus', { id: item.id }))}
          >
            <Mark id={item.id} size={23} />
            <span>
              <strong>{tools[item.id]}</strong>
              <small>{titles[item.status]}</small>
            </span>
            <time>{new Date(item.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</time>
            <ArrowUpRight size={14} />
          </button>
        ))}
      </section>
      <footer>
        <span>点击动态回到主窗口</span>
        <Button
          variant="ghost"
          size="sm"
          disabled={feed.isFetching}
          onClick={() => {
            fail('')
            void feed.refetch()
          }}
        >
          <RefreshCw />
          刷新
        </Button>
      </footer>
    </main>
  )
}
