import { createServer } from 'node:http'
import { createDemoApi } from './service.js'

const api = createDemoApi()
const port = Number(process.env.PORT ?? 8787)

createServer(async (incoming, outgoing) => {
  try {
    const chunks: Buffer[] = []
    let length = 0
    for await (const chunk of incoming) {
      length += chunk.length
      if (length > 16_384) {
        outgoing.writeHead(413, { 'content-type': 'application/json' })
        outgoing.end(JSON.stringify({ error: 'Request is too large.' }))
        return
      }
      chunks.push(chunk)
    }
    const method = incoming.method ?? 'GET'
    const response = await api(new Request(new URL(incoming.url ?? '/', 'http://localhost'), {
      method,
      headers: incoming.headers as Record<string, string>,
      body: chunks.length && method !== 'GET' && method !== 'HEAD' ? Buffer.concat(chunks) : undefined,
    }))
    outgoing.writeHead(response.status, Object.fromEntries(response.headers))
    outgoing.end(await response.text())
  } catch {
    outgoing.writeHead(400, { 'content-type': 'application/json' })
    outgoing.end(JSON.stringify({ error: 'Invalid request.' }))
  }
}).listen(port, '127.0.0.1', () => console.log('Local demo API at http://127.0.0.1:' + port))
