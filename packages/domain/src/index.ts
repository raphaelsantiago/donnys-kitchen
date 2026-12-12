import type { FeastReservation } from './festive.js'

export const categories = ['Vegetarian', 'Non-veg', 'Party', 'Festive', 'Corporate'] as const
export type Category = typeof categories[number]
export type MenuItem = {
  id: string
  name: string
  category: Category
  price: number
  portion: string
  description: string
  image: string
  photoVersion?: string
  available: boolean
}

export const menu: readonly MenuItem[] = [
  { id: 'biryani', name: 'Signature chicken biryani', category: 'Non-veg', price: 28000, portion: 'Serves 1–2', description: 'Fragrant basmati rice, aromatic spices and tender chicken.', image: '1563379091339-03b21ab4a4f8', available: true },
  { id: 'paneer', name: 'Paneer butter masala', category: 'Vegetarian', price: 24000, portion: 'Serves 1–2', description: 'Soft paneer in a rich tomato and butter gravy.', image: '1631452180519-c014fe946bc7', available: true },
  { id: 'tikka', name: 'Tandoori chicken tikka', category: 'Non-veg', price: 32000, portion: '6 pieces', description: 'Marinated chicken, roasted until smoky and tender.', image: '1599487488170-d11ec9c172f0', available: true },
  { id: 'party', name: 'Vegetarian party platter', category: 'Party', price: 125000, portion: 'Serves 5–6', description: 'Vegetarian starters for gatherings.', image: '1547592180-85f173990554', available: true },
  { id: 'roast', name: 'Christmas roast chicken', category: 'Festive', price: 145000, portion: 'Serves 4–5', description: 'A festive roast with seasonal accompaniments.', image: '1532550907401-a500c9a57435', available: true },
  { id: 'corporate', name: 'Corporate meal box', category: 'Corporate', price: 18000, portion: '1 meal', description: 'A balanced lunch box for teams and office gatherings.', image: '1546069901-ba9599a7e63c', available: true },
]

export const statuses = ['Confirmed', 'Preparing', 'Ready', 'Completed'] as const
export type Status = typeof statuses[number]
export type Fulfilment = 'Pickup' | 'Delivery'
export type Line = { itemId: string; name: string; quantity: number; unitPrice: number }
export type Order = {
  id: string
  lines: Line[]
  total: number
  fulfilment: Fulfilment
  delivery?: { zoneId: string; name: string; fee: number }
  status: Status
  payment: 'Simulated' | 'Awaiting UPI' | 'UPI confirmed'
  feast?: FeastReservation
  cancelledAt?: string
  porterTrackingUrl?: string
  deliveryFeePending?: boolean
  createdAt?: string
}
export type KitchenOrder = Pick<Order, 'id' | 'fulfilment' | 'status' | 'feast'> & { lines: Pick<Line, 'itemId' | 'name' | 'quantity'>[] }
export type Enquiry = { id: string; kind: 'Catering' | 'Corporate'; occasion: string; guests: number; date: string; createdAt?: string }
export const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100)
export const nextStatus = (status: Status): Status | undefined => statuses[statuses.indexOf(status) + 1]

export function priceOrder(items: readonly MenuItem[], cart: Record<string, number>) {
  const entries = Object.entries(cart)
  if (!entries.length) throw new Error('Add at least one item.')
  const lines = entries.map(([id, quantity]) => {
    const item = items.find(candidate => candidate.id === id)
    if (!item?.available) throw new Error('An item in your bag is unavailable.')
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      throw new Error('Choose between 1 and 99 of each item.')
    }
    return { itemId: id, name: item.name, quantity, unitPrice: item.price }
  })
  return { lines, total: lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0) }
}
