import { useCallback, useEffect, useState } from 'react'
import type { KitchenOrder, MenuItem } from '@donnys/domain'
import { canUseStaffView } from '@donnys/domain/access'
import type { PublicOptions } from '@donnys/domain/commerce'
import type { StaffRole } from '@donnys/domain/access'
import { api } from './api.js'
import type { Demo } from './api.js'
import { Kitchen, Owner } from './operations.js'
import { finishSignIn, readStaffRole, signIn, signOut } from './staff-auth.js'
import { FestiveSop, KitchenSop } from './sop.js'
import { Storefront } from './storefront.js'

const paths = { Customer: '/', Owner: '/admin', Kitchen: '/kitchen' }
type View = keyof typeof paths

function currentView(): View {
  const path = window.location.pathname.replace(/\/$/, '')
  return path === '/admin' ? 'Owner' : path === '/kitchen' ? 'Kitchen' : 'Customer'
}

export function LiveApp() {
  const [view, setView] = useState(currentView)
  const [role, setRole] = useState<StaffRole>()
  const [authReady, setAuthReady] = useState(false)
  const [catalogue, setCatalogue] = useState<MenuItem[]>()
  const [options, setOptions] = useState<PublicOptions>()
  const [owner, setOwner] = useState<Demo>()
  const [queue, setQueue] = useState<KitchenOrder[]>()
  const [error, setError] = useState('')
  const [authError, setAuthError] = useState('')
  const guide = new URLSearchParams(window.location.search).get('guide')
  const ownerGuide = view === 'Owner' && guide === 'festive'
  const kitchenGuide = view === 'Kitchen' && guide === '1'

  useEffect(() => {
    let current = true
    finishSignIn().catch(failure => { if (current) setAuthError((failure as Error).message) })
      .then(readStaffRole).then(value => { if (current) setRole(value) })
      .catch(failure => { if (current) setAuthError((failure as Error).message) })
      .finally(() => {
        if (current) {
          setView(currentView())
          setAuthReady(true)
        }
      })
    const pop = () => setView(currentView())
    window.addEventListener('popstate', pop)
    return () => { current = false; window.removeEventListener('popstate', pop) }
  }, [])

  const refresh = useCallback(async () => {
    setError('')
    try {
      if (view === 'Customer') {
        const [items, publicOptions] = await Promise.all([api<MenuItem[]>('/menu'), api<PublicOptions>('/options')])
        setCatalogue(items)
        setOptions(publicOptions)
      }
      if (view === 'Owner' && !ownerGuide && canUseStaffView(role, view)) setOwner(await api<Demo>('/staff/owner'))
      if (view === 'Kitchen' && !kitchenGuide && canUseStaffView(role, view)) {
        setQueue((await api<{ orders: KitchenOrder[] }>('/staff/kitchen')).orders)
      }
    } catch (failure) {
      setError((failure as Error).message)
      if (view !== 'Customer') {
        setOwner(undefined)
        setQueue(undefined)
        try {
          setRole(await readStaffRole())
        } catch {
          setRole(undefined)
        }
      }
    }
  }, [role, view, ownerGuide, kitchenGuide])
  useEffect(() => { void refresh() }, [refresh])

  function login() {
    setAuthError('')
    void signIn(view === 'Customer' ? '/kitchen' : paths[view] + window.location.search).catch(failure => setAuthError((failure as Error).message))
  }

  return <>
    <div className="review">
      <span>{options?.orderingMode === 'preview' ? 'Preview · Orders and payments are simulated.' :
        options?.orderingMode === 'closed' ? 'Online ordering is currently closed.' : 'Donny’s Kitchen'}</span>
      <nav aria-label="Donny’s Kitchen views">
        {(Object.keys(paths) as View[]).filter(item => item === 'Customer' || canUseStaffView(role, item)).map(item =>
          <a key={item} href={paths[item]} aria-current={view === item ? 'page' : undefined} onClick={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || (guide && view === item)) return
            event.preventDefault()
            if (view !== item) window.history.pushState(null, '', paths[item])
            setView(item)
            window.scrollTo(0, 0)
          }}>{item} view</a>)}
        {authReady && (role ? <button onClick={() => {
          setRole(undefined)
          setOwner(undefined)
          setQueue(undefined)
          void signOut().catch(failure => setAuthError((failure as Error).message))
        }}>Sign out</button> : <button onClick={login}>Staff sign-in</button>)}
      </nav>
    </div>
    {authError && <div className="notice" role="alert">{authError}</div>}
    {error && <div className="notice" role="alert">{error} <button onClick={() => void refresh()}>Retry</button></div>}
    {view === 'Customer' && !catalogue && !error && <p className="wrap" role="status">Loading the menu…</p>}
    {catalogue && <div hidden={view !== 'Customer'}><Storefront data={{ catalogue, orders: [], enquiries: [] }} options={options} refresh={refresh} /></div>}
    {view !== 'Customer' && !authReady && <p className="wrap" role="status">Checking staff access…</p>}
    {view !== 'Customer' && authReady && !role && <main className="wrap narrow stack">
      <h1>Staff sign-in</h1><p>Use your Donny’s Kitchen staff account to continue.</p>
      <button onClick={login}>Sign in</button>
    </main>}
    {view !== 'Customer' && authReady && role && !canUseStaffView(role, view) && <main className="wrap narrow stack">
      <h1>Access denied</h1><p>Only administrators can open Owner View.</p><a href="/kitchen">Open Kitchen View</a>
    </main>}
    {view === 'Owner' && role === 'admin' && (ownerGuide
      ? <main className="wrap narrow stack"><h1>Owner guides</h1><FestiveSop /><a href="/admin">Back to Owner View</a></main>
      : owner ? <Owner data={owner} refresh={refresh} /> : !error && <p className="wrap">Loading Owner View…</p>)}
    {view === 'Kitchen' && canUseStaffView(role, 'Kitchen') && (kitchenGuide
      ? <main className="wrap narrow stack"><h1>Staff guides</h1><KitchenSop /></main>
      : queue ? <Kitchen orders={queue} refresh={refresh} /> : !error && <p className="wrap">Loading Kitchen View…</p>)}
  </>
}
