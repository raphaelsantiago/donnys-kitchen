import { createApplication } from './application.js'
import { dynamoStore } from './store.js'

const api = createApplication(dynamoStore(process.env.TABLE_NAME!), {
  manualOrders: process.env.ORDER_MODE === 'manual',
  festivePreorders: process.env.FESTIVE_PREORDERS === 'enabled',
})
type Event = {
  rawPath: string
  rawQueryString?: string
  headers: Record<string, string | undefined>
  body?: string
  isBase64Encoded?: boolean
  requestContext: {
    http: { method: string }
    authorizer?: { jwt?: { claims: Record<string, unknown> } }
  }
}

export async function handler(event: Event) {
  try {
    const { method } = event.requestContext.http
    const headers = new Headers()
    for (const [name, value] of Object.entries(event.headers)) if (value !== undefined) headers.set(name, value)
    const body = event.body && event.isBase64Encoded ? Buffer.from(event.body, 'base64') : event.body
    const menuWrite = event.rawPath === '/api/staff/owner/menu' ||
      event.rawPath.startsWith('/api/staff/owner/menu/')
    if (body && Buffer.byteLength(body) > (menuWrite ? 280_000 : 16_384)) {
      return { statusCode: 413, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'Request is too large.' }) }
    }
    const response = await api(new Request('https://api.internal' + event.rawPath + (event.rawQueryString ? '?' + event.rawQueryString : ''), {
      method, headers, body: method === 'GET' || method === 'HEAD' ? undefined : body,
    }), event.requestContext.authorizer?.jwt?.claims)
    const responseHeaders = Object.fromEntries(response.headers)
    if (responseHeaders['content-type'] === 'image/webp') {
      return { statusCode: response.status, headers: responseHeaders, isBase64Encoded: true,
        body: Buffer.from(await response.arrayBuffer()).toString('base64') }
    }
    return { statusCode: response.status, headers: responseHeaders, body: await response.text() }
  } catch (error) {
    console.error('Application request failed', error instanceof Error ? error.name : 'UnknownError')
    return {
      statusCode: 500,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      body: JSON.stringify({ error: 'The service could not complete this request. Try again.' }),
    }
  }
}

export { orderEvents } from './order-events.js'
