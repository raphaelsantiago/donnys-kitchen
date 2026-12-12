import type { Fulfilment } from './index.js'

export type FeastComponent = { name: string; quantity: string }
export type FeastPackage = {
  id: string
  campaignId: string
  version: number
  name: string
  description: string
  components: FeastComponent[]
  servings: number | null
  dietary: string
  allergens: string
  price: number | null
  taxClassification: string
  opensAt: string | null
  cutoffAt: string | null
  leadMinutes: number | null
  slotIds: string[]
  published: boolean
}
export type FulfilmentSlot = {
  id: string
  startsAt: string
  fulfilment: Fulfilment
  capacity: number
  reserved: number
  enabled: boolean
}
export type FeastOffer = { package: FeastPackage; slots: FulfilmentSlot[] }
export type FeastReservation = {
  packageId: string
  packageVersion: number
  slotId: string
  fulfilAt: string
  servings: number
  components: FeastComponent[]
  dietary: string
  allergens: string
  taxClassification: string
}

export const indiaTime = (iso: string) => new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
}).format(new Date(iso)) + ' IST'

export function fromIndiaTime(value: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return
  const time = Date.parse(value + ':00+05:30')
  if (!Number.isFinite(time)) return
  if (new Date(time + 19_800_000).toISOString().slice(0, 16) !== value) return
  return new Date(time).toISOString()
}

export function bookingWindow(item: FeastPackage, slot: FulfilmentSlot, now: string): boolean {
  return !!(item.opensAt && item.cutoffAt && item.leadMinutes !== null &&
    item.opensAt <= now && now < item.cutoffAt && slot.enabled &&
    Date.parse(now) < Date.parse(slot.startsAt) &&
    Date.parse(now) + item.leadMinutes * 60_000 <= Date.parse(slot.startsAt))
}
