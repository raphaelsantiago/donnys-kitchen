import assert from 'node:assert/strict'
import { test } from 'node:test'
import { menu, nextStatus, priceOrder } from './index.js'

test('prices in integer paise and snapshots line prices', () => {
  assert.equal(priceOrder(menu, { biryani: 2, paneer: 1 }).total, 80000)
  assert.equal(priceOrder(menu, { paneer: 1 }).lines[0].unitPrice, 24000)
})

test('rejects empty, unavailable and invalid carts', () => {
  assert.throws(() => priceOrder(menu, {}), /at least one/)
  assert.throws(() => priceOrder(menu, { missing: 1 }), /unavailable/)
  assert.throws(() => priceOrder(menu, { biryani: 1.5 }), /between/)
  assert.throws(() => priceOrder([{ ...menu[0], available: false }], { biryani: 1 }), /unavailable/)
})

test('order progression terminates', () => {
  assert.equal(nextStatus('Confirmed'), 'Preparing')
  assert.equal(nextStatus('Preparing'), 'Ready')
  assert.equal(nextStatus('Ready'), 'Completed')
  assert.equal(nextStatus('Completed'), undefined)
})
