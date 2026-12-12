import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { categories, money, priceOrder, statuses } from '@donnys/domain'
import type { Enquiry, Fulfilment, Order } from '@donnys/domain'
import type { PublicOptions, Quote, RestaurantContact } from '@donnys/domain/commerce'
import { api, awsApplication } from './api.js'
import { indiaTime } from '@donnys/domain/festive'
import { FestiveOffers } from './festive.js'
import { MenuPhoto } from './menu-photo.js'
import type { Demo } from './api.js'

const pages = ['Home', 'Menu', 'Catering', 'Festive', 'Corporate', 'Track order'] as const
type Page = typeof pages[number] | 'Bag'
type Props = { data: Demo; options?: PublicOptions; refresh: () => Promise<void> }

function EnquiryForm({ kind, refresh }: { kind: Enquiry['kind']; refresh: Props['refresh'] }) {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [reference, setReference] = useState('')
  const [quote, setQuote] = useState<Quote>()
  const [quoteError, setQuoteError] = useState('')

  async function lookUpQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setQuoteError('')
    setQuote(undefined)
    try {
      setQuote(await api<Quote>('/quotes/' + encodeURIComponent(reference.trim())))
    } catch (failure) {
      setQuoteError((failure as Error).message)
    }
  }

  async function accept() {
    if (!quote) return
    setQuoteError('')
    try {
      setQuote(await api<Quote>('/quotes/' + quote.id, { method: 'POST', body: '{}' }))
    } catch (failure) {
      setQuoteError((failure as Error).message)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const saved = await api<{ id: string }>('/demo/enquiries', {
        method: 'POST',
        body: JSON.stringify({ kind, occasion: fields.get('occasion'), guests: Number(fields.get('guests')), date: fields.get('date') }),
      })
      form.reset()
      if (awsApplication) {
        setMessage('Demo enquiry saved. Keep reference ' + saved.id + (kind === 'Catering' ? ' to check your sample quote.' : '.'))
        setReference(saved.id)
      } else setMessage('Demo enquiry saved. Open Owner view to review it.')
      await refresh()
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <main className="wrap narrow stack">
    <h1>{kind === 'Catering' ? 'Catering for your gathering' : 'Meals for your team'}</h1>
    <form className="card stack" onSubmit={submit}>
      <label>Occasion <input name="occasion" placeholder="Team lunch" maxLength={100} required /></label>
      <label>{kind === 'Catering' ? 'Guests' : 'Meals'} <input type="number" name="guests" min={1} max={10000} required /></label>
      <label>Event date <input type="date" name="date" required /></label>
      <p>Use sample details for this enquiry.</p>
      <button disabled={busy}>Save demo enquiry</button>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </form>
    {awsApplication && kind === 'Catering' && <section className="card stack">
      <h2>Find your quote</h2>
      <form className="stack" onSubmit={lookUpQuote}>
        <label>Quote reference<input value={reference} onChange={event => setReference(event.target.value)} required maxLength={36} /></label>
        <button>Find quote</button>
      </form>
      {quoteError && <p role="alert">{quoteError}</p>}
      {quote && <div className="stack">
        <p>{quote.description} · {quote.status}</p>
        <p>Total {money(quote.total)} · Sample deposit {money(quote.depositDue)}</p>
        {quote.demoDepositReceived && <p>Sample deposit recorded.</p>}
        {quote.status === 'Issued' && <button onClick={() => void accept()}>Accept sample quote</button>}
      </div>}
    </section>}
  </main>
}

function RestaurantDetails({ contact, order }: { contact: RestaurantContact; order?: Order }) {
  const message = order
    ? 'Hi Donny’s Kitchen, my order reference is ' + order.id + '. ' + (order.deliveryFeePending
      ? 'Please confirm the delivery fee and send the UPI details.' : 'Please send the UPI payment details for ' + money(order.total) + '.')
    : 'Hi Donny’s Kitchen, I would like to enquire about an order.'
  return <section className="stack" aria-label="Restaurant contact details">
    <h2>{order?.deliveryFeePending ? 'Confirm delivery cost' : order ? 'Pay via UPI' : 'Contact Donny’s Kitchen'}</h2>
    {contact.contactName && <strong>{contact.contactName}</strong>}
    {order && <p>{order.deliveryFeePending
      ? 'Contact the restaurant with your order reference. Confirm the delivery fee before paying.'
      : 'Ask the restaurant for its UPI payment details. Include your order reference and wait for the restaurant to confirm receipt.'}</p>}
    <div className="actions">
      <a href={'https://wa.me/' + contact.whatsapp.slice(1) + '?text=' + encodeURIComponent(message)}>WhatsApp {contact.whatsapp}</a>
      {contact.alternateWhatsApp && contact.alternatePhone && contact.alternatePhone !== contact.whatsapp &&
        <a href={'https://wa.me/' + contact.alternatePhone.slice(1) + '?text=' + encodeURIComponent(message)}>WhatsApp {contact.alternatePhone}</a>}
      <a href={'tel:' + contact.phone}>Call {contact.phone}</a>
      {contact.alternatePhone && contact.alternatePhone !== contact.phone && <a href={'tel:' + contact.alternatePhone}>Call {contact.alternatePhone}</a>}
      {contact.email && <a href={'mailto:' + contact.email}>{contact.email}</a>}
    </div>
    {contact.address && <address>{contact.address}</address>}
  </section>
}

export function Storefront({ data, options, refresh }: Props) {
  const [page, setPage] = useState<Page>('Home')
  const [filter, setFilter] = useState<string>('All')
  const [cart, setCart] = useState<Record<string, number>>({})
  const [zoneId, setZoneId] = useState('')
  const [fulfilment, setFulfilment] = useState<Fulfilment>('Pickup')
  const [receipt, setReceipt] = useState<Order>()
  const [trackingId, setTrackingId] = useState(() => awsApplication ? sessionStorage.getItem('donnys-order') : null)
  const [trackingError, setTrackingError] = useState('')
  const manual = options?.orderingMode === 'manual'
  const closed = awsApplication && options?.orderingMode === 'closed'
  const contact = options?.restaurant
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const requestKey = useRef<string | undefined>(undefined)
  const count = Object.values(cart).reduce((sum, quantity) => sum + quantity, 0)
  const zone = options?.zones.find(item => item.id === zoneId)
  const requiresZone = awsApplication && fulfilment === 'Delivery' && (!manual || !!options?.zones.length)
  const items = data.catalogue.filter(item => item.available)
  const visible = page === 'Home' ? items.slice(0, 3) : items.filter(item =>
    page === 'Festive' ? item.category === 'Festive' : filter === 'All' || item.category === filter)

  let total: number | undefined
  if (count) {
    try {
      total = priceOrder(data.catalogue, cart).total + (requiresZone ? zone?.fee ?? 0 : 0)
    } catch {
      total = undefined
    }
  }

  useEffect(() => {
    if (!awsApplication || !trackingId || page !== 'Track order') return
    let active = true
    setTrackingError('')
    api<Order>('/orders/' + encodeURIComponent(trackingId)).then(order => {
      if (active) setReceipt(order)
    }).catch(failure => {
      if (active) setTrackingError((failure as Error).message)
    })
    return () => { active = false }
  }, [page, trackingId])

  async function refreshTracking() {
    if (!awsApplication || !trackingId) return refresh()
    setTrackingError('')
    try {
      setReceipt(await api<Order>('/orders/' + encodeURIComponent(trackingId)))
    } catch (failure) {
      setTrackingError((failure as Error).message)
    }
  }

  function go(destination: Page) {
    setPage(destination)
    setError('')
    window.scrollTo(0, 0)
  }

  function showFestiveOrder(order: Order) {
    setReceipt(order)
    sessionStorage.setItem('donnys-order', order.id)
    setTrackingId(order.id)
    go('Track order')
  }

  function changeQuantity(id: string, delta: number) {
    requestKey.current = undefined
    setCart(previous => {
      const updated = { ...previous }
      const quantity = Math.min(99, (updated[id] ?? 0) + delta)
      if (quantity > 0) updated[id] = quantity
      else delete updated[id]
      return updated
    })
  }

  async function checkout() {
    if (closed || busy || total === undefined || (requiresZone && !zone)) return
    requestKey.current ??= crypto.randomUUID()
    setBusy(true)
    setError('')
    try {
      const order = await api<Order>('/demo/orders', {
        method: 'POST',
        headers: { 'Idempotency-Key': requestKey.current },
        body: JSON.stringify({ cart, fulfilment, expectedTotal: total, zoneId: requiresZone ? zone?.id : undefined }),
      })
      setReceipt(order)
      if (awsApplication) {
        sessionStorage.setItem('donnys-order', order.id)
        setTrackingId(order.id)
      }
      setCart({})
      requestKey.current = undefined
      go('Track order')
      await refresh()
    } catch (failure) {
      setError((failure as Error).message)
      if (awsApplication) await refresh()
    } finally {
      setBusy(false)
    }
  }

  const tracked = receipt && (data.orders.find(order => order.id === receipt.id) ?? receipt)

  return <>
    {(options?.campaign || !awsApplication) && <div className="announcement"><button onClick={() => go('Festive')}>
      {options?.campaign?.title ?? 'Christmas & New Year collection'}</button></div>}
    <header className="site-header">
      <button className="brand" onClick={() => go('Home')}>DONNY’S<span>KITCHEN</span></button>
      <nav aria-label="Storefront">{pages.map(name => <button className="nav-button" key={name}
        aria-current={page === name ? 'page' : undefined} onClick={() => go(name)}>{name}</button>)}</nav>
      <button className="secondary" onClick={() => go('Bag')}>Bag · {count}</button>
    </header>

    {page === 'Festive' && awsApplication && <main className="wrap stack">
      <h1>Festive pre-orders</h1><FestiveOffers zones={options?.zones ?? []} onOrder={showFestiveOrder} />
    </main>}
    {(page === 'Home' || page === 'Menu' || (page === 'Festive' && !awsApplication)) && <main>
      {page === 'Home' && <section className="hero">
        <div className="hero-copy">
          <h1>Every occasion deserves good food.</h1>
          <p>From family dinners to festive gatherings, order kitchen favourites or plan a menu for your event.</p>
          <div className="actions"><button onClick={() => go('Menu')}>Explore the menu</button>
            <button className="secondary" onClick={() => go('Catering')}>Plan catering</button></div>
        </div>
        <MenuPhoto image="1543353071-087092ec393a" label="A table set with dishes to share" featured />
      </section>}
      <section className="wrap">
        <div className="row section-head">
          {page === 'Home' ? <h2>Kitchen favourites</h2> : <h1>{page === 'Menu' ? 'The menu' : 'Festive collection'}</h1>}
          {page === 'Home' && <button className="secondary" onClick={() => go('Menu')}>View full menu</button>}
        </div>
        {page === 'Menu' && <div className="actions filters" aria-label="Menu categories">{['All', ...categories].map(category =>
          <button key={category} className={filter === category ? '' : 'secondary'} aria-pressed={filter === category}
            onClick={() => setFilter(category)}>{category}</button>)}</div>}
        <div className="grid">{visible.map(item => <article className="tile" key={item.id}>
          <MenuPhoto image={item.image} item={item} label={item.name} />
          <div className="tile-copy">
            <span className="tag">{item.category}</span>
            <h3>{item.name}</h3>
            <p>{item.description}{item.portion && ' ' + item.portion + '.'}</p>
            <div className="row"><strong>{money(item.price)}</strong>
              <button disabled={busy || cart[item.id] === 99} aria-label={'Add ' + item.name}
                onClick={() => changeQuantity(item.id, 1)}>Add{cart[item.id] ? ' · ' + cart[item.id] : ''}</button></div>
          </div>
        </article>)}</div>
        {!visible.length && <p>No dishes are available in this collection.</p>}
      </section>
    </main>}

    {(page === 'Catering' || page === 'Corporate') && <EnquiryForm key={page} kind={page} refresh={refresh} />}

    {page === 'Bag' && <main className="wrap narrow stack">
      <h1>Your bag</h1>
      {!count && <p>Your bag is empty.</p>}
      {Object.entries(cart).map(([id, quantity]) => {
        const item = data.catalogue.find(entry => entry.id === id)
        return <div className="card row" key={id}>
          <div><strong>{item?.name ?? id}</strong><p>{item?.available ? money(item.price * quantity) : 'Unavailable'}</p></div>
          <div className="actions">
            <button className="secondary" disabled={busy} aria-label={'Remove one ' + item?.name} onClick={() => changeQuantity(id, -1)}>−</button>
            <span>{quantity}</span>
            <button className="secondary" disabled={busy || quantity >= 99 || !item?.available} aria-label={'Add one ' + item?.name} onClick={() => changeQuantity(id, 1)}>+</button>
          </div>
        </div>
      })}
      {!!count && <>
        <label>Fulfilment <select value={fulfilment} disabled={busy} onChange={event => {
          setFulfilment(event.target.value as Fulfilment)
          requestKey.current = undefined
        }}><option>Pickup</option><option disabled={awsApplication && !manual && !options?.zones.length}>Delivery</option></select></label>
        {requiresZone && <label>Delivery zone<select value={zoneId} disabled={busy} onChange={event => {
          setZoneId(event.target.value)
          requestKey.current = undefined
        }}><option value="">Choose a zone</option>{options?.zones.map(item => <option key={item.id} value={item.id}>{item.name} · {money(item.fee)}</option>)}</select></label>}
        <p className="notice">{manual && fulfilment === 'Delivery' && !requiresZone ? 'The restaurant will confirm the delivery fee on WhatsApp before payment.' : total === undefined ? 'Remove unavailable items to continue.' : closed ? 'Online ordering is currently closed.' : manual ? 'Place your order, then contact the restaurant for UPI payment details.' : 'Demo payment only. No money will be collected.'}</p>
        {total !== undefined && <div className="row"><strong>Total</strong><strong>{money(total)}</strong></div>}
        <button disabled={closed || busy || total === undefined || (requiresZone && !zone)} onClick={() => void checkout()}>{manual ? 'Place order' : 'Simulate payment'}</button>
        {error && <p role="alert">{error}</p>}
      </>}
      <button className="secondary" onClick={() => go('Menu')}>Browse menu</button>
    </main>}

    {page === 'Track order' && <main className="wrap narrow stack">
      <h1>Track your order</h1>
      {trackingError && <p role="alert">{trackingError}</p>}
      {awsApplication && <form className="card stack" onSubmit={event => {
        event.preventDefault()
        const reference = String(new FormData(event.currentTarget).get('reference') ?? '').trim()
        if (reference === trackingId) void refreshTracking()
        else {
          setReceipt(undefined)
          setTrackingId(reference)
          sessionStorage.setItem('donnys-order', reference)
        }
      }}>
        <label>Order reference<input name="reference" maxLength={39} defaultValue={trackingId ?? ''} required /></label>
        <button>Find order</button>
      </form>}
      {!tracked ? <p>Your order will appear here after checkout or when you enter its reference.</p> : <article className="card stack">
        <h2 className="reference">Order {tracked.payment === 'Simulated' ? tracked.id.slice(0, 11) : tracked.id}</h2>
        <p>{tracked.fulfilment} · {tracked.cancelledAt ? 'Cancelled' : tracked.payment === 'Simulated' ? 'Simulated payment' : tracked.payment}</p>
        {tracked.feast && <p>Fulfilment · {indiaTime(tracked.feast.fulfilAt)}</p>}
        {tracked.cancelledAt ? <p>This reservation has been cancelled.</p> : tracked.payment === 'Awaiting UPI' ? (contact && <RestaurantDetails contact={contact} order={tracked} />) : <ol className="stages">{statuses.map(status => <li key={status} aria-current={tracked.status === status ? 'step' : undefined}>{status}</li>)}</ol>}
        {tracked.lines.map(line => <div className="row" key={line.itemId}><span>{line.name} × {line.quantity}</span>
          <span>{money(line.quantity * line.unitPrice)}</span></div>)}
        {tracked.delivery && <div className="row"><span>{tracked.delivery.name} delivery</span><span>{money(tracked.delivery.fee)}</span></div>}
        <div className="row"><strong>{tracked.payment === 'Simulated' ? 'Demo total' : tracked.deliveryFeePending ? 'Food subtotal' : 'Order total'}</strong><strong>{money(tracked.total)}</strong></div>
        {tracked.porterTrackingUrl && <a href={tracked.porterTrackingUrl} target="_blank" rel="noopener noreferrer">Track delivery with Porter</a>}
        <button className="secondary" onClick={() => void refreshTracking()}>Refresh status</button>
      </article>}
    </main>}

    <footer>{contact && <RestaurantDetails contact={contact} />}<strong>DONNY’S KITCHEN</strong><p>Good food. Great memories.</p></footer>
  </>
}
