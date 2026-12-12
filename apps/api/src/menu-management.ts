import { categories, menu } from '@donnys/domain'
import type { Category, MenuItem } from '@donnys/domain'
import { audit } from './commerce.js'
import type { Store, Write } from './store.js'

export const maxMenuImageBytes = 200 * 1024
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const validItemId = (id: string) => uuid.test(id) || menu.some(item => item.id === id)
type Photo = { version: string; data: string }

export async function catalogue(store: Store): Promise<MenuItem[]> {
  const saved = new Map((await store.list<MenuItem>('menu')).map(item => [item.id, item]))
  return [
    ...menu.map(item => saved.get(item.id) ?? item),
    ...[...saved.values()].filter(item => !menu.some(seed => seed.id === item.id)),
  ]
}

export async function menuPhoto(store: Store, id: string, version: string) {
  if (!validItemId(id) || !uuid.test(version)) return undefined
  const photo = await store.get<Photo>({ kind: 'menu-photo', id })
  if (!photo || photo.value.version !== version) return undefined
  return new Response(Uint8Array.from(Buffer.from(photo.value.data, 'base64')), {
    headers: { 'content-type': 'image/webp', 'cache-control': 'public, max-age=86400, immutable', 'x-content-type-options': 'nosniff' },
  })
}

export async function saveMenuItem(store: Store, actor: string, id: string, data: Record<string, unknown>, create: boolean) {
  const error = (message: string, status = 400) => ({ value: { error: message }, status })
  if (create ? !uuid.test(id) : !validItemId(id)) return error('Menu item not found.', 404)
  const key = { kind: 'menu', id }
  const current = await store.get<MenuItem>(key)
  const previous = current?.value ?? menu.find(item => item.id === id)
  if (create && previous) return error('This menu item already exists. Refresh the menu.', 409)
  if (!create && !previous) return error('Menu item not found.', 404)
  const { available, price } = data
  const name = data.name === undefined ? previous?.name : data.name
  const category = data.category === undefined ? previous?.category : data.category
  const portion = data.portion === undefined ? previous?.portion ?? '' : data.portion
  const description = data.description === undefined ? previous?.description ?? '' : data.description
  if (typeof available !== 'boolean' || typeof price !== 'number' || !Number.isSafeInteger(price) || price < 1 || price > 10000000) {
    return error('Set availability and a price from ₹0.01 to ₹1,00,000.')
  }
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100 ||
      !categories.includes(category as Category) || typeof portion !== 'string' || portion.trim().length > 80 ||
      typeof description !== 'string' || description.trim().length > 500) {
    return error('Enter a dish name and category. Check the portion and description lengths.')
  }

  const item: MenuItem = {
    id, name: name.trim(), category: category as Category, price, available,
    portion: portion.trim(), description: description.trim(), image: previous?.image ?? '',
    photoVersion: previous?.photoVersion,
  }
  const writes: Write[] = []
  if (data.photo !== undefined) {
    if (typeof data.photo !== 'string' || data.photo.length > Math.ceil(maxMenuImageBytes / 3) * 4 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(data.photo) || data.photo.length % 4 !== 0) {
      return error('Upload a valid menu photo up to 200 KB after resizing.')
    }
    const bytes = Buffer.from(data.photo, 'base64')
    const type = bytes.toString('ascii', 12, 16)
    if (bytes.length < 20 || bytes.length > maxMenuImageBytes ||
        bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP' ||
        !['VP8 ', 'VP8L', 'VP8X'].includes(type) || bytes.readUInt32LE(4) !== bytes.length - 8) {
      return error('Upload a valid WebP menu photo.')
    }
    const photoKey = { kind: 'menu-photo', id }
    const saved = await store.get<Photo>(photoKey)
    item.photoVersion = crypto.randomUUID()
    writes.push({ ...photoKey, value: { version: item.photoVersion, data: data.photo }, revision: saved?.revision })
  }
  writes.push({ ...key, value: item, revision: current?.revision }, audit(actor, create ? 'menu:created' : 'menu:updated', id))
  return await store.write(writes)
    ? { value: item, status: create ? 201 : 200 }
    : error('The menu changed. Refresh and try again.', 409)
}
