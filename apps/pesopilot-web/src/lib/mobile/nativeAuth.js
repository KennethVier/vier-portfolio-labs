import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'

export const NATIVE_AUTH_CALLBACK = 'com.vier.pesopilot.personal://auth/callback'
export const NATIVE_AUTH_ERROR_EVENT = 'pesopilot:native-auth-error'
const AUTH_ERROR = 'Unable to complete Google sign-in. Please try again.'

export function isNativeMobile() {
  return Capacitor.isNativePlatform()
}

// Accept only authorization codes delivered to the exact app-owned callback.
// Never accept access/refresh tokens in a callback or log callback URLs.
export function parseNativeAuthCallback(rawUrl) {
  try {
    const url = new URL(rawUrl)
    if (
      url.protocol !== 'com.vier.pesopilot.personal:' ||
      url.hostname !== 'auth' ||
      url.port || url.username || url.password ||
      url.pathname !== '/callback'
    ) return null

    if (
      url.hash || url.searchParams.has('error') ||
      url.searchParams.has('access_token') || url.searchParams.has('refresh_token') ||
      url.searchParams.getAll('code').length !== 1
    ) return { code: null }

    const code = url.searchParams.get('code')
    return { code: code && code.trim() === code ? code : null }
  } catch {
    return null
  }
}

export async function startNativeGoogleOAuth(client, browser = Browser) {
  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: NATIVE_AUTH_CALLBACK, skipBrowserRedirect: true },
  })
  if (error || !data?.url) throw new Error(AUTH_ERROR)
  const authorizeUrl = new URL(data.url)
  const configuredOrigin = new URL(client.supabaseUrl).origin
  if (authorizeUrl.protocol !== 'https:' || authorizeUrl.origin !== configuredOrigin ||
      authorizeUrl.username || authorizeUrl.password ||
      authorizeUrl.pathname !== '/auth/v1/authorize') {
    throw new Error(AUTH_ERROR)
  }
  await browser.open({ url: data.url })
}

// Registered at app startup, not per Settings/Insights mount. Handles both warm
// and cold deep links and serializes callback exchange to prevent double use.
export async function registerNativeAuthCallback(
  client,
  { app = App, browser = Browser, onError = () => {} } = {},
) {
  if (!client) return null
  const seenCodes = new Set()
  let inFlight = false
  async function receive({ url } = {}) {
    const callback = parseNativeAuthCallback(url)
    if (!callback) return
    if (!callback.code) { onError(AUTH_ERROR); return }
    if (seenCodes.has(callback.code) || inFlight) return
    seenCodes.add(callback.code)
    inFlight = true
    try {
      const { error } = await client.auth.exchangeCodeForSession(callback.code)
      if (error) onError(AUTH_ERROR)
    } catch {
      onError(AUTH_ERROR)
    } finally {
      inFlight = false
      // Browser.close is a no-op on Android; iOS closes the auth browser.
      try { await browser.close() } catch { /* Native browser may already be closed. */ }
    }
  }
  const listener = await app.addListener('appUrlOpen', receive)
  try {
    await receive(await app.getLaunchUrl())
  } catch {
    onError(AUTH_ERROR)
  }
  return listener
}
