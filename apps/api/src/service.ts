import { randomUUID } from 'node:crypto'
import { menu, nextStatus, priceOrder } from '@donnys/domain'
import type { Enquiry, Order } from '@donnys/domain'

export function publicApi(method: string, path: string) {
  if (method === 'GET' && path === '/api/health') return Response.json({ status: 'ok' })
  if (method === 'GET' && path === '/api/menu') return Response.json(menu.filter(item => item.available))
  return Response.json({ error: 'Route not found.' }, { status: 404 })
}

export function createDemoApi() {
  const catalogue = menu.map(item => ({ ...item }))
  const orders = new Map<string, Order>()
  const enquiries: Enquiry[] = []
  const requests = new Map<string, { fingerprint: string; order: Order }>()

  for (const [index, id] of ['roast', 'corporate', 'biryani'].entries()) {
    const priced = priceOrder(catalogue, { [id]: index + 2 })
    const order: Order = {
      ...priced, id: 'DK-104' + (2 - index), fulfilment: index === 2 ? 'Pickup' : 'Delivery',
      payment: 'Simulated', status: (['Confirmed', 'Preparing', 'Ready'] as const)[index],
    }
    orders.set(order.id, order)
  }

  return async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname
    const { method } = request
    if (method === 'GET' && path === '/api/menu') return Response.json(catalogue.filter(item => item.available))
    if (method === 'GET' && path === '/api/demo') {
      return Response.json({ catalogue, orders: [...orders.values()].reverse(), enquiries })
    }
    if (!['POST', 'PATCH'].includes(method)) return publicApi(method, path)
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return Response.json({ error: 'Use application/json for demo changes.' }, { status: 415 })
    }

    try {
      const body: unknown = await request.json()
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Send a JSON object.')
      const data = body as Record<string, unknown>

      if (method === 'POST' && path === '/api/demo/orders') {
        const { cart, fulfilment } = data
        if (!cart || typeof cart !== 'object' || Array.isArray(cart)) throw new Error('Invalid bag.')
        if (fulfilment !== 'Pickup' && fulfilment !== 'Delivery') throw new Error('Choose a fulfilment method.')
        const key = request.headers.get('Idempotency-Key')
        if (!key || key.length > 100) throw new Error('Missing or invalid request key.')
        const fingerprint = JSON.stringify([fulfilment, Object.entries(cart).sort(([a], [b]) => a.localeCompare(b))])
        const previous = requests.get(key)
        if (previous) {
          if (previous.fingerprint !== fingerprint) {
            return Response.json({ error: 'This request key was already used.' }, { status: 409 })
          }
          return Response.json(previous.order)
        }
        const order: Order = {
          ...priceOrder(catalogue, cart as Record<string, number>),
          fulfilment, id: 'DK-' + randomUUID(), status: 'Confirmed', payment: 'Simulated',
        }
        orders.set(order.id, order)
        requests.set(key, { fingerprint, order })
        return Response.json(order, { status: 201 })
      }

      if (method === 'POST' && path === '/api/demo/enquiries') {
        const { kind, occasion, guests, date } = data
        if (kind !== 'Catering' && kind !== 'Corporate') throw new Error('Choose an enquiry type.')
        if (typeof occasion !== 'string' || !occasion.trim() || occasion.length > 100) throw new Error('Enter an occasion (up to 100 characters).')
        if (typeof guests !== 'number' || !Number.isInteger(guests) || guests < 1 || guests > 10000) throw new Error('Enter a guest count between 1 and 10,000.')
        if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Choose an event date.')
        const parsedDate = new Date(date)
        if (Number.isNaN(parsedDate.valueOf()) || parsedDate.toISOString().slice(0, 10) !== date) throw new Error('Choose a valid event date.')
        const enquiry: Enquiry = { id: randomUUID(), kind, occasion: occasion.trim(), guests, date }
        enquiries.unshift(enquiry)
        return Response.json(enquiry, { status: 201 })
      }

      if (method === 'PATCH' && path.startsWith('/api/demo/orders/')) {
        const order = orders.get(path.slice('/api/demo/orders/'.length))
        if (!order) return Response.json({ error: 'Order not found.' }, { status: 404 })
        const status = nextStatus(order.status)
        if (!status || status !== data.status) {
          return Response.json({ error: 'The order has changed. Refresh the queue.' }, { status: 409 })
        }
        const updated = { ...order, status }
        orders.set(order.id, updated)
        return Response.json(updated)
      }

      if (method === 'PATCH' && path.startsWith('/api/demo/menu/')) {
        const item = catalogue.find(entry => entry.id === path.slice('/api/demo/menu/'.length))
        if (!item) return Response.json({ error: 'Menu item not found.' }, { status: 404 })
        const { available, price } = data
        if (typeof available !== 'boolean' || typeof price !== 'number' || !Number.isSafeInteger(price) || price < 1 || price > 10000000) {
          throw new Error('Set availability and a price from ₹0.01 to ₹1,00,000.')
        }
        Object.assign(item, { available, price })
        return Response.json(item)
      }
      return publicApi(method, path)
    } catch (error) {
      return Response.json({ error: error instanceof SyntaxError ? 'Invalid JSON.' : (error as Error).message }, { status: 400 })
    }
  }
}
