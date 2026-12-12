import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApplication } from './application.js'
import type { RecordKey, Store, Write } from './store.js'

function memoryStore(): Store {
  const records = new Map<string, { value: unknown; revision: number }>()
  const key = ({ kind, id }: RecordKey) => kind + ':' + id
  return {
    async get<T>(entry: RecordKey) {
      return records.get(key(entry)) as { value: T; revision: number } | undefined
    },
    async list<T>(kind: string) {
      return [...records].filter(([id]) => id.startsWith(kind + ':')).map(([, entry]) => entry.value as T)
    },
    async write(entries: Write[]) {
      if (entries.some(entry => records.get(key(entry))?.revision !== entry.revision)) return false
      for (const entry of entries.filter(entry => !entry.checkOnly)) records.set(key(entry), { value: entry.value, revision: (entry.revision ?? 0) + 1 })
      return true
    },
  }
}

function request(path: string, method = 'GET', body?: unknown) {
  return new Request('https://donnyskitchen.test/api' + path, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'test-checkout-000000001' },
  })
}

const admin = { token_use: 'access', sub: 'admin-user', 'cognito:groups': '[admin]' }
const chef = { token_use: 'access', sub: 'chef-user', 'cognito:groups': ['chef'] }

test('public/customer, admin and chef permissions are enforced for reads and writes', async () => {
  const api = createApplication(memoryStore())
  assert.equal((await api(request('/menu'))).status, 200)
  for (const view of ['owner', 'kitchen']) {
    assert.equal((await api(request('/staff/' + view))).status, 401)
    assert.equal((await api(request('/staff/' + view), admin)).status, 200)
  }
  assert.equal((await api(request('/staff/kitchen'), chef)).status, 200)
  assert.equal((await api(request('/staff/owner'), chef)).status, 403)
  const update = () => request('/staff/owner/menu/biryani', 'PATCH', { available: true, price: 30000 })
  assert.equal((await api(update(), chef)).status, 403)
  assert.equal((await api(update(), { ...admin, token_use: 'id' })).status, 403)
  assert.equal((await api(update(), admin)).status, 200)
})

test('checkout persists server prices and shares status without exposing owner data to chefs', async () => {
  const store = memoryStore()
  const api = createApplication(store)
  const checkout = () => request('/orders', 'POST', { cart: { biryani: 2 }, fulfilment: 'Pickup', total: 5 })
  const [first, retry] = await Promise.all([api(checkout()), api(checkout())])
  assert.deepEqual([first.status, retry.status].sort(), [200, 201])
  const order = await first.json()
  assert.equal(order.total, 56000)
  assert.equal((await retry.json()).id, order.id)
  const advance = () => request('/staff/kitchen/orders/' + order.id, 'PATCH', { status: 'Preparing' })
  assert.equal((await api(advance())).status, 401)
  assert.equal((await api(advance(), chef)).status, 200)
  assert.equal((await api(advance(), admin)).status, 409)
  assert.equal((await (await api(request('/orders/' + order.id))).json()).status, 'Preparing')
  const queue = await (await api(request('/staff/kitchen'), chef)).json()
  assert.equal(queue.orders[0].total, undefined)
  assert.equal(queue.orders[0].lines[0].unitPrice, undefined)
  assert.equal((await store.list('audit')).length, 1)
  assert.equal((await api(request('/orders'))).status, 404)
})

test('delivery pricing, scheduled campaigns, quotes and refunds enforce business rules', async () => {
  const api = createApplication(memoryStore())
  const change = (kind: string, id: string, data: object) =>
    api(request('/staff/owner/commerce/' + kind + '/' + id, 'PATCH', data), admin)
  const cart = { cart: { paneer: 1 }, fulfilment: 'Delivery', zoneId: 'central' }
  assert.equal((await api(request('/orders', 'POST', cart))).status, 400)
  assert.equal((await change('zone', 'central', { name: 'Central', fee: 6000, enabled: true })).status, 200)
  const order = await (await api(request('/orders', 'POST', cart))).json()
  assert.equal(order.total, 30000)
  assert.equal(order.delivery.fee, 6000)
  assert.equal((await change('campaign', 'today', {
    title: 'Festive collection', startsAt: '2000-01-01T00:00:00+05:30', endsAt: '2099-01-01T00:00:00+05:30', enabled: true,
  })).status, 200)
  assert.equal((await (await api(request('/options'))).json()).campaign.id, 'today')
  const enquiry = await (await api(request('/enquiries', 'POST', {
    kind: 'Catering', occasion: 'Sample reception', guests: 50, date: '2027-02-02',
  }))).json()
  const quote = { description: 'Dinner for 50', total: 500000, depositDue: 50000, status: 'Draft', demoDepositReceived: false }
  assert.equal((await change('quote', enquiry.id, quote)).status, 200)
  assert.equal((await api(request('/quotes/' + enquiry.id))).status, 404)
  assert.equal((await change('quote', enquiry.id, { ...quote, status: 'Issued' })).status, 200)
  assert.equal((await api(request('/quotes/' + enquiry.id, 'POST', {}))).status, 200)
  assert.equal((await change('quote', enquiry.id, { ...quote, status: 'Accepted', total: 600000 })).status, 409)
  assert.equal((await change('quote', enquiry.id, { ...quote, status: 'Accepted', demoDepositReceived: true })).status, 200)
  assert.equal((await change('reconciliation', order.id, { state: 'Sample refund recorded', note: 'Sample' })).status, 409)
  assert.equal((await change('reconciliation', order.id, { state: 'Refund requested', note: 'Sample' })).status, 200)
  assert.equal((await change('reconciliation', order.id, { state: 'Sample refund recorded', note: 'Sample' })).status, 200)
})

test('manual UPI blocks kitchen work until Admin confirms exact payment and publishes an HTTPS Porter link', async () => {
  const api = createApplication(memoryStore(), { manualOrders: true })
  const orderInput = { cart: { paneer: 1 }, fulfilment: 'Delivery', zoneId: 'central', expectedTotal: 30000 }
  assert.equal((await api(request('/orders', 'POST', orderInput))).status, 503)
  const options = () => api(request('/options'))
  assert.equal((await (await options()).json()).orderingMode, 'closed')
  assert.equal((await api(request('/staff/owner/commerce/restaurant/contact', 'PATCH', {
    whatsapp: '+919999999999', phone: '+918888888888', contactName: 'Example', acceptOrders: true,
  }), chef)).status, 403)
  assert.equal((await api(request('/staff/owner/commerce/restaurant/contact', 'PATCH', {
    whatsapp: '+919999999999', phone: '+918888888888', contactName: 'Example', acceptOrders: true,
  }), admin)).status, 200)
  assert.equal((await (await options()).json()).orderingMode, 'manual')
  await api(request('/staff/owner/commerce/zone/central', 'PATCH', { name: 'Central', fee: 6000, enabled: true }), admin)
  assert.equal((await api(request('/orders', 'POST', { ...orderInput, expectedTotal: 1 }))).status, 409)
  const response = await api(request('/orders', 'POST', orderInput))
  assert.equal(response.status, 201)
  const order = await response.json()
  assert.equal(order.payment, 'Awaiting UPI')
  const queue = async () => (await (await api(request('/staff/kitchen'), chef)).json()).orders
  assert.equal((await queue()).length, 0)
  const owner = (body: object, actor: typeof admin | typeof chef = admin) =>
    api(request('/staff/owner/orders/' + order.id, 'PATCH', body), actor)
  const advance = (status: string) =>
    api(request('/staff/kitchen/orders/' + order.id, 'PATCH', { status }), chef)
  assert.equal((await advance('Preparing')).status, 409)
  assert.equal((await owner({ action: 'confirm-upi', amount: 30000 }, chef)).status, 403)
  assert.equal((await owner({ action: 'confirm-upi', amount: 24000 })).status, 400)
  assert.equal((await owner({ action: 'porter-link', url: 'https://porter.in/track/demo' })).status, 409)
  assert.equal((await owner({ action: 'confirm-upi', amount: 30000 })).status, 200)
  assert.equal((await (await api(request('/orders', 'POST', orderInput))).json()).payment, 'UPI confirmed')
  assert.equal((await queue()).length, 1)
  assert.equal((await advance('Preparing')).status, 200)
  assert.equal((await advance('Ready')).status, 200)
  assert.equal((await advance('Completed')).status, 409)
  for (const url of ['http://porter.in/track', 'https://porter.in.example.org/track', 'https://porter.in@elsewhere.com/track']) {
    assert.equal((await owner({ action: 'porter-link', url })).status, 400)
  }
  const link = 'https://porter.in/track/demo'
  assert.equal((await owner({ action: 'porter-link', url: link })).status, 200)
  assert.equal((await advance('Completed')).status, 200)
  assert.equal((await (await api(request('/orders/' + order.id))).json()).porterTrackingUrl, link)
})


test('restaurant-arranged delivery keeps UPI pending until staff quote the delivery fee', async () => {
  const api = createApplication(memoryStore(), { manualOrders: true })
  await api(request('/staff/owner/commerce/restaurant/contact', 'PATCH', {
    whatsapp: '+919999999999', phone: '+918888888888', alternatePhone: '+917777777777',
    alternateWhatsApp: true, acceptOrders: true,
  }), admin)
  const result = await api(request('/orders', 'POST', { cart: { paneer: 1 }, fulfilment: 'Delivery', expectedTotal: 24000 }))
  assert.equal(result.status, 201)
  const order = await result.json()
  assert.equal(order.deliveryFeePending, true)
  const update = (body: object) => api(request('/staff/owner/orders/' + order.id, 'PATCH', body), admin)
  assert.equal((await update({ action: 'confirm-upi', amount: 24000 })).status, 409)
  const priced = await (await update({ action: 'delivery-fee', fee: 5000 })).json()
  assert.equal(priced.total, 29000)
  assert.equal((await update({ action: 'delivery-fee', fee: 100 })).status, 409)
  assert.equal((await update({ action: 'confirm-upi', amount: 29000 })).status, 200)
})

test('admins can add and rename dishes with a photo while order lines retain the original name', async () => {
  const api = createApplication(memoryStore())
  const id = crypto.randomUUID()
  const photo = Buffer.from('524946460c000000574542505650382000000000', 'hex').toString('base64')
  const item = { id, name: 'Coconut rice', category: 'Vegetarian', price: 16000, available: true, photo }
  assert.equal((await api(request('/staff/owner/menu', 'POST', item), chef)).status, 403)
  assert.equal((await api(request('/staff/owner/menu', 'POST', { ...item, photo: 'SGVsbG8=' }), admin)).status, 400)
  const created = await api(request('/staff/owner/menu', 'POST', item), admin)
  assert.equal(created.status, 201)
  const saved = await created.json()
  const image = await api(request('/menu-images/' + id + '/' + saved.photoVersion))
  assert.equal(image.headers.get('content-type'), 'image/webp')
  assert.equal(Buffer.from(await image.arrayBuffer()).toString('base64'), photo)
  const order = await (await api(request('/orders', 'POST', { cart: { [id]: 1 }, fulfilment: 'Pickup' }))).json()
  assert.equal(order.total, 16000)
  const updated = await api(request('/staff/owner/menu/' + id, 'PATCH', {
    name: 'Coconut rice bowl', price: 16500, available: true,
  }), admin)
  assert.equal(updated.status, 200)
  assert.equal((await updated.json()).photoVersion, saved.photoVersion)
  const menu = await (await api(request('/menu'))).json()
  assert.equal(menu.find((entry: { id: string }) => entry.id === id).name, 'Coconut rice bowl')
  const receipt = await (await api(request('/orders/' + order.id))).json()
  assert.equal(receipt.lines[0].name, 'Coconut rice')
  assert.equal(receipt.total, 16000)
})

test('festive reservations respect IST cutoff, shared capacity, version snapshots and Wine exclusion', async () => {
  const store = memoryStore()
  let now = '2027-12-24T18:29:00.000Z'
  const api = createApplication(store, { manualOrders: true, festivePreorders: true, clock: () => now })
  const slotId = crypto.randomUUID()
  const packageId = crypto.randomUUID()
  const secondId = crypto.randomUUID()
  const campaignId = crypto.randomUUID()
  const save = (path: string, data: object) => api(request(path, 'PATCH', data), admin)
  await save('/staff/owner/commerce/restaurant/contact', { whatsapp: '+919999999999', phone: '+918888888888', acceptOrders: true })
  await save('/staff/owner/commerce/campaign/' + campaignId, {
    title: 'Fixture campaign', startsAt: '2027-12-23T00:00:00+05:30', endsAt: '2027-12-27T00:00:00+05:30', enabled: true,
  })
  assert.equal((await save('/staff/owner/festive/slots/' + slotId, {
    startsAt: '2027-12-26T12:30', fulfilment: 'Pickup', capacity: 1, enabled: true,
  })).status, 200)
  const data = {
    name: 'Fixture Feast', description: 'Fixture only', components: [{ name: 'Rice', quantity: '500 g' }],
    campaignId, price: 150000, servings: 4, dietary: 'Vegetarian', allergens: 'Contains dairy',
    taxClassification: 'Test classification', opensAt: '2027-12-24T00:00', cutoffAt: '2027-12-25T00:00',
    leadMinutes: 60, slotIds: [slotId], verified: true, published: true,
  }
  const path = '/staff/owner/festive/packages/'
  assert.equal((await save(path + packageId, { ...data, verified: false })).status, 400)
  assert.equal((await save(path + packageId, { ...data, components: [{ name: 'Red wine', quantity: '1 bottle' }] })).status, 400)
  assert.equal((await save(path + packageId, { ...data, price: null })).status, 400)
  assert.equal((await save(path + packageId, data)).status, 200)
  assert.equal((await save(path + secondId, { ...data, name: 'Another fixture' })).status, 200)
  const bookings = (id: string, key: string, version = 1, expectedTotal = 150000) =>
    api(new Request('https://example.test/api/festive/preorders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify({ packageId: id, slotId, version, expectedTotal, quantity: 1 }),
    }))
  const firstKey = crypto.randomUUID()
  const secondKey = crypto.randomUUID()
  const [left, right] = await Promise.all([bookings(packageId, firstKey), bookings(secondId, secondKey)])
  assert.deepEqual([left.status, right.status].sort(), [201, 409])
  const wonLeft = left.status === 201
  const order = await (wonLeft ? left : right).json()
  const bookedId = wonLeft ? packageId : secondId
  const bookedKey = wonLeft ? firstKey : secondKey
  assert.equal((await (await bookings(bookedId, bookedKey)).json()).id, order.id)
  assert.equal((await save(path + bookedId, { ...data, price: 170000, taxClassification: 'Updated fixture' })).status, 200)
  const original = await (await api(request('/orders/' + order.id))).json()
  assert.equal(original.lines[0].unitPrice, 150000)
  assert.equal(original.feast.taxClassification, 'Test classification')
  assert.equal(original.feast.fulfilAt, '2027-12-26T07:00:00.000Z')
  assert.equal((await save('/staff/owner/orders/' + order.id, { action: 'cancel-feast' })).status, 200)
  assert.equal((await bookings(bookedId, crypto.randomUUID())).status, 409)
  assert.equal((await bookings(bookedId, crypto.randomUUID(), 2, 170000)).status, 201)
  const next = await (await api(request('/staff/owner', 'GET'), admin)).json()
  const pending = next.orders.find((item: { cancelledAt?: string }) => !item.cancelledAt)
  assert.equal((await save('/staff/owner/orders/' + pending.id, { action: 'cancel-feast' })).status, 200)
  now = '2027-12-24T18:30:00.000Z'
  assert.equal((await bookings(bookedId, crypto.randomUUID(), 2, 170000)).status, 409)
})

test('preview cannot reserve festive capacity before the manual integration is enabled', async () => {
  const api = createApplication(memoryStore(), { manualOrders: true })
  const result = await api(request('/festive/preorders', 'POST', {
    packageId: crypto.randomUUID(), slotId: crypto.randomUUID(), version: 1, quantity: 1, expectedTotal: 1,
  }))
  assert.equal(result.status, 503)
})
