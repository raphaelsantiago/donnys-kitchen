import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { categories, money, nextStatus, statuses } from '@donnys/domain'
import type { KitchenOrder, MenuItem, Order } from '@donnys/domain'
import { indiaTime } from '@donnys/domain/festive'
import { OwnerFestive } from './festive.js'
import { api, awsApplication } from './api.js'
import { CommercePanel, QuoteEditor } from './commerce.js'
import { MenuPhoto, prepareMenuPhoto } from './menu-photo.js'
import type { Demo } from './api.js'

type Props = { data: Demo; refresh: () => Promise<void> }
const tabs = ['Overview', 'Menu', 'Orders', 'Enquiries'] as const
const commerceTabs = ['Delivery', 'Campaigns', 'Billing', 'Finance', 'Audit', 'Contact', 'Festive packages'] as const
type Tab = typeof tabs[number] | typeof commerceTabs[number]

function MenuEditor({ item, refresh, onDone }: {
  item?: MenuItem; refresh: Props['refresh']; onDone?: () => void
}) {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const newId = useRef<string | undefined>(undefined)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const fields = new FormData(form)
    setBusy(true)
    setMessage('')
    try {
      const file = fields.get('photo')
      const photo = file instanceof File && file.size ? await prepareMenuPhoto(file) : undefined
      if (!item) newId.current ??= crypto.randomUUID()
      const body = {
        available: fields.has('available'), price: Math.round(Number(fields.get('price')) * 100),
        ...(awsApplication ? {
          id: item?.id ?? newId.current, name: fields.get('name'), category: fields.get('category'),
          portion: fields.get('portion'), description: fields.get('description'), photo,
        } : {}),
      }
      await api(item ? '/demo/menu/' + item.id : '/staff/owner/menu', {
        method: item ? 'PATCH' : 'POST', body: JSON.stringify(body),
      })
      const upload = form.elements.namedItem('photo')
      if (upload instanceof HTMLInputElement) upload.value = ''
      await refresh()
      if (onDone) onDone()
      else setMessage('Saved.')
    } catch (failure) {
      setMessage((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <form className="card stack menu-editor" onSubmit={save}>
    <h3>{item?.name ?? 'New menu item'}</h3>
    {awsApplication && <>
      {item && <MenuPhoto image={item.image} item={item} label={item.name} />}
      <label>Dish name<input name="name" maxLength={100} defaultValue={item?.name} required /></label>
      <label>Category<select name="category" defaultValue={item?.category ?? categories[0]}>
        {categories.map(category => <option key={category}>{category}</option>)}
      </select></label>
      <label>Portion<input name="portion" maxLength={80} defaultValue={item?.portion} /></label>
      <label>Description<textarea name="description" rows={2} maxLength={500} defaultValue={item?.description} /></label>
      <label>{item?.image || item?.photoVersion ? 'Replace photo' : 'Upload photo'}
        <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" />
      </label>
    </>}
    <label>Price (INR)<input name="price" type="number" min="0.01" max="100000" step="0.01" defaultValue={item ? item.price / 100 : undefined} required /></label>
    <label className="check"><input name="available" type="checkbox" defaultChecked={item?.available ?? false} /> Available to order</label>
    <div className="actions">
      <button disabled={busy}>{busy ? 'Saving…' : item ? 'Save changes' : 'Add item'}</button>
      {onDone && <button className="secondary" type="button" onClick={onDone} disabled={busy}>Cancel</button>}
    </div>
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
  async function cancelFestive() {
    if (!window.confirm('Cancel this unpaid festive reservation and release its capacity?')) return
    setBusy(true)
    setMessage('')
    try {
      await api('/staff/owner/orders/' + order.id, { method: 'PATCH', body: JSON.stringify({ action: 'cancel-feast' }) })
      await refresh()
    } catch (failure) { setMessage((failure as Error).message) } finally { setBusy(false) }
  }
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
  if (order.cancelledAt) return null
  return <div className="stack">
    {order.feast && paymentPending && <button className="secondary" disabled={busy} onClick={() => void cancelFestive()}>Cancel unpaid reservation</button>}
    {!paymentPending && <AdvanceOrder order={order} refresh={refresh} />}
    {(paymentPending || canAssignPorter) && <form className="stack" onSubmit={submit}>
      {order.deliveryFeePending ? <label>Agreed delivery fee (INR)
        <input name="fee" type="number" min="0" max="100000" step="0.01" required />
      </label> : paymentPending
        ? <label>Amount received (INR)<input name="amount" type="number" min="0.01" step="0.01" required /></label>
        : <label>Porter tracking URL<input name="porter" type="url" placeholder="https://…" defaultValue={order.porterTrackingUrl} maxLength={2048} required /></label>}
      <button disabled={busy}>{order.deliveryFeePending ? 'Save delivery fee' : paymentPending ? 'Confirm received UPI' : 'Save tracking link'}</button>
    </form>}
    {message && <p role="status">{message}</p>}
  </div>
}

export function Owner({ data, refresh }: Props) {
  const [addingMenu, setAddingMenu] = useState(false)
  const [tab, setTab] = useState<Tab>('Overview')
  const visibleTabs = data.commerce ? [...tabs, ...commerceTabs] : tabs
  const active = data.orders.filter(order => !order.cancelledAt && (order.status !== 'Completed' || order.payment === 'Awaiting UPI')).length
  return <div className="owner">
    <nav aria-label="Owner workspace" className="sidebar">
      {visibleTabs.map(name => <button key={name} className={name === tab ? '' : 'secondary'} aria-pressed={name === tab}
        onClick={() => setTab(name)}>{name}</button>)}
    </nav>
    <main className="wrap stack">
      <div className="row section-head"><h1>{tab === 'Overview' ? 'Business overview' : tab === 'Menu' ? 'Menu management' : tab}</h1>
        <div className="actions">
          {tab === 'Menu' && awsApplication && !addingMenu && <button onClick={() => setAddingMenu(true)}>Add menu item</button>}
          <button className="secondary" onClick={() => void refresh()}>Refresh</button>
        </div></div>
      {tab === 'Overview' && <div className="grid">
        <article className="card"><p>Active orders</p><strong className="metric">{active}</strong></article>
        <article className="card"><p>Enquiries</p><strong className="metric">{data.enquiries.length}</strong></article>
        <article className="card"><p>UPI payments confirmed</p><strong className="metric">{money(data.orders.filter(order => order.payment === 'UPI confirmed').reduce((total, order) => total + order.total, 0))}</strong></article>
      </div>}
      {tab === 'Menu' && addingMenu && <MenuEditor refresh={refresh} onDone={() => setAddingMenu(false)} />}
      {tab === 'Menu' && <div className="grid">{data.catalogue.map(item => <MenuEditor key={item.id} item={item} refresh={refresh} />)}</div>}
      {tab === 'Orders' && <div className="table-wrap card"><table>
        <thead><tr><th>Order</th><th>Fulfilment</th><th>Total</th><th>Payment</th><th>Status</th><th>Next action</th></tr></thead>
        <tbody>{data.orders.map(order => <tr key={order.id}>
          <th scope="row">{order.payment === 'Simulated' ? order.id.slice(0, 11) : order.id}</th><td>{order.fulfilment}{order.feast && <p>{indiaTime(order.feast.fulfilAt)}</p>}</td><td>{money(order.total)}</td>
          <td>{order.payment}</td><td>{order.cancelledAt ? 'Cancelled' : order.payment === 'Awaiting UPI' ? 'Awaiting payment' : order.status}</td><td><OwnerOrderAction order={order} refresh={refresh} /></td>
        </tr>)}</tbody>
      </table></div>}
      {tab === 'Enquiries' && <div className="grid">{data.enquiries.length ? data.enquiries.map(enquiry =>
        data.commerce && enquiry.kind === 'Catering'
          ? <QuoteEditor key={enquiry.id} enquiry={enquiry} quote={data.commerce.quotes.find(quote => quote.id === enquiry.id)} refresh={refresh} />
          : <article className="card stack" key={enquiry.id}><span className="tag">{enquiry.kind}</span>
          <h3>{enquiry.occasion}</h3><p>{enquiry.guests} {enquiry.kind === 'Catering' ? 'guests' : 'meals'} · {enquiry.date}</p>
        </article>) : <p>No demo enquiries yet.</p>}</div>}
      {tab === 'Festive packages' && data.commerce && <OwnerFestive campaigns={data.commerce.campaigns} />}
      {data.commerce && <CommercePanel tab={tab} commerce={data.commerce} orders={data.orders} enquiries={data.enquiries} refresh={refresh} />}
    </main>
  </div>
}

export function Kitchen({ orders, refresh }: { orders: KitchenOrder[]; refresh: Props['refresh'] }) {
  const [day, setDay] = useState('')
  const indiaDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  })
  const scheduled = orders.filter(order => order.feast && order.status !== 'Completed')
    .sort((a, b) => a.feast!.fulfilAt.localeCompare(b.feast!.fulfilAt))
  const schedule = scheduled.filter(order => !day || indiaDate.format(new Date(order.feast!.fulfilAt)) === day)
  return <main className="kitchen">
    <div className="wrap stack">
      <div className="row section-head"><h1>Kitchen display</h1><div className="actions">
        {awsApplication && <a href="/kitchen?guide=1">Kitchen View SOP</a>}
        <button onClick={() => void refresh()}>Refresh queue</button>
      </div></div>
      {awsApplication && <section className="stack">
        <div className="row"><h2>Scheduled orders</h2>
          <label>Fulfilment date (IST)<input type="date" value={day} onChange={event => setDay(event.target.value)} /></label>
        </div>
        <div className="grid">{schedule.map(order => {
          const feast = order.feast!
          return <article className="card stack" key={order.id}>
            <h3>{indiaTime(feast.fulfilAt)} · {order.fulfilment}</h3>
            <p>{order.id} · {order.status}</p>
            <p>{order.lines[0].quantity} × {order.lines[0].name} · {feast.servings} servings per package</p>
            <ul>{feast.components.map((component, index) => <li key={index}>{component.quantity} {component.name} per package</li>)}</ul>
            <p>{feast.dietary}</p><p>Allergens · {feast.allergens}</p>
            <AdvanceOrder order={order} refresh={refresh} />
          </article>
        })}</div>
        {!schedule.length && <p>No active festive orders {day ? 'on this date.' : 'scheduled.'}</p>}
      </section>}
      <div className="grid">{statuses.slice(0, -1).map(status => {
        const queue = orders.filter(order => !order.feast && order.status === status)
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
