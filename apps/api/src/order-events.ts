type Attribute = { S?: string; M?: Record<string, Attribute> }
type StreamRecord = {
  eventName: string
  dynamodb?: { OldImage?: Record<string, Attribute>; NewImage?: Record<string, Attribute> }
}
type MetricName = 'OrdersAwaitingUPI' | 'PaymentsConfirmed' | 'PorterLinksAttached' | 'OrdersFulfilled'

export function eventMetrics(record: StreamRecord): MetricName[] {
  const next = record.dynamodb?.NewImage?.value?.M
  const previous = record.dynamodb?.OldImage?.value?.M
  if (record.dynamodb?.NewImage?.kind?.S !== 'order' || !next || next.payment?.S === 'Simulated') return []
  if (record.eventName === 'INSERT' && next.payment?.S === 'Awaiting UPI') return ['OrdersAwaitingUPI']
  if (record.eventName !== 'MODIFY') return []
  const metrics: MetricName[] = []
  if (previous?.payment?.S === 'Awaiting UPI' && next.payment?.S === 'UPI confirmed') metrics.push('PaymentsConfirmed')
  if (!previous?.porterTrackingUrl?.S && next.porterTrackingUrl?.S) metrics.push('PorterLinksAttached')
  if (previous?.status?.S !== 'Completed' && next.status?.S === 'Completed') metrics.push('OrdersFulfilled')
  return metrics
}

export async function orderEvents(event: { Records: StreamRecord[] }) {
  const totals = new Map<MetricName, number>()
  for (const record of event.Records) {
    for (const metric of eventMetrics(record)) totals.set(metric, (totals.get(metric) ?? 0) + 1)
  }
  if (!totals.size) return
  console.log(JSON.stringify({
    _aws: {
      Timestamp: Date.now(),
      CloudWatchMetrics: [{
        Namespace: 'DonnysKitchen/Orders',
        Dimensions: [['Environment']],
        Metrics: [...totals.keys()].map(Name => ({ Name, Unit: 'Count' })),
      }],
    },
    Environment: 'Production',
    ...Object.fromEntries(totals),
  }))
}
