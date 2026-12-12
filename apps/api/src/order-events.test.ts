import assert from 'node:assert/strict'
import { test } from 'node:test'
import { eventMetrics } from './order-events.js'

const image = (payment: string, status: string, link?: string) => ({
  kind: { S: 'order' }, value: { M: {
    payment: { S: payment }, status: { S: status }, porterTrackingUrl: link ? { S: link } : {},
  } },
})

test('stream metrics identify relevant transitions without including customer data', () => {
  const pending = image('Awaiting UPI', 'Confirmed')
  const confirmed = image('UPI confirmed', 'Confirmed')
  const dispatched = image('UPI confirmed', 'Completed', 'https://porter.in/track/sample')
  assert.deepEqual(eventMetrics({ eventName: 'INSERT', dynamodb: { NewImage: pending } }), ['OrdersAwaitingUPI'])
  assert.deepEqual(eventMetrics({ eventName: 'MODIFY', dynamodb: { OldImage: pending, NewImage: confirmed } }), ['PaymentsConfirmed'])
  assert.deepEqual(eventMetrics({ eventName: 'MODIFY', dynamodb: { OldImage: confirmed, NewImage: dispatched } }), ['PorterLinksAttached', 'OrdersFulfilled'])
  assert.deepEqual(eventMetrics({ eventName: 'MODIFY', dynamodb: { OldImage: dispatched, NewImage: dispatched } }), [])
  assert.deepEqual(eventMetrics({ eventName: 'INSERT', dynamodb: { NewImage: image('Simulated', 'Confirmed') } }), [])
})
