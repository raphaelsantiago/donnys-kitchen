import { StrictMode, useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api, awsApplication, hostedDemo } from './api.js'
import type { Demo } from './api.js'
import { Storefront } from './storefront.js'
import { Kitchen, Owner } from './operations.js'
import { LiveApp } from './live-app.js'
import './styles.css'

const views = ['Customer', 'Owner', 'Kitchen'] as const
type View = typeof views[number]
const currentView = (): View => {
  const path = window.location.pathname.replace(/\/$/, '')
  if (path === '/admin') return 'Owner'
  if (path === '/kitchen') return 'Kitchen'
  return 'Customer'
}
const paths = { Customer: '/', Owner: '/admin', Kitchen: '/kitchen' }

function App() {
  const [view, setView] = useState(currentView)
  const [data, setData] = useState<Demo>()
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    setError('')
    try {
      setData(await api<Demo>('/demo'))
    } catch (failure) {
      setError((failure as Error).message)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const onPop = () => setView(currentView())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [refresh])

  return <>
    <div className="review">
      <span>{hostedDemo ? 'Hosted demo · Use sample details. Refreshing resets this demo.' : 'Local demo · Orders and payments are simulated'}</span>
      <nav aria-label="Demo views">{views.map(item => <a key={item} href={paths[item]}
        aria-current={view === item ? 'page' : undefined} onClick={event => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          if (view !== item) window.history.pushState(null, '', paths[item])
          setView(item)
          void refresh()
          window.scrollTo(0, 0)
        }}>{item} view</a>)}</nav>
    </div>
    {error && <div className="notice" role="alert">{error} <button onClick={() => void refresh()}>Retry</button></div>}
    {!data && !error && <p role="status" className="wrap">Loading the demo…</p>}
    {data && <>
      <div hidden={view !== 'Customer'}><Storefront data={data} refresh={refresh} /></div>
      {view === 'Owner' && <Owner data={data} refresh={refresh} />}
      {view === 'Kitchen' && <Kitchen orders={data.orders} refresh={refresh} />}
    </>}
  </>
}

createRoot(document.getElementById('root')!).render(<StrictMode>{awsApplication ? <LiveApp /> : <App />}</StrictMode>)
