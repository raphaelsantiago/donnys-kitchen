import { useState } from 'react'
import type { FormEvent } from 'react'
import { money, nextStatus, statuses } from '@donnys/domain'
import type { KitchenOrder, MenuItem, Order } from '@donnys/domain'
import { api } from './api.js'
import { CommercePanel, QuoteEditor } from './commerce.js'
import type { Demo } from './api.js'

type Props = { data: Demo; refresh: () => Promise<void> }
const tabs = ['Overview', 'Menu', 'Orders', 'Enquiries'] as const
const commerceTabs = ['Delivery', 'Campaigns', 'Billing', 'Finance', 'Audit', 'Contact'] as const
type Tab = typeof tabs[number] | typeof commerceTabs[number]

function MenuEditor({ item, refresh }: { item: MenuItem; refresh: Props['refresh'] }) {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setMessage('')
    try {
      await api('/demo/menu/' + item.id, {
        method: 'PATCH',
        body: JSON.stringify({ available: fields.has('available'), price: Math.round(Number(fields.get('price')) * 100) }),
      })
      await refresh()
      setMessage('Saved.')
    } catch (failure) {
      setMessage((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <form className="card stack" onSubmit={save}>
    <h3>{item.name}</h3>
    <label>Price (INR)<input name="price" type="number" min="0.01" max="100000" step="0.01" defaultValue={item.price / 100} required /></label>
    <label className="check"><input name="available" type="checkbox" defaultChecked={item.available} /> Available to order</label>
    <button disabled={busy}>Save changes</button>
    {message && <p role="status">{message}</p>}
  </form>
}

function AdvanceOrder({ order, refresh }: { order: KitchenOrder; refresh: Props['refresh'] }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const status = nextStatus(order.status)
  if (!status) return null

  async function advance() {
    setBusy(true)
    setError('')
    try {
      await api('/demo/orders/' + order.id, { method: 'PATCH', body: JSON.stringify({ status }) })
      await refresh()
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const action = status === 'Preparing' ? 'Start preparation' : status === 'Ready' ? 'Mark ready' :
    order.fulfilment === 'Delivery' ? 'Mark dispatched' : 'Mark collected'

  return <>
    <button disabled={busy} onClick={() => void advance()}>{action}</button>
    {error && <p role="alert">{error}</p>}
  </>
}

function OwnerOrderAction({ order, refresh }: { order: Order; refresh: Props['refresh'] }) {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const paymentPending = order.payment === 'Awaiting UPI'
  const canAssignPorter = order.payment === 'UPI confirmed' && order.fulfilment === 'Delivery'
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    let update: object
    if (order.deliveryFeePending) update = { action: 'delivery-fee', fee: Math.round(Number(fields.get('fee')) * 100) }
    else if (paymentPending) update = { action: 'confirm-upi', amount: Math.round(Number(fields.get('amount')) * 100) }
    else update = { action: 'porter-link', url: fields.get('porter') }
    setBusy(true)
    setMessage('')
    try {
      await api('/staff/owner/orders/' + order.id, { method: 'PATCH', body: JSON.stringify(update) })
      await refresh()
      setMessage('Saved.')
    } catch (failure) {
      setMessage((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return <div className="stack">
    {!paymentPending && <AdvanceOrder order={order} refresh={refresh} />}
    {(paymentPending || canAssignPorter) && <form className="stack" onSubmit={submit}>
      {order.deliveryFeePending ? <label>Agreed delivery fee (INR)
        <input name="fee" type="number" min="0" max="100000" step="0.01" required />
      </label> : paymentPending
        ? <label>Amount received (INR)<input name="amount" type="number" min="0.01" step="0.01" required /></label>
        : <label>Porter tracking URL<input name="porter" type="url" placeholder="https://…" defaultValue={order.porterTrackingUrl} maxLength={2048} required /></label>}
      <button disabled={busy}>{order.deliveryFeePending ? 'Save delivery fee' : paymentPending ? 'Confirm received UPI' : 'Save tracking link'}</button>
      {message && <p role="status">{message}</p>}
    </form>}
  </div>
}

export function Owner({ data, refresh }: Props) {
  const [tab, setTab] = useState<Tab>('Overview')
  const visibleTabs = data.commerce ? [...tabs, ...commerceTabs] : tabs
  const active = data.orders.filter(order => order.status !== 'Completed' || order.payment === 'Awaiting UPI').length
  return <div className="owner">
    <nav aria-label="Owner workspace" className="sidebar">
      {visibleTabs.map(name => <button key={name} className={name === tab ? '' : 'secondary'} aria-pressed={name === tab}
        onClick={() => setTab(name)}>{name}</button>)}
    </nav>
    <main className="wrap stack">
      <div className="row section-head"><h1>{tab === 'Overview' ? 'Business overview' : tab === 'Menu' ? 'Menu management' : tab}</h1>
        <button className="secondary" onClick={() => void refresh()}>Refresh</button></div>
      {tab === 'Overview' && <div className="grid">
        <article className="card"><p>Active orders</p><strong className="metric">{active}</strong></article>
        <article className="card"><p>Enquiries</p><strong className="metric">{data.enquiries.length}</strong></article>
        <article className="card"><p>UPI payments confirmed</p><strong className="metric">{money(data.orders.filter(order => order.payment === 'UPI confirmed').reduce((total, order) => total + order.total, 0))}</strong></article>
      </div>}
      {tab === 'Menu' && <div className="grid">{data.catalogue.map(item => <MenuEditor key={item.id} item={item} refresh={refresh} />)}</div>}
      {tab === 'Orders' && <div className="table-wrap card"><table>
        <thead><tr><th>Order</th><th>Fulfilment</th><th>Total</th><th>Payment</th><th>Status</th><th>Next action</th></tr></thead>
        <tbody>{data.orders.map(order => <tr key={order.id}>
          <th scope="row">{order.payment === 'Simulated' ? order.id.slice(0, 11) : order.id}</th><td>{order.fulfilment}</td><td>{money(order.total)}</td>
          <td>{order.payment}</td><td>{order.payment === 'Awaiting UPI' ? 'Awaiting payment' : order.status}</td><td><OwnerOrderAction order={order} refresh={refresh} /></td>
        </tr>)}</tbody>
      </table></div>}
      {tab === 'Enquiries' && <div className="grid">{data.enquiries.length ? data.enquiries.map(enquiry =>
        data.commerce && enquiry.kind === 'Catering'
          ? <QuoteEditor key={enquiry.id} enquiry={enquiry} quote={data.commerce.quotes.find(quote => quote.id === enquiry.id)} refresh={refresh} />
          : <article className="card stack" key={enquiry.id}><span className="tag">{enquiry.kind}</span>
          <h3>{enquiry.occasion}</h3><p>{enquiry.guests} {enquiry.kind === 'Catering' ? 'guests' : 'meals'} · {enquiry.date}</p>
        </article>) : <p>No demo enquiries yet.</p>}</div>}
      {data.commerce && <CommercePanel tab={tab} commerce={data.commerce} orders={data.orders} enquiries={data.enquiries} refresh={refresh} />}
    </main>
  </div>
}

export function Kitchen({ orders, refresh }: { orders: KitchenOrder[]; refresh: Props['refresh'] }) {
  return <main className="kitchen">
    <div className="wrap stack">
      <div className="row section-head"><h1>Kitchen display</h1><button onClick={() => void refresh()}>Refresh queue</button></div>
      <div className="grid">{statuses.slice(0, -1).map(status => {
        const queue = orders.filter(order => order.status === status)
        return <section key={status} className="stack"><h2>{status} · {queue.length}</h2>
          {queue.length ? queue.map(order => <article key={order.id} className="card stack">
            <h3>{order.id.slice(0, 11)} · {order.fulfilment}</h3>
            <ul>{order.lines.map(line => <li key={line.itemId}>{line.quantity} × {line.name}</li>)}</ul>
            <AdvanceOrder order={order} refresh={refresh} />
          </article>) : <p>No orders in this stage.</p>}
        </section>
      })}</div>
      <p>Completed · {orders.filter(order => order.status === 'Completed').length}</p>
    </div>
  </main>
}
