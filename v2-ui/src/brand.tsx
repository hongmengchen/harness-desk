import { Package } from 'lucide-react'
import branches from './brand/git-branch-manager.svg'
import sessions from './brand/harness-sessions.svg'
import connect from './brand/harness-connect.svg'
import stats from './brand/skill-stats.svg'
import argo from './brand/argo-token.svg'
import kube from './brand/kube-token.svg'
import npm from './brand/npm-token.svg'
export { default as logo } from '../../assets/icon.svg'

const marks = new Map([
  ['git-branch-manager', branches], ['harness-sessions', sessions], ['skill-stats', stats],
  ['harness-connect', connect], ['argo-token', argo], ['kube-token', kube], ['npm-token', npm]
])
export function Mark({ id, size = 22 }: { id: string; size?: number }) {
  const src = marks.get(id)
  return src ? <img src={src} alt="" width={size} height={size}/> : <Package size={size}/>
}
