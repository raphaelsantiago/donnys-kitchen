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
      for (const entry of entries) records.set(key(entry), { value: entry.value, revision: (entry.revision ?? 0) + 1 })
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
