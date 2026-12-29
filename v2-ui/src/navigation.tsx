import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useRouter,
  useRouterState,
} from '@tanstack/react-router'
import { App } from './App'

export type Page = 'terminal' | 'plugins' | 'settings' | `tool:${string}`
// Mount Desk only once. Child routes select an existing frame and never tear
// down its DOM, scroll position or terminal connection.
const root = createRootRoute({ component: App })
const route = <const P extends string>(path: P) => createRoute({ getParentRoute: () => root, path })
export const router = createRouter({
  history: createMemoryHistory({ initialEntries: ['/'] }),
  routeTree: root.addChildren([
    route('/'),
    route('/terminal'),
    route('/plugins'),
    route('/settings'),
    route('/tool/$id'),
  ]),
  scrollRestoration: false,
})

function pageAt(path: string): Page | undefined {
  if (path.startsWith('/tool/')) return `tool:${decodeURIComponent(path.slice(6))}`
  if (path === '/plugins' || path === '/settings' || path === '/terminal') return path.slice(1) as Page
}
export function usePage() {
  const current = useRouter()
  const page = useRouterState({ select: (s) => pageAt(s.location.pathname) })
  function visit(input: Page | ((last?: Page) => Page | undefined)) {
    const last = pageAt(current.state.location.pathname)
    const next = typeof input === 'function' ? input(last) : input
    if (!next || next === last) return
    if (next.startsWith('tool:')) void current.navigate({ to: '/tool/$id', params: { id: next.slice(5) } })
    else void current.navigate({ to: '/' + next })
  }
  return [page, visit] as const
}
