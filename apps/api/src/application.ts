import { nextStatus, priceOrder } from '@donnys/domain'
import type { Enquiry, Order } from '@donnys/domain'
import { canUseStaffView, staffRole } from '@donnys/domain/access'
import { acceptQuote, audit, changeCommerce, getQuote, ownerCommerce, publicOptions, restaurantContact } from './commerce.js'
import type { DeliveryZone } from '@donnys/domain/commerce'
import { catalogue, menuPhoto, saveMenuItem } from './menu-management.js'
import type { FeastPackage, FulfilmentSlot } from '@donnys/domain/festive'
import { festiveOffers, releaseFeast, reserveFeast, saveFestive } from './festive.js'
import type { Store } from './store.js'

type Claims = Record<string, unknown>
const orderId = /^DK-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const json = (value: unknown, status = 200) => Response.json(value, {
  status, headers: { 'cache-control': 'no-store' },
})
const problem = (message: string, status: number) => json({ error: message }, status)

export function createApplication(store: Store, { manualOrders = false, festivePreorders = false, clock = () => new Date().toISOString() } = {}) {
  return async (request: Request, claims?: Claims): Promise<Response> => {
    const path = new URL(request.url).pathname
    const { method } = request
    const role = claims?.token_use === 'access' && typeof claims.sub === 'string'
      ? staffRole(claims['cognito:groups']) : undefined
    const actor = typeof claims?.sub === 'string' ? claims.sub : ''
    const ownerRoute = path.startsWith('/api/staff/owner')
    const kitchenRoute = path.startsWith('/api/staff/kitchen')
    if (ownerRoute || kitchenRoute) {
      if (!claims) return problem('Staff sign-in is required.', 401)
      if (!canUseStaffView(role, ownerRoute ? 'Owner' : 'Kitchen')) return problem('Your account cannot access this view.', 403)
    }

    if (method === 'GET') {
      if (path === '/api/festive') return json({
        offers: await festiveOffers(store, clock()),
        bookingEnabled: manualOrders && festivePreorders && !!(await restaurantContact(store))?.acceptOrders,
      })
      if (path === '/api/staff/owner/festive') {
        const [packages, slots] = await Promise.all([store.list<FeastPackage>('feast'), store.list<FulfilmentSlot>('feast-slot')])
        return json({ packages, slots, bookingEnabled: manualOrders && festivePreorders })
      }
      if (path === '/api/health') return json({ status: 'ok' })
      if (path === '/api/options') return json(await publicOptions(store, manualOrders))
      if (path.startsWith('/api/quotes/')) {
        const quote = await getQuote(store, path.slice('/api/quotes/'.length))
        return quote ? json(quote.value) : problem('Quote not found.', 404)
      }
      if (path.startsWith('/api/menu-images/')) {
        const [id, version, extra] = path.slice('/api/menu-images/'.length).split('/')
        if (id && version && extra === undefined) {
          const photo = await menuPhoto(store, id, version)
          if (photo) return photo
        }
        return problem('Menu photo not found.', 404)
      }
      if (path === '/api/menu') return json((await catalogue(store)).filter(item => item.available))
      if (path === '/api/staff/session') {
        return role ? json({ role }) : problem('A staff account is required.', claims ? 403 : 401)
      }
      if (path === '/api/staff/owner') {
        const [items, orders, enquiries, commerce] = await Promise.all([
          catalogue(store), store.list<Order>('order'), store.list<Enquiry>('enquiry'), ownerCommerce(store),
        ])
        return json({ catalogue: items, orders: newest(orders), enquiries: newest(enquiries), commerce })
      }
      if (path === '/api/staff/kitchen') {
        const orders = await store.list<Order>('order')
        return json({ orders: newest(orders.filter(order => !order.cancelledAt && (manualOrders ? order.payment === 'UPI confirmed' : order.payment !== 'Awaiting UPI'))).map(({ id, fulfilment, status, lines, feast }) => ({
          id, fulfilment, status, feast, lines: lines.map(({ itemId, name, quantity }) => ({ itemId, name, quantity })),
        })) })
      }
      const id = path.slice('/api/orders/'.length)
      if (path.startsWith('/api/orders/') && orderId.test(id)) {
        const order = await store.get<Order>({ kind: 'order', id })
        return order ? json(order.value) : problem('Order not found.', 404)
      }
      return problem('Route not found.', 404)
    }

    if (!['POST', 'PATCH'].includes(method)) return problem('Route not found.', 404)
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return problem('Use application/json.', 415)
    }
    let data: Record<string, unknown>
    try {
      const input: unknown = await request.json()
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error()
      data = input as Record<string, unknown>
    } catch {
      return problem('Send a JSON object.', 400)
    }

    if (method === 'POST' && path === '/api/festive/preorders') {
      const outcome = await reserveFeast(store, request.headers.get('idempotency-key'), data, clock(), manualOrders && festivePreorders)
      return json(outcome.value, outcome.status)
    }
    if (method === 'PATCH' && path.startsWith('/api/staff/owner/festive/')) {
      const [resource, id, extra] = path.slice('/api/staff/owner/festive/'.length).split('/')
      if (!resource || !id || extra !== undefined) return problem('Festive record not found.', 404)
      const outcome = await saveFestive(store, actor, resource, id, data, clock())
      return json(outcome.value, outcome.status)
    }

    if (method === 'POST' && path.startsWith('/api/quotes/')) {
      const outcome = await acceptQuote(store, path.slice('/api/quotes/'.length))
      return json(outcome.value, outcome.status)
    }

    if (method === 'PATCH' && path.startsWith('/api/staff/owner/commerce/')) {
      const [kind, id, extra] = path.slice('/api/staff/owner/commerce/'.length).split('/')
      if (!id || extra !== undefined) return problem('Route not found.', 404)
      const outcome = await changeCommerce(store, actor, kind, id, data)
      return json(outcome.value, outcome.status)
    }

    if (method === 'POST' && path === '/api/orders') {
      const { cart, fulfilment, zoneId } = data
      const key = request.headers.get('idempotency-key')
      if (!key || !/^[a-zA-Z0-9_-]{20,100}$/.test(key)) return problem('Invalid checkout request key.', 400)
      if (!cart || typeof cart !== 'object' || Array.isArray(cart)) return problem('Invalid bag.', 400)
      if (fulfilment !== 'Pickup' && fulfilment !== 'Delivery') return problem('Choose a fulfilment method.', 400)
      const entries = Object.entries(cart).sort(([a], [b]) => a.localeCompare(b))
      if (entries.length > 100) return problem('Invalid bag.', 400)
      const fingerprint = JSON.stringify([fulfilment, fulfilment === 'Delivery' ? zoneId : null, entries])
      const lookup = { kind: 'checkout', id: key }
      const replay = async () => {
        const saved = await store.get<{ fingerprint: string; order: Order }>(lookup)
        if (!saved) return undefined
        return saved.value.fingerprint === fingerprint ? json((await store.get<Order>({ kind: 'order', id: saved.value.order.id }))?.value ?? saved.value.order) : problem('This request key was already used.', 409)
      }
      const existing = await replay()
      if (existing) return existing
      if (manualOrders && !(await restaurantContact(store))?.acceptOrders) return problem('The restaurant is not accepting online orders.', 503)
      const items = await catalogue(store)
      let priced
      try {
        priced = priceOrder(items, cart as Record<string, number>)
      } catch (error) {
        return problem((error as Error).message, 400)
      }
      let delivery: Order['delivery']
      let deliveryFeePending = false
      if (fulfilment === 'Delivery') {
        if (manualOrders && !zoneId && !(await store.list<DeliveryZone>('zone')).some(zone => zone.enabled)) {
          deliveryFeePending = true
        } else {
          if (typeof zoneId !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(zoneId)) return problem('Choose an available delivery zone.', 400)
          const zone = await store.get<DeliveryZone>({ kind: 'zone', id: zoneId })
          if (!zone?.value.enabled) return problem('This delivery zone is unavailable.', 400)
          delivery = { zoneId, name: zone.value.name, fee: zone.value.fee }
        }
      }
      const total = priced.total + (delivery?.fee ?? 0)
      if (manualOrders && data.expectedTotal !== total) return problem('The order total changed. Refresh your bag and try again.', 409)
      const order: Order = {
        ...priced, total, delivery, deliveryFeePending, id: 'DK-' + crypto.randomUUID(), fulfilment, status: 'Confirmed',
        payment: manualOrders ? 'Awaiting UPI' : 'Simulated', createdAt: new Date().toISOString(),
      }
      const saved = await store.write([
        { ...lookup, value: { fingerprint, order }, expiresAt: Math.floor(Date.now() / 1000) + 86400 },
        { kind: 'order', id: order.id, value: order },
      ])
      return saved ? json(order, 201) : (await replay()) ?? problem('Retry checkout.', 409)
    }

    if (method === 'POST' && path === '/api/enquiries') {
      const { kind, occasion, guests, date } = data
      if (kind !== 'Catering' && kind !== 'Corporate') return problem('Choose an enquiry type.', 400)
      if (typeof occasion !== 'string' || !occasion.trim() || occasion.length > 100) return problem('Enter a sample occasion up to 100 characters.', 400)
      if (typeof guests !== 'number' || !Number.isInteger(guests) || guests < 1 || guests > 10000) return problem('Enter a guest count between 1 and 10,000.', 400)
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return problem('Choose an event date.', 400)
      const event = new Date(date)
      if (!Number.isFinite(event.getTime()) || event.toISOString().slice(0, 10) !== date) return problem('Choose a valid event date.', 400)
      const enquiry: Enquiry = { id: crypto.randomUUID(), kind, occasion: occasion.trim(), guests, date, createdAt: new Date().toISOString() }
      await store.write([{ kind: 'enquiry', id: enquiry.id, value: enquiry }])
      return json({ id: enquiry.id }, 201)
    }

    if (method === 'PATCH' && path.startsWith('/api/staff/owner/orders/')) {
      const id = path.slice('/api/staff/owner/orders/'.length)
      if (!orderId.test(id)) return problem('Order not found.', 404)
      const key = { kind: 'order', id }
      const current = await store.get<Order>(key)
      if (!current) return problem('Order not found.', 404)
      const order = current.value
      if (data.action === 'cancel-feast') {
        const outcome = await releaseFeast(store, order, current.revision, actor, clock())
        return json(outcome.value, outcome.status)
      }
      if (order.cancelledAt) return problem('This order was cancelled.', 409)
      let updated: Order
      let action: string
      if (data.action === 'confirm-upi') {
        if (order.payment === 'UPI confirmed') return json(order)
        if (order.payment !== 'Awaiting UPI') return problem('This order has no outstanding UPI payment.', 409)
        if (order.feast && order.feast.fulfilAt <= clock()) return problem('The festive fulfilment slot has passed. Cancel the unpaid booking and contact the customer.', 409)
        if (order.deliveryFeePending) return problem('Set the delivery fee before confirming payment.', 409)
        if (data.amount !== order.total) return problem('Confirm the exact amount received before releasing this order.', 400)
        updated = { ...order, payment: 'UPI confirmed' }
        action = 'order:upi-confirmed'
      } else if (data.action === 'delivery-fee') {
        if (order.payment !== 'Awaiting UPI' || !order.deliveryFeePending) {
          return problem('This order does not need a delivery quote.', 409)
        }
        if (typeof data.fee !== 'number' || !Number.isSafeInteger(data.fee) || data.fee < 0 || data.fee > 10000000) {
          return problem('Enter a delivery fee from ₹0 to ₹1,00,000.', 400)
        }
        updated = { ...order, total: order.total + data.fee, deliveryFeePending: false,
          delivery: { zoneId: 'restaurant-quote', name: 'Restaurant-arranged', fee: data.fee } }
        action = 'order:delivery-fee-saved'
      } else if (data.action === 'porter-link') {
        if (order.payment !== 'UPI confirmed' || order.fulfilment !== 'Delivery') {
          return problem('Confirm UPI payment for this delivery order first.', 409)
        }
        const link = porterUrl(data.url)
        if (!link) return problem('Enter a valid HTTPS tracking link from Porter.', 400)
        if (link === order.porterTrackingUrl) return json(order)
        updated = { ...order, porterTrackingUrl: link }
        action = 'order:porter-link-saved'
      } else return problem('Unknown order action.', 400)
      const saved = await store.write([
        { ...key, value: updated, revision: current.revision }, audit(actor, action, id),
      ])
      return saved ? json(updated) : problem('The order changed. Refresh and try again.', 409)
    }

    if (method === 'PATCH' && path.startsWith('/api/staff/kitchen/orders/')) {
      const id = path.slice('/api/staff/kitchen/orders/'.length)
      if (!orderId.test(id)) return problem('Order not found.', 404)
      const key = { kind: 'order', id }
      const current = await store.get<Order>(key)
      if (!current) return problem('Order not found.', 404)
      if (current.value.cancelledAt) return problem('This order was cancelled.', 409)
      if (manualOrders && current.value.payment === 'Simulated') return problem('Sample orders are closed for the production kitchen.', 409)
      if (current.value.payment === 'Awaiting UPI') return problem('The restaurant must confirm UPI payment before preparation.', 409)
      const status = nextStatus(current.value.status)
      if (status === 'Completed' && current.value.payment === 'UPI confirmed' &&
        current.value.fulfilment === 'Delivery' && !current.value.porterTrackingUrl) {
        return problem('Add the Porter tracking link before marking this order dispatched.', 409)
      }
      if (!status || status !== data.status) return problem('The order has changed. Refresh the queue.', 409)
      const saved = await store.write([
        { ...key, value: { ...current.value, status }, revision: current.revision },
        audit(actor, 'order:' + status, id),
      ])
      return saved ? json({ id, status }) : problem('The order has changed. Refresh the queue.', 409)
    }

    if ((method === 'POST' && path === '/api/staff/owner/menu') ||
      (method === 'PATCH' && path.startsWith('/api/staff/owner/menu/'))) {
      const id = method === 'POST' ? data.id : path.slice('/api/staff/owner/menu/'.length)
      if (typeof id !== 'string') return problem('Invalid menu item reference.', 400)
      const saved = await saveMenuItem(store, actor, id, data, method === 'POST')
      return json(saved.value, saved.status)
    }
    return problem('Route not found.', 404)
  }
}

function newest<T extends { createdAt?: string }>(items: T[]): T[] {
  return items.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
}

function porterUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2048) return
  try {
    const url = new URL(value.trim())
    const domains = ['porter.in', 'theporter.in']
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !domains.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain))) return
    return url.href
  } catch {
    return
  }
}
