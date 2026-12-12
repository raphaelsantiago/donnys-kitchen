import type { Enquiry, MenuItem, Order } from '@donnys/domain'

export type Demo = { catalogue: MenuItem[]; orders: Order[]; enquiries: Enquiry[] }

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers)
  if (options?.body) headers.set('Content-Type', 'application/json')
  const response = await fetch('/api' + path, { ...options, headers, cache: 'no-store' })
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The demo API is unavailable. Start the local API and retry.')
  }
  const result = await response.json()
  if (!response.ok) throw new Error(result.error ?? 'The request failed.')
  return result
}
