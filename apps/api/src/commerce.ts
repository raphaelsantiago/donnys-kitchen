import type { AuditEvent, BillingDraft, Campaign, Commerce, DeliveryZone, PublicOptions, Quote, Reconciliation, RestaurantContact } from '@donnys/domain/commerce'
import type { Enquiry, Order } from '@donnys/domain'
import type { Store, Write } from './store.js'

export function audit(actor: string, action: string, resource: string): Write {
  return { kind: 'audit', id: crypto.randomUUID(), value: { actor, action, resource, at: new Date().toISOString() } }
}

export async function restaurantContact(store: Store) {
  return (await store.get<RestaurantContact>({ kind: 'restaurant', id: 'contact' }))?.value
}

export async function publicOptions(store: Store, manualOrders: boolean): Promise<PublicOptions> {
  const [zones, campaigns, restaurant] = await Promise.all([
    store.list<DeliveryZone>('zone'), store.list<Campaign>('campaign'), restaurantContact(store),
  ])
  const now = new Date().toISOString()
  return {
    restaurant,
    orderingMode: manualOrders ? (restaurant?.acceptOrders ? 'manual' : 'closed') : 'preview',
    zones: zones.filter(zone => zone.enabled),
    campaign: campaigns.filter(item => item.enabled && item.startsAt <= now && now < item.endsAt)
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt))[0],
  }
}

export async function ownerCommerce(store: Store): Promise<Commerce> {
  const [zones, campaigns, quotes, billing, reconciliation, history, restaurant] = await Promise.all([
    store.list<DeliveryZone>('zone'), store.list<Campaign>('campaign'), store.list<Quote>('quote'),
    store.list<BillingDraft>('billing'), store.list<Reconciliation>('reconciliation'), store.list<AuditEvent>('audit'), restaurantContact(store),
  ])
  return { zones, campaigns, quotes, billing, reconciliation, restaurant, audit: history.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100) }
}

type Change = { value: unknown; status: number }
const reject = (error: string, status = 400): Change => ({ value: { error }, status })
const isText = (text: unknown, max: number): text is string => typeof text === 'string' && text.trim().length > 0 && text.length <= max
const isMoney = (value: unknown, minimum = 0): value is number => typeof value === 'number' &&
  Number.isSafeInteger(value) && value >= minimum && value <= 100_000_000
const dateTime = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return
  const result = new Date(value)
  return Number.isFinite(result.getTime()) ? result.toISOString() : undefined
}

export async function getQuote(store: Store, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return undefined
  const entry = await store.get<Quote>({ kind: 'quote', id })
  return entry?.value.status === 'Draft' ? undefined : entry
}

export async function acceptQuote(store: Store, id: string): Promise<Change> {
  const current = await getQuote(store, id)
  if (!current) return reject('Quote not found.', 404)
  if (current.value.status === 'Accepted') return { value: current.value, status: 200 }
  const value: Quote = { ...current.value, status: 'Accepted' }
  const saved = await store.write([
    { kind: 'quote', id, value, revision: current.revision },
    audit('customer', 'quote:accepted', id),
  ])
  return saved ? { value, status: 200 } : reject('The quote changed. Refresh and try again.', 409)
}

export async function changeCommerce(store: Store, actor: string, kind: string, id: string, input: Record<string, unknown>): Promise<Change> {
  if (!/^[a-zA-Z0-9-]{1,64}$/.test(id)) return reject('Invalid record reference.')
  const key = { kind, id }
  const old = await store.get<DeliveryZone | Campaign | Quote | BillingDraft | Reconciliation | RestaurantContact>(key)
  let value: DeliveryZone | Campaign | Quote | BillingDraft | Reconciliation | RestaurantContact
  switch (kind) {
    case 'restaurant': {
      if (id !== 'contact') return reject('Route not found.', 404)
      const { whatsapp, phone, alternatePhone, alternateWhatsApp, contactName, email, address, acceptOrders } = input
      const validNumber = (value: unknown): value is string => typeof value === 'string' && /^\+[1-9]\d{7,14}$/.test(value)
      if (!validNumber(whatsapp) || !validNumber(phone) || typeof acceptOrders !== 'boolean' ||
        (alternatePhone !== undefined && alternatePhone !== '' && !validNumber(alternatePhone)) ||
        (alternateWhatsApp === true && !validNumber(alternatePhone)) ||
        (alternateWhatsApp !== undefined && typeof alternateWhatsApp !== 'boolean') ||
        (contactName !== undefined && (typeof contactName !== 'string' || contactName.length > 80)) ||
        (email !== undefined && email !== '' && (typeof email !== 'string' || email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) ||
        (address !== undefined && (typeof address !== 'string' || address.length > 240))) {
        return reject('Enter public WhatsApp and phone numbers with country codes, and valid optional contact details.')
      }
      value = {
        whatsapp, phone, alternatePhone: typeof alternatePhone === 'string' ? alternatePhone || undefined : undefined,
        alternateWhatsApp: alternateWhatsApp === true,
        contactName: typeof contactName === 'string' ? contactName.trim() || undefined : undefined,
        email: typeof email === 'string' ? email.trim() || undefined : undefined,
        address: typeof address === 'string' ? address.trim() || undefined : undefined, acceptOrders,
      }
      break
    }
    case 'zone': {
      const { name, fee, enabled } = input
      if (!isText(name, 80) || !isMoney(fee) || typeof enabled !== 'boolean') return reject('Enter a zone name, fee and availability.')
      value = { id, name: name.trim(), fee, enabled }
      break
    }
    case 'campaign': {
      const { title, enabled } = input
      const startsAt = dateTime(input.startsAt)
      const endsAt = dateTime(input.endsAt)
      if (!isText(title, 100) || !startsAt || !endsAt || startsAt >= endsAt || typeof enabled !== 'boolean') return reject('Enter a title and a valid campaign window.')
      value = { id, title: title.trim(), startsAt, endsAt, enabled }
      break
    }
    case 'quote': {
      const enquiry = await store.get<Enquiry>({ kind: 'enquiry', id })
      if (enquiry?.value.kind !== 'Catering') return reject('Catering enquiry not found.', 404)
      const { description, total, depositDue, status, demoDepositReceived } = input
      const previous = old?.value as Quote | undefined
      if (!isText(description, 500) || !isMoney(total, 1) || !isMoney(depositDue) || depositDue > total ||
        (status !== 'Draft' && status !== 'Issued' && status !== 'Accepted') || typeof demoDepositReceived !== 'boolean') {
        return reject('Enter a quote amount, description and deposit.')
      }
      if ((status === 'Accepted' || demoDepositReceived) && previous?.status !== 'Accepted') {
        return reject('The customer must accept this quote first.', 409)
      }
      if (previous?.status === 'Accepted' && (status !== 'Accepted' || total !== previous.total ||
        depositDue !== previous.depositDue || description.trim() !== previous.description)) {
        return reject('Accepted quote terms are fixed.', 409)
      }
      if (demoDepositReceived && !depositDue) return reject('This quote has no deposit.')
      value = { id, description: description.trim(), total, depositDue, status, demoDepositReceived }
      break
    }
    case 'billing': {
      const { account, description, total, status } = input
      if (!isText(account, 100) || !isText(description, 500) || !isMoney(total, 1) ||
        (status !== 'Draft' && status !== 'Reviewed')) return reject('Enter the account, description and billing amount.')
      value = { id, account: account.trim(), description: description.trim(), total, status }
      break
    }
    case 'reconciliation': {
      const order = await store.get<Order>({ kind: 'order', id })
      if (!order) return reject('Order not found.', 404)
      const { state, note } = input
      const previous = old?.value as Reconciliation | undefined
      if (!isText(note, 200) || (state !== 'Reviewed' && state !== 'Refund requested' && state !== 'Sample refund recorded')) {
        return reject('Choose a reconciliation status and enter a note.')
      }
      if (state === 'Sample refund recorded' && previous?.state !== 'Refund requested' && previous?.state !== state) {
        return reject('Record the refund request first.', 409)
      }
      value = { id, state, note: note.trim() }
      break
    }
    default: return reject('Route not found.', 404)
  }
  const saved = await store.write([
    { ...key, value, revision: old?.revision },
    audit(actor, kind + ':updated', id),
  ])
  return saved ? { value, status: 200 } : reject('This record changed. Refresh and try again.', 409)
}
