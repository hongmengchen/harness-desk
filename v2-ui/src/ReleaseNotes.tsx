import type { ReactNode } from 'react'

type Block = { type: 'list'; items: string[] } | { type: 'paragraph'; text: string }
type Group = { title: string; blocks: Block[] }

// Release notes are untrusted text from the catalog or GitHub. Keep the
// supported Markdown subset as text and let React escape it when rendering.
export function parseReleaseNotes(notes?: string): Group[] {
  const groups: Group[] = []
  let group: Group | undefined
  let paragraph: string[] = []
  const current = () => {
    if (!group) {
      group = { title: '', blocks: [] }
      groups.push(group)
    }
    return group
  }
  const flush = () => {
    if (paragraph.length) {
      current().blocks.push({ type: 'paragraph', text: paragraph.join(' ') })
    }
    paragraph = []
  }
  for (const raw of String(notes || '').split(/\r?\n/)) {
    const line = raw.trim()
    const heading = line.match(/^#{1,6}\s+(.+?)\s*#*$/)
    const item = line.match(/^(?:[-*+]\s+|\d+[.)]\s+)(.+)$/)
    if (heading) {
      flush()
      group = { title: heading[1], blocks: [] }
      groups.push(group)
    } else if (item) {
      flush()
      const blocks = current().blocks
      let list = blocks[blocks.length - 1]
      if (!list || list.type !== 'list') {
        list = { type: 'list', items: [] }
        blocks.push(list)
      }
      list.items.push(item[1])
    } else if (!line) {
      flush()
    } else {
      paragraph.push(line)
    }
  }
  flush()
  return groups.filter(g => g.title || g.blocks.length)
}

function inlineNote(text: string): ReactNode[] {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, i) =>
    part.startsWith('`') && part.endsWith('`') ? <code key={i}>{part.slice(1, -1)}</code>
      : part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong>
      : part)
}

export function ReleaseNotes({ notes, emptyText = '当前版本暂无说明。' }: { notes?: string; emptyText?: string }) {
  const groups = parseReleaseNotes(notes)
  return <div className="release-notes" aria-label="版本更新说明">
    {groups.length ? groups.map((group, i) => <div className={'release-group' + (group.title ? '' : ' untitled')} key={i}>
      {group.title && <h4>{group.title}</h4>}
      <div className="release-copy">{group.blocks.map((block, j) => block.type === 'list'
        ? <ul key={j}>{block.items.map((item, k) => <li key={k}>{inlineNote(item)}</li>)}</ul>
        : <p key={j}>{inlineNote(block.text)}</p>)}</div>
    </div>) : <p className="release-empty">{emptyText}</p>}
  </div>
}
