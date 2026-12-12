import type { Order } from '@donnys/domain'
import type { Campaign, DeliveryZone } from '@donnys/domain/commerce'
import { bookingWindow, fromIndiaTime } from '@donnys/domain/festive'
import type { FeastOffer, FeastPackage, FulfilmentSlot } from '@donnys/domain/festive'
import { audit, restaurantContact } from './commerce.js'
import type { RecordKey, Store, Write } from './store.js'

const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const reject = (error: string, status = 400) => ({ value: { error }, status })
const text = (value: unknown, max: number) => typeof value === 'string' && value.trim().length <= max ? value.trim() : undefined
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
const wine = /\b(?:wines?|wine[ -]based|merlot|chardonnay|cabernet|shiraz|prosecco|champagne|riesling|pinot|sauvignon|zinfandel|malbec|sangria|sherry|moscato)\b/i
const active = (campaign: Campaign, now: string) => campaign.enabled && campaign.startsAt <= now && now < campaign.endsAt

export async function festiveOffers(store: Store, now: string): Promise<FeastOffer[]> {
  const [packages, slots, campaigns] = await Promise.all([
    store.list<FeastPackage>('feast'), store.list<FulfilmentSlot>('feast-slot'), store.list<Campaign>('campaign'),
  ])
  const activeCampaignIds = new Set(campaigns.filter(campaign => active(campaign, now)).map(campaign => campaign.id))
  return packages.filter(item => item.published && activeCampaignIds.has(item.campaignId)).map(item => ({
    package: item,
    slots: slots.filter(slot => item.slotIds.includes(slot.id) && slot.enabled && slot.startsAt > now)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
  }))
}

export async function saveFestive(store: Store, actor: string, resource: string, id: string, data: Record<string, unknown>, now: string) {
  if (!idPattern.test(id)) return reject('Invalid festive record reference.')
  if (resource === 'slots') {
    const key = { kind: 'feast-slot', id }
    const previous = await store.get<FulfilmentSlot>(key)
    const startsAt = typeof data.startsAt === 'string' ? fromIndiaTime(data.startsAt) : undefined
    const { fulfilment, capacity, enabled } = data
    if (!startsAt || (fulfilment !== 'Pickup' && fulfilment !== 'Delivery') ||
      !integer(capacity, 1, 10000) || typeof enabled !== 'boolean') return reject('Enter a valid India date, fulfilment method and capacity.')
    const reserved = previous?.value.reserved ?? 0
    if (capacity < reserved || (reserved && (startsAt !== previous?.value.startsAt || fulfilment !== previous?.value.fulfilment))) {
      return reject('Keep the date, method and reserved capacity of existing pre-orders. Create a new slot for other dates.', 409)
    }
    const value: FulfilmentSlot = { id, startsAt, fulfilment, capacity, reserved, enabled }
    return await store.write([{ ...key, value, revision: previous?.revision }, audit(actor, 'festive:slot-saved', id)])
      ? { value, status: 200 } : reject('The slot changed. Refresh before saving.', 409)
  }
  if (resource !== 'packages') return reject('Festive record not found.', 404)
  const key = { kind: 'feast', id }
  const existing = await store.get<FeastPackage>(key)
  const name = text(data.name, 100)
  const description = text(data.description, 500)
  const dietary = text(data.dietary, 200)
  const allergens = text(data.allergens, 300)
  const taxClassification = text(data.taxClassification, 120)
  const campaignId = text(data.campaignId, 64)
  const { price, servings, leadMinutes, slotIds, published, verified } = data
  const opensAt = data.opensAt === null ? null : typeof data.opensAt === 'string' ? fromIndiaTime(data.opensAt) : undefined
  const cutoffAt = data.cutoffAt === null ? null : typeof data.cutoffAt === 'string' ? fromIndiaTime(data.cutoffAt) : undefined
  if (!name || description === undefined || dietary === undefined || allergens === undefined ||
    taxClassification === undefined || campaignId === undefined || typeof published !== 'boolean' ||
    (price !== null && !integer(price, 1, 10_000_000)) || (servings !== null && !integer(servings, 1, 1000)) ||
    (leadMinutes !== null && !integer(leadMinutes, 0, 525600)) || opensAt === undefined || cutoffAt === undefined ||
    (opensAt && cutoffAt && opensAt >= cutoffAt) || !Array.isArray(slotIds) || slotIds.length > 50 ||
    slotIds.some(value => typeof value !== 'string' || !idPattern.test(value)) ||
    !Array.isArray(data.components) || data.components.length > 30) return reject('Check the package details, dates and amounts.')
  const components = data.components.map(value => ({
    name: text(value?.name, 100), quantity: text(value?.quantity, 40),
  }))
  if (components.some(value => !value.name || !value.quantity)) return reject('Give every component a name and quantity.')
  if ([name, description, dietary, ...components.map(value => value.name!)].some(value => wine.test(value))) {
    return reject('Wine and wine add-ons cannot be included in festive packages.')
  }
  const uniqueSlots = [...new Set<string>(slotIds)]
  if (published) {
    if (verified !== true || !campaignId || !description || !dietary || !allergens || !taxClassification ||
      !components.length || !servings || !price || leadMinutes === null || !opensAt || !cutoffAt ||
      cutoffAt <= now || !uniqueSlots.length) return reject('Verify the written menu and complete the required package details before publishing.')
    const [campaign, slots] = await Promise.all([
      store.get<Campaign>({ kind: 'campaign', id: campaignId }),
      Promise.all(uniqueSlots.map(slotId => store.get<FulfilmentSlot>({ kind: 'feast-slot', id: slotId }))),
    ])
    const firstPossible = Math.max(Date.parse(opensAt), campaign ? Date.parse(campaign.value.startsAt) : Infinity, Date.parse(now))
    if (!campaign?.value.enabled || firstPossible >= Math.min(Date.parse(cutoffAt), Date.parse(campaign.value.endsAt)) ||
      slots.some(slot => !slot?.value.enabled || Date.parse(slot.value.startsAt) <= firstPossible ||
        Date.parse(slot.value.startsAt) - leadMinutes * 60000 < firstPossible)) {
      return reject('Choose an enabled campaign and fulfilment slots that can be booked within the order window and lead time.')
    }
  }
  const value: FeastPackage = {
    id, campaignId, version: (existing?.value.version ?? 0) + 1, name, description,
    components: components as FeastPackage['components'], servings, dietary, allergens, price, taxClassification,
    opensAt, cutoffAt, leadMinutes, slotIds: uniqueSlots, published,
  }
  return await store.write([
    { ...key, value, revision: existing?.revision },
    { kind: 'feast-version', id: id + ':' + value.version, value },
    audit(actor, published ? 'festive:package-published' : 'festive:package-draft', id),
  ]) ? { value, status: 200 } : reject('The package changed. Refresh before saving.', 409)
}

export async function reserveFeast(store: Store, key: string | null, data: Record<string, unknown>, now: string, enabled: boolean) {
  const { packageId, slotId, version, quantity, zoneId } = data
  if (!key || !/^[a-zA-Z0-9_-]{20,100}$/.test(key) || typeof packageId !== 'string' || !idPattern.test(packageId) ||
    typeof slotId !== 'string' || !idPattern.test(slotId) || !integer(quantity, 1, 99) || !integer(version, 1, 1_000_000)) {
    return reject('Choose a package, slot and quantity.')
  }
  const request = { kind: 'feast-request', id: key }
  const fingerprint = JSON.stringify([packageId, slotId, version, quantity, zoneId])
  const replay = async () => {
    const prior = await store.get<{ fingerprint: string; orderId: string }>(request)
    if (!prior) return undefined
    if (prior.value.fingerprint !== fingerprint) return reject('This booking reference was already used.', 409)
    const order = await store.get<Order>({ kind: 'order', id: prior.value.orderId })
    return order ? { value: order.value, status: 200 } : reject('Booking not found.', 404)
  }
  const prior = await replay()
  if (prior) return prior
  if (!enabled || !(await restaurantContact(store))?.acceptOrders) return reject('Festive pre-orders are currently closed.', 503)

  for (let attempt = 0; attempt < 3; attempt++) {
    const packageKey: RecordKey = { kind: 'feast', id: packageId }
    const slotKey: RecordKey = { kind: 'feast-slot', id: slotId }
    const [packageEntry, slotEntry] = await Promise.all([store.get<FeastPackage>(packageKey), store.get<FulfilmentSlot>(slotKey)])
    const item: FeastPackage | undefined = packageEntry?.value
    const slot = slotEntry?.value
    if (!packageEntry || !slotEntry || !item?.published || !slot || !item.slotIds.includes(slotId) ||
      item.price === null || item.servings === null) return reject('This package or slot is unavailable.', 404)
    if (item.version !== version) return reject('The package changed. Refresh before booking.', 409)
    const campaignKey = { kind: 'campaign', id: item.campaignId }
    const campaign = await store.get<Campaign>(campaignKey)
    if (!campaign || !active(campaign.value, now) || !bookingWindow(item, slot, now)) return reject('This booking window is closed.', 409)
    if (slot.reserved + quantity > slot.capacity) return reject('This slot has insufficient capacity.', 409)

    let delivery: Order['delivery']
    let deliveryFeePending = false
    if (slot.fulfilment === 'Delivery') {
      const zones = (await store.list<DeliveryZone>('zone')).filter(zone => zone.enabled)
      if (!zones.length && !zoneId) deliveryFeePending = true
      else {
        const zone = zones.find(item => item.id === zoneId)
        if (!zone) return reject('Choose an available delivery zone.')
        delivery = { zoneId: zone.id, name: zone.name, fee: zone.fee }
      }
    }
    const total = item.price * quantity + (delivery?.fee ?? 0)
    if (total !== data.expectedTotal) return reject('The total changed. Refresh before booking.', 409)
    const order: Order = {
      id: 'DK-' + crypto.randomUUID(), lines: [{ itemId: item.id, name: item.name, unitPrice: item.price, quantity }],
      total, fulfilment: slot.fulfilment, delivery, deliveryFeePending, status: 'Confirmed', payment: 'Awaiting UPI', createdAt: now,
      feast: { packageId, packageVersion: version, slotId, fulfilAt: slot.startsAt, servings: item.servings,
        components: item.components, dietary: item.dietary, allergens: item.allergens, taxClassification: item.taxClassification },
    }
    const written = await store.write([
      { ...packageKey, value: null, revision: packageEntry.revision, checkOnly: true },
      { ...campaignKey, value: null, revision: campaign.revision, checkOnly: true },
      { ...slotKey, value: { ...slot, reserved: slot.reserved + quantity }, revision: slotEntry.revision },
      { ...request, value: { fingerprint, orderId: order.id }, expiresAt: Math.floor(Date.parse(now) / 1000) + 86400 },
      { kind: 'order', id: order.id, value: order },
    ])
    if (written) return { value: order, status: 201 }
    const repeated = await replay()
    if (repeated) return repeated
  }
  return reject('The slot changed while booking. Please try again.', 409)
}

export async function releaseFeast(store: Store, order: Order, revision: number, actor: string, now: string) {
  if (order.cancelledAt) return { value: order, status: 200 }
  if (!order.feast || order.payment !== 'Awaiting UPI') return reject('Only unpaid festive pre-orders can be cancelled here.', 409)
  const key = { kind: 'feast-slot', id: order.feast.slotId }
  const slot = await store.get<FulfilmentSlot>(key)
  if (!slot || slot.value.reserved < order.lines[0].quantity) return reject('Slot tally needs review before cancellation.', 409)
  const updated = { ...order, cancelledAt: now }
  const writes: Write[] = [
    { ...key, value: { ...slot.value, reserved: slot.value.reserved - order.lines[0].quantity }, revision: slot.revision },
    { kind: 'order', id: order.id, value: updated, revision },
    audit(actor, 'festive:reservation-cancelled', order.id),
  ]
  return await store.write(writes) ? { value: updated, status: 200 } : reject('The order or slot changed. Refresh and retry.', 409)
}
