import { menu, nextStatus, priceOrder } from '@donnys/domain'
import type { Enquiry, MenuItem, Order } from '@donnys/domain'
import { canUseStaffView, staffRole } from '@donnys/domain/access'
import { acceptQuote, audit, changeCommerce, getQuote, ownerCommerce, publicOptions } from './commerce.js'
import type { DeliveryZone } from '@donnys/domain/commerce'
import type { Store } from './store.js'

type Claims = Record<string, unknown>
const orderId = /^DK-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const json = (value: unknown, status = 200) => Response.json(value, {
  status, headers: { 'cache-control': 'no-store' },
})
const problem = (message: string, status: number) => json({ error: message }, status)

export function createApplication(store: Store) {
  async function catalogue() {
    const overrides = new Map((await store.list<MenuItem>('menu')).map(item => [item.id, item]))
    return menu.map(item => overrides.get(item.id) ?? item)
  }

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
      if (path === '/api/health') return json({ status: 'ok' })
      if (path === '/api/options') return json(await publicOptions(store))
      if (path.startsWith('/api/quotes/')) {
        const quote = await getQuote(store, path.slice('/api/quotes/'.length))
        return quote ? json(quote.value) : problem('Quote not found.', 404)
      }
      if (path === '/api/menu') return json((await catalogue()).filter(item => item.available))
      if (path === '/api/staff/session') {
        return role ? json({ role }) : problem('A staff account is required.', claims ? 403 : 401)
      }
      if (path === '/api/staff/owner') {
        const [items, orders, enquiries, commerce] = await Promise.all([
          catalogue(), store.list<Order>('order'), store.list<Enquiry>('enquiry'), ownerCommerce(store),
        ])
        return json({ catalogue: items, orders: newest(orders), enquiries: newest(enquiries), commerce })
      }
      if (path === '/api/staff/kitchen') {
        const orders = await store.list<Order>('order')
        return json({ orders: newest(orders).map(({ id, fulfilment, status, lines }) => ({
          id, fulfilment, status, lines: lines.map(({ itemId, name, quantity }) => ({ itemId, name, quantity })),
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
      if (entries.length > menu.length) return problem('Invalid bag.', 400)
      const fingerprint = JSON.stringify([fulfilment, fulfilment === 'Delivery' ? zoneId : null, entries])
      const lookup = { kind: 'checkout', id: key }
      const replay = async () => {
        const saved = await store.get<{ fingerprint: string; order: Order }>(lookup)
        if (!saved) return undefined
        return saved.value.fingerprint === fingerprint ? json(saved.value.order) : problem('This request key was already used.', 409)
      }
      const existing = await replay()
      if (existing) return existing
      const items = await catalogue()
      let priced
      try {
        priced = priceOrder(items, cart as Record<string, number>)
      } catch (error) {
        return problem((error as Error).message, 400)
      }
      let delivery: Order['delivery']
      if (fulfilment === 'Delivery') {
        if (typeof zoneId !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(zoneId)) return problem('Choose an available delivery zone.', 400)
        const zone = await store.get<DeliveryZone>({ kind: 'zone', id: zoneId })
        if (!zone?.value.enabled) return problem('This delivery zone is unavailable.', 400)
        delivery = { zoneId, name: zone.value.name, fee: zone.value.fee }
      }
      const order: Order = {
        ...priced, total: priced.total + (delivery?.fee ?? 0), delivery, id: 'DK-' + crypto.randomUUID(), fulfilment, status: 'Confirmed',
        payment: 'Simulated', createdAt: new Date().toISOString(),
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

    if (method === 'PATCH' && path.startsWith('/api/staff/kitchen/orders/')) {
      const id = path.slice('/api/staff/kitchen/orders/'.length)
      if (!orderId.test(id)) return problem('Order not found.', 404)
      const key = { kind: 'order', id }
      const current = await store.get<Order>(key)
      if (!current) return problem('Order not found.', 404)
      const status = nextStatus(current.value.status)
      if (!status || status !== data.status) return problem('The order has changed. Refresh the queue.', 409)
      const saved = await store.write([
        { ...key, value: { ...current.value, status }, revision: current.revision },
        audit(actor, 'order:' + status, id),
      ])
      return saved ? json({ id, status }) : problem('The order has changed. Refresh the queue.', 409)
    }

    if (method === 'PATCH' && path.startsWith('/api/staff/owner/menu/')) {
      const id = path.slice('/api/staff/owner/menu/'.length)
      const base = menu.find(item => item.id === id)
      if (!base) return problem('Menu item not found.', 404)
      const { available, price } = data
      if (typeof available !== 'boolean' || typeof price !== 'number' || !Number.isSafeInteger(price) || price < 1 || price > 10000000) {
        return problem('Set availability and a price from ₹0.01 to ₹1,00,000.', 400)
      }
      const key = { kind: 'menu', id }
      const current = await store.get<MenuItem>(key)
      const item = { ...base, ...current?.value, available, price }
      const saved = await store.write([{ ...key, value: item, revision: current?.revision }, audit(actor, 'menu:updated', id)])
      return saved ? json(item) : problem('The menu changed. Refresh and try again.', 409)
    }
    return problem('Route not found.', 404)
  }
}

function newest<T extends { createdAt?: string }>(items: T[]): T[] {
  return items.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
}
