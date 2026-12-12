import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { money } from '@donnys/domain'
import type { Order } from '@donnys/domain'
import type { Campaign, DeliveryZone } from '@donnys/domain/commerce'
import { bookingWindow, indiaTime } from '@donnys/domain/festive'
import type { FeastOffer, FeastPackage, FulfilmentSlot } from '@donnys/domain/festive'
import { api } from './api.js'

type OwnerData = { packages: FeastPackage[]; slots: FulfilmentSlot[]; bookingEnabled: boolean }
const indiaInput = (iso?: string | null) => iso ? new Date(Date.parse(iso) + 19_800_000).toISOString().slice(0, 16) : ''
const string = (form: FormData, name: string) => String(form.get(name) ?? '')
const optionalNumber = (form: FormData, name: string) => string(form, name) ? Number(form.get(name)) : null

function RecordEditor({ id, kind, onSaved, values, children }: {
  id: string; kind: string; onSaved: () => Promise<void>
  values: (form: FormData) => object; children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      await api('/staff/owner/festive/' + kind + '/' + id, {
        method: 'PATCH', body: JSON.stringify(values(new FormData(event.currentTarget))),
      })
      await onSaved()
      setMessage('Saved.')
    } catch (error) {
      setMessage((error as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return <form className="card stack" onSubmit={submit}>
    <fieldset className="stack" disabled={busy}>{children}</fieldset>
    {message && <p role="status">{message}</p>}
  </form>
}

function SlotForm({ slot, onSaved }: { slot?: FulfilmentSlot; onSaved: () => Promise<void> }) {
  const [id] = useState(() => slot?.id ?? crypto.randomUUID())
  return <RecordEditor id={id} kind="slots" onSaved={onSaved} values={form => ({
    startsAt: string(form, 'time'), fulfilment: form.get('fulfilment'),
    capacity: Number(form.get('capacity')), enabled: form.has('enabled'),
  })}>
    <h3>{slot ? indiaTime(slot.startsAt) + ' · ' + slot.fulfilment : 'Add fulfilment slot'}</h3>
    <label>Date and time (IST)<input name="time" type="datetime-local" defaultValue={indiaInput(slot?.startsAt)} required /></label>
    <label>Fulfilment method<select name="fulfilment" defaultValue={slot?.fulfilment ?? 'Pickup'}><option>Pickup</option><option>Delivery</option></select></label>
    <label>Package capacity<input name="capacity" type="number" min={1} max={10000} defaultValue={slot?.capacity} required /></label>
    {slot && <p>{slot.reserved} of {slot.capacity} packages reserved.</p>}
    <label className="check"><input name="enabled" type="checkbox" defaultChecked={slot?.enabled ?? true} /> Slot enabled</label>
    <button>{slot ? 'Save slot' : 'Add slot'}</button>
  </RecordEditor>
}

function PackageForm({ item, slots, campaigns, onSaved }: {
  item?: FeastPackage; slots: FulfilmentSlot[]; campaigns: Campaign[]; onSaved: () => Promise<void>
}) {
  const [id] = useState(() => item?.id ?? crypto.randomUUID())
  const [components, setComponents] = useState(() => item?.components.map(component => ({ ...component, key: crypto.randomUUID() })) ?? [])
  return <RecordEditor id={id} kind="packages" onSaved={onSaved} values={form => ({
    name: string(form, 'name'), description: string(form, 'description'), dietary: string(form, 'dietary'),
    allergens: string(form, 'allergens'), price: string(form, 'price') ? Math.round(Number(form.get('price')) * 100) : null,
    servings: optionalNumber(form, 'servings'), taxClassification: string(form, 'tax'), campaignId: string(form, 'campaign'),
    opensAt: string(form, 'opens') || null, cutoffAt: string(form, 'cutoff') || null, leadMinutes: optionalNumber(form, 'lead'),
    slotIds: form.getAll('slot'), verified: form.has('verified'), published: form.has('publish'),
    components: components.map(component => ({ name: string(form, 'name-' + component.key), quantity: string(form, 'quantity-' + component.key) })),
  })}>
    <h3>{item ? item.name + ' · ' + (item.published ? 'Published' : 'Draft') : 'Add festive package'}</h3>
    <label>Package name<input name="name" maxLength={100} defaultValue={item?.name} required /></label>
    <label>Description<input name="description" maxLength={500} defaultValue={item?.description} /></label>
    <div className="feast-fields">
      <label>Servings per package<input name="servings" type="number" min={1} max={1000} defaultValue={item?.servings ?? ''} /></label>
      <label>Final selling price (INR)<input name="price" type="number" min="0.01" max="100000" step="0.01" defaultValue={item?.price ? item.price / 100 : ''} /></label>
    </div>
    <label>Tax classification<input name="tax" maxLength={120} defaultValue={item?.taxClassification} /></label>
    <label>Dietary information<input name="dietary" maxLength={200} defaultValue={item?.dietary} /></label>
    <label>Allergen information<input name="allergens" maxLength={300} defaultValue={item?.allergens} /></label>
    <fieldset className="stack"><legend>Package components</legend>
      {components.map((component, index) => <div className="feast-fields" key={component.key}>
        <label>Component {index + 1}<input name={'name-' + component.key} maxLength={100} defaultValue={component.name} required /></label>
        <label>Quantity {index + 1}<input name={'quantity-' + component.key} maxLength={40} defaultValue={component.quantity} required /></label>
        <button className="secondary" type="button" onClick={() => setComponents(all => all.filter(value => value.key !== component.key))}>Remove component {index + 1}</button>
      </div>)}
      {components.length < 30 && <button className="secondary" type="button" onClick={() => setComponents(all => [...all, { key: crypto.randomUUID(), name: '', quantity: '' }])}>Add component</button>}
    </fieldset>
    <label>Campaign<select name="campaign" defaultValue={item?.campaignId ?? ''}>
      <option value="">Choose a campaign</option>{campaigns.map(campaign => <option value={campaign.id} key={campaign.id}>{campaign.title}</option>)}
    </select></label>
    <div className="feast-fields">
      <label>Orders open (IST)<input name="opens" type="datetime-local" defaultValue={indiaInput(item?.opensAt)} /></label>
      <label>Order cutoff (IST)<input name="cutoff" type="datetime-local" defaultValue={indiaInput(item?.cutoffAt)} /></label>
      <label>Lead time (minutes)<input name="lead" type="number" min={0} max={525600} defaultValue={item?.leadMinutes ?? ''} /></label>
    </div>
    <fieldset className="stack"><legend>Fulfilment slots</legend>
      {!slots.length && <p>Create a slot to assign a fulfilment date.</p>}
      {slots.map(slot => <label className="check" key={slot.id}><input type="checkbox" name="slot" value={slot.id} defaultChecked={item?.slotIds.includes(slot.id)} /> {indiaTime(slot.startsAt)} · {slot.fulfilment}{slot.enabled ? '' : ' · Closed'}</label>)}
    </fieldset>
    <label className="check"><input name="verified" type="checkbox" /> I verified these details against the restaurant’s approved menu.</label>
    <label className="check"><input name="publish" type="checkbox" defaultChecked={item?.published ?? false} /> Publish within the campaign</label>
    <button>Save package</button>
  </RecordEditor>
}

export function OwnerFestive({ campaigns }: { campaigns: Campaign[] }) {
  const [data, setData] = useState<OwnerData>()
  const [error, setError] = useState('')
  const [freshSlot, setFreshSlot] = useState(0)
  const [freshPackage, setFreshPackage] = useState(0)
  async function refresh() {
    setError('')
    try { setData(await api<OwnerData>('/staff/owner/festive')) } catch (failure) { setError((failure as Error).message) }
  }
  useEffect(() => { void refresh() }, [])
  return <section className="stack">
    <a href="/admin?guide=festive">How to use festive pre-orders</a>
    {error && <p role="alert">{error} <button onClick={() => void refresh()}>Retry</button></p>}
    {!data && !error && <p role="status">Loading festive packages…</p>}
    {data && <>
      {!data.bookingEnabled && <p className="notice">Online festive reservations are disabled.</p>}
      <h2>Fulfilment slots</h2>
      <div className="grid">
        <SlotForm key={'new-slot-' + freshSlot} onSaved={async () => { await refresh(); setFreshSlot(value => value + 1) }} />
        {data.slots.map(slot => <SlotForm key={slot.id} slot={slot} onSaved={refresh} />)}
      </div>
      <h2>Packages</h2>
      <div className="grid">
        <PackageForm key={'new-package-' + freshPackage} slots={data.slots} campaigns={campaigns} onSaved={async () => { await refresh(); setFreshPackage(value => value + 1) }} />
        {data.packages.map(item => <PackageForm key={item.id + '-' + item.version} item={item} slots={data.slots} campaigns={campaigns} onSaved={refresh} />)}
      </div>
    </>}
  </section>
}

function OfferCard({ offer, enabled, zones, onOrder }: {
  offer: FeastOffer; enabled: boolean; zones: DeliveryZone[]; onOrder: (order: Order) => void
}) {
  const { package: item, slots } = offer
  const [slotId, setSlotId] = useState('')
  const [zoneId, setZoneId] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<{ selection: string; key: string } | undefined>(undefined)
  const slot = slots.find(value => value.id === slotId)
  const zone = zones.find(value => value.id === zoneId)
  const needsZone = slot?.fulfilment === 'Delivery' && zones.length > 0
  const total = (item.price ?? 0) * quantity + (needsZone ? zone?.fee ?? 0 : 0)
  const now = new Date().toISOString()
  async function reserve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!slot || busy || (needsZone && !zone) || !enabled) return
    const submitted = { packageId: item.id, version: item.version, slotId, quantity, zoneId: needsZone ? zone?.id : undefined, expectedTotal: total }
    const selection = JSON.stringify(submitted)
    if (request.current?.selection !== selection) request.current = { selection, key: crypto.randomUUID() }
    setBusy(true)
    setError('')
    try {
      const order = await api<Order>('/festive/preorders', {
        method: 'POST', body: selection, headers: { 'Idempotency-Key': request.current.key },
      })
      onOrder(order)
    } catch (failure) { setError((failure as Error).message) } finally { setBusy(false) }
  }
  return <article className="card stack">
    <h2>{item.name}</h2><p>{item.description}</p>
    <p>{money(item.price ?? 0)} per package · Serves {item.servings}</p>
    <ul>{item.components.map((component, index) => <li key={index}>{component.quantity} · {component.name}</li>)}</ul>
    <p>{item.dietary}</p><p>Allergens · {item.allergens}</p>
    {item.cutoffAt && <p>Order cutoff · {indiaTime(item.cutoffAt)}</p>}
    {enabled && slots.length > 0 ? <form className="stack" onSubmit={reserve}>
      <label>Fulfilment date<select value={slotId} onChange={event => { setSlotId(event.target.value); setZoneId('') }} required>
        <option value="">Choose a date and time</option>{slots.map(value => <option key={value.id} value={value.id}
          disabled={!bookingWindow(item, value, now) || value.reserved >= value.capacity}>
          {indiaTime(value.startsAt)} · {value.fulfilment}{value.reserved >= value.capacity ? ' · Sold out' : !bookingWindow(item, value, now) ? ' · Booking closed' : ''}
        </option>)}
      </select></label>
      <label>Packages<input type="number" min={1} max={slot ? Math.min(99, slot.capacity - slot.reserved) : 99} value={quantity} onChange={event => setQuantity(Number(event.target.value))} required /></label>
      {needsZone && <label>Delivery zone<select value={zoneId} onChange={event => setZoneId(event.target.value)} required>
        <option value="">Choose a zone</option>{zones.map(value => <option key={value.id} value={value.id}>{value.name} · {money(value.fee)}</option>)}
      </select></label>}
      {slot?.fulfilment === 'Delivery' && !needsZone && <p>The restaurant will confirm delivery cost before payment.</p>}
      <strong>{money(total)}</strong>
      <button disabled={busy || !slot || (needsZone && !zone)}>Reserve for manual UPI</button>
      {error && <p role="alert">{error}</p>}
    </form> : <p>Online reservations are currently unavailable.</p>}
  </article>
}

export function FestiveOffers({ zones, onOrder }: { zones: DeliveryZone[]; onOrder: (order: Order) => void }) {
  const [data, setData] = useState<{ offers: FeastOffer[]; bookingEnabled: boolean }>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api<{ offers: FeastOffer[]; bookingEnabled: boolean }>('/festive').then(value => { if (active) setData(value) })
      .catch(failure => { if (active) setError((failure as Error).message) })
    return () => { active = false }
  }, [])
  if (error) return <p role="alert">{error}</p>
  if (!data) return <p role="status">Loading festive packages…</p>
  if (!data.offers.length) return <p>No confirmed festive packages are available.</p>
  return <div className="grid">{data.offers.map(offer => <OfferCard key={offer.package.id + '-' + offer.package.version}
    offer={offer} enabled={data.bookingEnabled} zones={zones} onOrder={onOrder} />)}</div>
}
