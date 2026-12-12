import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDemoApi } from './service.js'
import { handler } from './lambda.js'

const request = (path: string, method = 'GET', data?: unknown, key = 'checkout-1') =>
  new Request('http://localhost/api' + path, {
    method, headers: { 'Idempotency-Key': key, 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  })

test('checkout is server priced, idempotent, and progresses through the kitchen', async () => {
  const api = createDemoApi()
  const checkout = { cart: { biryani: 2 }, fulfilment: 'Pickup', total: 1 }
  const submitted = await api(request('/demo/orders', 'POST', checkout))
  assert.equal(submitted.status, 201)
  const order = await submitted.json()
  assert.equal(order.total, 56000)
  assert.equal(order.payment, 'Simulated')
  assert.equal((await (await api(request('/demo/orders', 'POST', checkout))).json()).id, order.id)
  assert.equal((await api(request('/demo/orders', 'POST', { ...checkout, fulfilment: 'Delivery' }))).status, 409)
  const path = '/demo/orders/' + order.id
  assert.equal((await api(request(path, 'PATCH', { status: 'Ready' }))).status, 409)
  assert.equal((await api(request(path, 'PATCH', { status: 'Preparing' }))).status, 200)
  assert.equal((await api(request(path, 'PATCH', { status: 'Preparing' }))).status, 409)
})

test('availability applies to both the public catalogue and checkout', async () => {
  const api = createDemoApi()
  assert.equal((await api(request('/demo/menu/biryani', 'PATCH', { available: false, price: 30000 }))).status, 200)
  const items = await (await api(request('/menu'))).json()
  assert.ok(!items.some((item: { id: string }) => item.id === 'biryani'))
  assert.equal((await api(request('/demo/orders', 'POST', { cart: { biryani: 1 }, fulfilment: 'Pickup' }))).status, 400)
})

test('local enquiry appears in the owner view', async () => {
  const api = createDemoApi()
  const enquiry = { kind: 'Corporate', guests: 45, date: '2027-01-22', occasion: 'Team lunch' }
  assert.equal((await api(request('/demo/enquiries', 'POST', { ...enquiry, date: '2027-02-30' }))).status, 400)
  assert.equal((await api(request('/demo/enquiries', 'POST', enquiry))).status, 201)
  assert.equal((await (await api(request('/demo'))).json()).enquiries[0].occasion, 'Team lunch')
})

test('cloud handler exposes catalogue and health only', async () => {
  for (const rawPath of ['/api/menu', '/api/health']) {
    assert.equal((await handler({ rawPath, requestContext: { http: { method: 'GET' } } })).statusCode, 200)
  }
  assert.equal((await handler({ rawPath: '/api/demo/orders', requestContext: { http: { method: 'POST' } } })).statusCode, 404)
})
