import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { money } from '@donnys/domain'
import type { Enquiry, Order } from '@donnys/domain'
import type { BillingDraft, Campaign, Commerce, DeliveryZone, Quote, RestaurantContact } from '@donnys/domain/commerce'
import { api } from './api.js'

type Refresh = () => Promise<void>
type Fields = Record<string, string | boolean | number>
const paise = (fields: FormData, name: string) => Math.round(Number(fields.get(name)) * 100)
const text = (fields: FormData, name: string) => String(fields.get(name) ?? '')
const rupees = (amount?: number) => amount === undefined ? '' : amount / 100
const inIndia = (value?: string) => value ? new Date(new Date(value).getTime() + 19_800_000).toISOString().slice(0, 16) : ''

function Editor({ title, kind, id, children, values, refresh }: {
  title: string; kind: string; id: string; children: ReactNode
  values: (fields: FormData, action: string) => Fields; refresh: Refresh
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    setBusy(true)
    setMessage('')
    try {
      await api('/staff/owner/commerce/' + kind + '/' + id, {
        method: 'PATCH', body: JSON.stringify(values(new FormData(form), button?.value ?? '')),
      })
      await refresh()
      setMessage('Saved.')
    } catch (failure) {
      setMessage((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return <form className="card stack" onSubmit={submit}>
    <h3>{title}</h3>
    <fieldset className="stack" disabled={busy}>{children}</fieldset>
    {message && <p role="status">{message}</p>}
  </form>
}

function Amount({ name, label, value, minimum = 0 }: { name: string; label: string; value?: number; minimum?: number }) {
  return <label>{label} (INR)<input name={name} type="number" min={minimum} max={1000000} step="0.01" defaultValue={rupees(value)} required /></label>
}

export function QuoteEditor({ enquiry, quote, refresh }: { enquiry: Enquiry; quote?: Quote; refresh: Refresh }) {
  const accepted = quote?.status === 'Accepted'
  return <Editor title={enquiry.occasion} kind="quote" id={enquiry.id} refresh={refresh}
    values={(form, action) => ({
      description: text(form, 'description'), total: paise(form, 'total'), depositDue: paise(form, 'deposit'),
      status: accepted ? 'Accepted' : action === 'issue' ? 'Issued' : 'Draft',
      demoDepositReceived: form.has('received'),
    })}>
    <p>{enquiry.guests} guests · {enquiry.date} · {quote?.status ?? 'New enquiry'}</p>
    <label>Package description<input name="description" maxLength={500} defaultValue={quote?.description ?? ''} readOnly={accepted} required /></label>
    {accepted && <p>Accepted total {money(quote.total)} · Deposit {money(quote.depositDue)}</p>}
    {accepted ? <>
      <input type="hidden" name="total" value={rupees(quote.total)} />
      <input type="hidden" name="deposit" value={rupees(quote.depositDue)} />
    </> : <>
      <Amount name="total" label="Quote total" value={quote?.total} minimum={0.01} />
      <Amount name="deposit" label="Deposit" value={quote?.depositDue ?? 0} />
    </>}
    {accepted && quote.depositDue > 0 && <label className="check"><input type="checkbox" name="received" defaultChecked={quote.demoDepositReceived} /> Sample deposit received</label>}
    <div className="actions">
      <button value="draft">{accepted ? 'Save deposit status' : 'Save draft'}</button>
      {!accepted && <button value="issue">Issue sample quote</button>}
    </div>
    {quote && quote.status !== 'Draft' && <p>Customer quote reference <code className="reference">{quote.id}</code></p>}
  </Editor>
}

function ZoneEditor({ zone, refresh }: { zone?: DeliveryZone; refresh: Refresh }) {
  const [id] = useState(() => zone?.id ?? crypto.randomUUID())
  return <Editor title={zone ? zone.name : 'Add delivery zone'} kind="zone" id={id} refresh={refresh}
    values={form => ({ name: text(form, 'name'), fee: paise(form, 'fee'), enabled: form.has('enabled') })}>
    <label>Zone name<input name="name" maxLength={80} defaultValue={zone?.name} required /></label>
    <Amount name="fee" label="Delivery fee" value={zone?.fee ?? 0} />
    <label className="check"><input name="enabled" type="checkbox" defaultChecked={zone?.enabled ?? true} /> Available at checkout</label>
    <button>Save zone</button>
  </Editor>
}

function CampaignEditor({ campaign, refresh }: { campaign?: Campaign; refresh: Refresh }) {
  const [id] = useState(() => campaign?.id ?? crypto.randomUUID())
  return <Editor title={campaign?.title ?? 'Schedule a campaign'} kind="campaign" id={id} refresh={refresh} values={form => ({
    title: text(form, 'title'), startsAt: text(form, 'start') + ':00+05:30',
    endsAt: text(form, 'end') + ':00+05:30', enabled: form.has('enabled'),
  })}>
    <label>Banner text<input name="title" maxLength={100} defaultValue={campaign?.title} required /></label>
    <label>Starts (India time)<input name="start" type="datetime-local" defaultValue={inIndia(campaign?.startsAt)} required /></label>
    <label>Ends (India time)<input name="end" type="datetime-local" defaultValue={inIndia(campaign?.endsAt)} required /></label>
    <label className="check"><input name="enabled" type="checkbox" defaultChecked={campaign?.enabled ?? true} /> Enabled</label>
    <button>Save campaign</button>
  </Editor>
}

function BillingEditor({ bill, enquiry, refresh }: { bill?: BillingDraft; enquiry?: Enquiry; refresh: Refresh }) {
  const [id] = useState(() => bill?.id ?? enquiry?.id ?? crypto.randomUUID())
  return <Editor title={bill?.account ?? (enquiry ? enquiry.occasion + ' · ' + enquiry.guests + ' meals' : 'New corporate billing draft')}
    kind="billing" id={id} refresh={refresh} values={(form, action) => ({
      account: text(form, 'account'), description: text(form, 'description'),
      total: paise(form, 'total'), status: action === 'review' ? 'Reviewed' : 'Draft',
    })}>
    {bill && <p>{bill.status} · Sample pro forma reference {bill.id.slice(0, 8)}</p>}
    <label>Sample account name<input name="account" defaultValue={bill?.account} maxLength={100} required /></label>
    <label>Description<input name="description" defaultValue={bill?.description ?? enquiry?.occasion} maxLength={500} required /></label>
    <Amount name="total" label="Pro forma amount" value={bill?.total} minimum={0.01} />
    <div className="actions"><button value="draft">Save draft</button><button value="review">Mark reviewed</button>
      {bill && <button type="button" className="secondary" onClick={event => {
        const card = event.currentTarget.closest('form')
        card?.classList.add('printable-draft')
        try { window.print() } finally { card?.classList.remove('printable-draft') }
      }}>Print pro forma preview</button>}</div>
    <p>Sample pro forma · No statutory invoice issued</p>
  </Editor>
}

function ContactEditor({ contact, refresh }: { contact?: RestaurantContact; refresh: Refresh }) {
  return <Editor title="Restaurant contact and UPI ordering" kind="restaurant" id="contact" refresh={refresh}
    values={form => ({
      whatsapp: text(form, 'whatsapp').trim(), phone: text(form, 'phone').trim(),
      alternatePhone: text(form, 'alternatePhone').trim(), alternateWhatsApp: form.has('alternateWhatsApp'), contactName: text(form, 'contactName').trim(),
      email: text(form, 'email').trim(), address: text(form, 'address').trim(), acceptOrders: form.has('acceptOrders'),
    })}>
    <p>These details appear on the public website. Use the restaurant's business contact details.</p>
    <label>WhatsApp number<input name="whatsapp" type="tel" placeholder="+91…" defaultValue={contact?.whatsapp} required /></label>
    <label>Phone number<input name="phone" type="tel" placeholder="+91…" defaultValue={contact?.phone} required /></label>
    <label>Alternate phone<input name="alternatePhone" type="tel" placeholder="+91…" defaultValue={contact?.alternatePhone} /></label>
    <label className="check"><input name="alternateWhatsApp" type="checkbox" defaultChecked={contact?.alternateWhatsApp} /> Alternate number also accepts WhatsApp</label>
    <label>Contact name<input name="contactName" maxLength={80} defaultValue={contact?.contactName} /></label>
    <label>Public email<input name="email" type="email" maxLength={160} defaultValue={contact?.email} /></label>
    <label>Public address<input name="address" maxLength={240} defaultValue={contact?.address} /></label>
    <label className="check"><input name="acceptOrders" type="checkbox" defaultChecked={contact?.acceptOrders} /> Accept orders for manual UPI payment</label>
    <button>Save restaurant details</button>
  </Editor>
}

export function CommercePanel({ tab, commerce, orders, enquiries, refresh }: {
  tab: string; commerce: Commerce; orders: Order[]; enquiries: Enquiry[]; refresh: Refresh
}) {
  const [newZone, setNewZone] = useState(0)
  const [newCampaign, setNewCampaign] = useState(0)
  const [newBill, setNewBill] = useState(0)
  if (tab === 'Contact') return <ContactEditor contact={commerce.restaurant} refresh={refresh} />
  if (tab === 'Delivery') return <div className="grid">
    <ZoneEditor key={'new' + newZone} refresh={async () => { await refresh(); setNewZone(value => value + 1) }} />
    {commerce.zones.map(zone => <ZoneEditor key={zone.id} zone={zone} refresh={refresh} />)}
  </div>
  if (tab === 'Campaigns') return <div className="grid">
    <CampaignEditor key={'new' + newCampaign} refresh={async () => { await refresh(); setNewCampaign(value => value + 1) }} />
    {commerce.campaigns.map(campaign => <CampaignEditor key={campaign.id} campaign={campaign} refresh={refresh} />)}
  </div>
  if (tab === 'Billing') return <div className="grid">
    <BillingEditor key={'new' + newBill} refresh={async () => { await refresh(); setNewBill(value => value + 1) }} />
    {enquiries.filter(enquiry => enquiry.kind === 'Corporate' && !commerce.billing.some(bill => bill.id === enquiry.id))
      .map(enquiry => <BillingEditor key={enquiry.id} enquiry={enquiry} refresh={refresh} />)}
    {commerce.billing.map(bill => <BillingEditor key={bill.id} bill={bill} refresh={refresh} />)}
  </div>
  if (tab === 'Finance') {
    const sampleOrders = orders.filter(order => order.payment === 'Simulated')
    return sampleOrders.length ? <div className="grid">{sampleOrders.map(order => {
    const existing = commerce.reconciliation.find(entry => entry.id === order.id)
    return <Editor key={order.id} title={order.id.slice(0, 11) + ' · ' + money(order.total)}
      kind="reconciliation" id={order.id} refresh={refresh} values={form => ({ state: text(form, 'state'), note: text(form, 'note') })}>
      <label>Status<select name="state" defaultValue={existing?.state ?? 'Reviewed'}>
        <option>Reviewed</option><option>Refund requested</option><option>Sample refund recorded</option>
      </select></label>
      <label>Reconciliation note<input name="note" defaultValue={existing?.note} maxLength={200} required /></label>
      <button>Save sample record</button>
    </Editor>
  })}</div> : <p>No sample orders to reconcile.</p>
  }
  if (tab === 'Audit') return <div className="card table-wrap">
    <table><thead><tr><th>Time</th><th>Action</th><th>Resource</th><th>Actor</th></tr></thead>
      <tbody>{commerce.audit.map((event, index) => <tr key={event.at + index}>
        <td>{new Date(event.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
        <td>{event.action}</td><td>{event.resource}</td><td>{event.actor}</td>
      </tr>)}</tbody>
    </table>{!commerce.audit.length && <p>No staff activity yet.</p>}
  </div>
  return null
}
