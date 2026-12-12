import type { StaffRole } from '@donnys/domain/access'

type Config = { apiUrl: string; authUrl: string; clientId: string }
type Session = { accessToken: string; expiresAt: number }
const sessionKey = 'donnys-staff-session'
const attemptKey = 'donnys-staff-attempt'
const callback = () => window.location.origin + '/'
let configuration: Promise<Config> | undefined

export function staffConfig(): Promise<Config> {
  configuration ??= fetch('/staff-config.json', { cache: 'no-store' }).then(async response => {
    if (!response.ok) throw new Error('Staff service configuration is unavailable.')
    const config: Config = await response.json()
    if (!config.apiUrl.startsWith('https://') || !config.authUrl.startsWith('https://') || !config.clientId) {
      throw new Error('Staff service configuration is invalid.')
    }
    return config
  }).catch(error => {
    configuration = undefined
    throw error
  })
  return configuration
}

export function accessToken(): string | undefined {
  const stored = sessionStorage.getItem(sessionKey)
  if (!stored) return
  try {
    const session = JSON.parse(stored) as Session
    if (Date.now() < session.expiresAt) return session.accessToken
  } catch {
    // An interrupted or expired session requires a new sign-in.
  }
  sessionStorage.removeItem(sessionKey)
}

export async function signIn(destination: string) {
  const config = await staffConfig()
  const verifier = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
  const state = crypto.randomUUID()
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
  sessionStorage.setItem(attemptKey, JSON.stringify({ verifier, state, destination, created: Date.now() }))
  const url = new URL('/oauth2/authorize', config.authUrl)
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: callback(), response_type: 'code', scope: 'openid',
    code_challenge_method: 'S256', code_challenge: challenge, state,
  }).toString()
  window.location.assign(url)
}

let completion: Promise<void> | undefined
export function finishSignIn() {
  completion ??= completeRedirect()
  return completion
}

async function completeRedirect() {
  const query = new URLSearchParams(window.location.search)
  if (!query.has('code') && !query.has('error')) return
  const saved = sessionStorage.getItem(attemptKey)
  sessionStorage.removeItem(attemptKey)
  window.history.replaceState(null, '', '/')
  if (!saved) throw new Error('Start staff sign-in again.')
  const attempt = JSON.parse(saved) as { state: string; verifier: string; destination: string; created: number }
  if (query.get('state') !== attempt.state || Date.now() - attempt.created > 600000 || !query.get('code')) {
    throw new Error('Staff sign-in could not be completed. Start again.')
  }
  const config = await staffConfig()
  const response = await fetch(new URL('/oauth2/token', config.authUrl), {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code', client_id: config.clientId, redirect_uri: callback(),
      code: query.get('code')!, code_verifier: attempt.verifier,
    }),
  })
  if (!response.ok) throw new Error('Staff sign-in expired. Start again.')
  const token = await response.json()
  if (typeof token.access_token !== 'string' || typeof token.expires_in !== 'number') throw new Error('Staff sign-in could not be completed.')
  sessionStorage.setItem(sessionKey, JSON.stringify({ accessToken: token.access_token, expiresAt: Date.now() + token.expires_in * 1000 }))
  const destination = ['/admin', '/kitchen', '/admin?guide=festive', '/kitchen?guide=1'].includes(attempt.destination) ? attempt.destination : '/kitchen'
  window.history.replaceState(null, '', destination)
}

export async function readStaffRole(): Promise<StaffRole | undefined> {
  const token = accessToken()
  if (!token) return
  const config = await staffConfig()
  const response = await fetch(new URL('/api/staff/session', config.apiUrl), {
    headers: { Authorization: 'Bearer ' + token }, cache: 'no-store',
  })
  if (response.status === 401 || response.status === 403) {
    sessionStorage.removeItem(sessionKey)
    return
  }
  if (!response.ok) throw new Error('Staff access could not be checked.')
  const { role } = await response.json()
  return role === 'admin' || role === 'chef' ? role : undefined
}

export async function signOut() {
  sessionStorage.removeItem(sessionKey)
  const config = await staffConfig()
  const url = new URL('/logout', config.authUrl)
  url.search = new URLSearchParams({ client_id: config.clientId, logout_uri: callback() }).toString()
  window.location.assign(url)
}
