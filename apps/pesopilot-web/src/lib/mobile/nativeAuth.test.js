import { describe, expect, it, vi } from 'vitest'
import { NATIVE_AUTH_CALLBACK, parseNativeAuthCallback, registerNativeAuthCallback, startNativeGoogleOAuth } from './nativeAuth.js'

function makeClient(authorizeUrl = 'https://example.supabase.co/auth/v1/authorize?provider=google') {
  return {
    supabaseUrl: 'https://example.supabase.co',
    auth: {
      signInWithOAuth: vi.fn().mockResolvedValue({ data: { url: authorizeUrl }, error: null }),
      exchangeCodeForSession: vi.fn().mockResolvedValue({ error: null }),
    },
  }
}

describe('native Google OAuth', () => {
  it('uses PKCE authorization code callback with external system browser', async () => {
    const client = makeClient()
    const browser = { open: vi.fn().mockResolvedValue() }
    await startNativeGoogleOAuth(client, browser)
    expect(client.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: NATIVE_AUTH_CALLBACK, skipBrowserRedirect: true },
    })
    expect(browser.open).toHaveBeenCalledWith({ url: 'https://example.supabase.co/auth/v1/authorize?provider=google' })
  })
  it.each(['http://example.supabase.co/auth/v1/authorize', 'https://other.example/auth/v1/authorize', 'https://example.supabase.co/auth/v1/callback'])('rejects unexpected browser URL %s', async (url) => {
    const browser = { open: vi.fn() }
    await expect(startNativeGoogleOAuth(makeClient(url), browser)).rejects.toThrow('Unable to complete')
    expect(browser.open).not.toHaveBeenCalled()
  })
  it('accepts the exact callback and never accepts access-token redirects', () => {
    expect(parseNativeAuthCallback(NATIVE_AUTH_CALLBACK + '?code=one')).toEqual({ code: 'one' })
    expect(parseNativeAuthCallback('https://example.com/auth/callback?code=one')).toBeNull()
    expect(parseNativeAuthCallback('com.vier.pesopilot.personal://evil/callback?code=one')).toBeNull()
    expect(parseNativeAuthCallback(NATIVE_AUTH_CALLBACK + '/extra?code=one')).toBeNull()
    expect(parseNativeAuthCallback(NATIVE_AUTH_CALLBACK + '#access_token=private')).toEqual({ code: null })
    expect(parseNativeAuthCallback(NATIVE_AUTH_CALLBACK + '?code=one&code=two')).toEqual({ code: null })
    expect(parseNativeAuthCallback(NATIVE_AUTH_CALLBACK + '?code=one&refresh_token=private')).toEqual({ code: null })
    expect(parseNativeAuthCallback(NATIVE_AUTH_CALLBACK + '?error=denied')).toEqual({ code: null })
  })
  it('handles cold launch, ignores duplicates, handles warm callback and reports generic errors', async () => {
    let receive
    const app = {
      addListener: vi.fn(async (event, fn) => { receive = fn; return { remove: vi.fn() } }),
      getLaunchUrl: vi.fn().mockResolvedValue({ url: NATIVE_AUTH_CALLBACK + '?code=cold' }),
    }
    const client = makeClient()
    const browser = { close: vi.fn().mockResolvedValue() }
    const onError = vi.fn()
    await registerNativeAuthCallback(client, { app, browser, onError })
    expect(app.addListener).toHaveBeenCalledWith('appUrlOpen', expect.any(Function))
    await receive({ url: NATIVE_AUTH_CALLBACK + '?code=cold' })
    await receive({ url: NATIVE_AUTH_CALLBACK + '?code=warm' })
    expect(client.auth.exchangeCodeForSession.mock.calls).toEqual([['cold'], ['warm']])
    client.auth.exchangeCodeForSession.mockResolvedValueOnce({ error: new Error('do not leak') })
    await receive({ url: NATIVE_AUTH_CALLBACK + '?code=failed' })
    expect(onError).toHaveBeenCalledWith('Unable to complete Google sign-in. Please try again.')
    expect(browser.close).toHaveBeenCalledTimes(3)
  })
  it('does not start an authentication listener when cloud auth is unconfigured', async () => {
    const app = { addListener: vi.fn() }
    expect(await registerNativeAuthCallback(null, { app })).toBeNull()
    expect(app.addListener).not.toHaveBeenCalled()
  })
})
