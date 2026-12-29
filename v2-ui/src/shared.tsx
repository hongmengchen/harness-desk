import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Switch as Toggle, Button } from './hd/controls'
import { X } from 'lucide-react'

export function Dialog({ title, children, close, busy = false }: {
  title: string; children: ReactNode; close: () => void; busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return createPortal(<dialog ref={ref} aria-label={title} onCancel={event => {
    event.preventDefault()
    if (!busy) close()
  }} onClick={e => {
    if (e.target === ref.current && !busy) close()
  }}>
    <div className="sheet">
      <header className="row"><h2 className="grow">{title}</h2>
        <Button variant="ghost" size="icon" disabled={busy} className="icon" onClick={close} aria-label="关闭对话框"><X/></Button>
      </header>
      {children}
    </div>
  </dialog>, document.body)
}

export function Switch({ label, checked, change, disabled }: {
  label: string; checked: boolean; change: (value: boolean) => void; disabled?: boolean
}) {
  return <Toggle aria-label={label} checked={!!checked} disabled={disabled} onCheckedChange={change}/>
}

export function Notice({ error, dismiss }: { error: string; dismiss?: () => void }) {
  return error ? <div className="notice row" role="alert"><span className="grow">{error}</span>
    {dismiss && <Button variant="ghost" size="icon" className="icon" onClick={dismiss} aria-label="关闭提示"><X/></Button>}
  </div> : null
}

export type Run = (key: string, work: () => Promise<unknown>, pluginId?: string) => Promise<boolean>
export type Actions = { run: Run; busy: string; error: string }
