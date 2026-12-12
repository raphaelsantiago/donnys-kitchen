import { publicApi } from './service.js'

export async function handler(event: { rawPath: string; requestContext: { http: { method: string } } }) {
  const response = publicApi(event.requestContext.http.method, event.rawPath)
  return {
    statusCode: response.status,
    headers: { 'content-type': 'application/json' },
    body: await response.text(),
  }
}
