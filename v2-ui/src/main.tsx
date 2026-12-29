import { createRoot } from 'react-dom/client'
import './hd/theme.css'
import './hd/styles.css'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })

async function start() {
  const root = createRoot(document.getElementById('root')!)
  if (new URLSearchParams(location.search).get('activity') === '1') {
    const { Activity } = await import('./ActivityWindow')
    root.render(<QueryClientProvider client={client}><Activity/></QueryClientProvider>)
  } else if (new URLSearchParams(location.search).get('pet') === '1') {
    document.documentElement.style.background = 'transparent'
    const { Pet } = await import('./Pet')
    root.render(<Pet/>)
  } else {
    const { router } = await import('./navigation')
    const { RouterProvider } = await import('@tanstack/react-router')
    root.render(<QueryClientProvider client={client}><RouterProvider router={router}/></QueryClientProvider>)
  }
}
void start()
