import type { Enquiry, MenuItem, Order } from '@donnys/domain'

export type Demo = { catalogue: MenuItem[]; orders: Order[]; enquiries: Enquiry[] }

declare const __HOSTED_DEMO__: boolean
export const hostedDemo = __HOSTED_DEMO__
const browserApi = hostedDemo
  ? import('../../api/src/service.js').then(({ createDemoApi }) => createDemoApi())
  : undefined

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers)
  if (options?.body) headers.set('Content-Type', 'application/json')
  const response = browserApi
    ? await (await browserApi)(new Request(new URL('/api' + path, window.location.origin), { ...options, headers }))
    : await fetch('/api' + path, { ...options, headers, cache: 'no-store' })
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The demo API is unavailable. Start the local API and retry.')
  }
  const body = await response.json()
  if (!response.ok) throw new Error(body.error ?? 'The request failed.')
  return body
}
