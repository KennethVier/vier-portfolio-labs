import { createClient } from '@supabase/supabase-js'
import { isNativeMobile } from '../mobile/nativeAuth.js'

let cachedClient = null
let cachedKey = null

export function getSupabaseAuthConfig(env = import.meta.env) {
  const url = typeof env?.VITE_SUPABASE_URL === 'string' ? env.VITE_SUPABASE_URL.trim() : ''
  const publishableKey =
    typeof env?.VITE_SUPABASE_PUBLISHABLE_KEY === 'string' &&
    env.VITE_SUPABASE_PUBLISHABLE_KEY.trim()
      ? env.VITE_SUPABASE_PUBLISHABLE_KEY.trim()
      : typeof env?.VITE_SUPABASE_ANON_KEY === 'string'
        ? env.VITE_SUPABASE_ANON_KEY.trim()
        : ''

  return {
    url,
    publishableKey,
    isConfigured: Boolean(url && publishableKey),
  }
}

/**
 * Returns an optional Supabase Auth client configured strictly for PKCE Google OAuth
 * for the optional Cloud AI feature. Returns null when Supabase environment variables
 * are not configured so local-first/offline usage remains 100% independent.
 *
 * Security invariants:
 * - PKCE flow enforced explicitly.
 * - Never requests offline Google provider refresh tokens or stores provider_token.
 * - Never used to synchronize local IndexedDB/Dexie financial records.
 */
export function getSupabaseAuthClient(env = import.meta.env) {
  const { isConfigured, publishableKey, url } = getSupabaseAuthConfig(env)
  if (!isConfigured) {
    return null
  }

  const cacheSignature = `${url}::${publishableKey}`
  if (cachedClient && cachedKey === cacheSignature) {
    return cachedClient
  }

  cachedClient = createClient(url, publishableKey, {
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: !isNativeMobile(),
    },
  })
  cachedKey = cacheSignature
  return cachedClient
}

export function resetSupabaseAuthClientForTests() {
  cachedClient = null
  cachedKey = null
}
