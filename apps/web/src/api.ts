import type { Enquiry, MenuItem, Order } from '@donnys/domain'
import type { Commerce } from '@donnys/domain/commerce'
import { accessToken, staffConfig } from './staff-auth.js'

export type Demo = { catalogue: MenuItem[]; orders: Order[]; enquiries: Enquiry[]; commerce?: Commerce }

declare const __HOSTED_DEMO__: boolean
declare const __AWS_APP__: boolean
export const awsApplication = __AWS_APP__
export const hostedDemo = __HOSTED_DEMO__
const browserApi = hostedDemo
  ? import('../../api/src/service.js').then(({ createDemoApi }) => createDemoApi())
  : undefined

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers)
  if (options?.body) headers.set('Content-Type', 'application/json')
  if (awsApplication) {
    const config = await staffConfig()
    let destination = path
    if (path.startsWith('/demo/orders/')) destination = path.replace('/demo/orders/', '/staff/kitchen/orders/')
    else if (path.startsWith('/demo/menu/')) destination = path.replace('/demo/menu/', '/staff/owner/menu/')
    else if (path === '/demo/orders' || path === '/demo/enquiries') destination = path.slice('/demo'.length)
    if (destination.startsWith('/staff/')) {
      const token = accessToken()
      if (token) headers.set('Authorization', 'Bearer ' + token)
    }
    return readJson<T>(await fetch(new URL('/api' + destination, config.apiUrl), { ...options, headers, cache: 'no-store' }))
  }
  const response = browserApi
    ? await (await browserApi)(new Request(new URL('/api' + path, window.location.origin), { ...options, headers }))
    : await fetch('/api' + path, { ...options, headers, cache: 'no-store' })
  return readJson<T>(response)
}

async function readJson<T>(response: Response): Promise<T> {
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The ordering service is unavailable. Try again.')
  }
  const body = await response.json()
  if (!response.ok) throw new Error(body.error ?? 'The request failed.')
  return body
}
