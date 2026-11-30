/**
 * Local-only in-memory AI explanation cache and in-flight request deduplicator.
 *
 * Security & privacy invariants:
 * - Strictly volatile in-memory Map (never written to shared HTTP caches, Service Worker CacheStorage,
 *   localStorage, or IndexedDB).
 * - Keyed by (userScope, contextKey, modelVersion, promptVersion) so any change to financial records,
 *   active cutoff, currency, model version, prompt version, or user account automatically misses.
 * - Never bypasses revoked consent or missing/expired authorization: callers MUST verify consent and
 *   session authorization before reading, and must call clear() on revocation, logout, or session expiry.
 */

const DEFAULT_TTL_MS = 5 * 60 * 1000 // 5 minutes
const DEFAULT_MAX_ENTRIES = 16

export function createAiSummaryCache({
  maxEntries = DEFAULT_MAX_ENTRIES,
  now = () => Date.now(),
  ttlMs = DEFAULT_TTL_MS,
} = {}) {
  const entries = new Map()
  const inFlight = new Map()

  function buildKey({
    contextKey = '',
    modelVersion = 'default',
    promptVersion = '1.0.0',
    userScope = 'anonymous',
  } = {}) {
    return JSON.stringify([userScope, modelVersion, promptVersion, contextKey])
  }

  function get(keyParts) {
    const key = buildKey(keyParts)
    const entry = entries.get(key)
    if (!entry) {
      return null
    }
    if (now() >= entry.expiresAt) {
      entries.delete(key)
      return null
    }
    return entry.value
  }

  function set(keyParts, value) {
    const key = buildKey(keyParts)
    if (entries.size >= maxEntries && !entries.has(key)) {
      const oldestKey = entries.keys().next().value
      if (oldestKey !== undefined) {
        entries.delete(oldestKey)
      }
    }
    entries.set(key, {
      value,
      expiresAt: now() + ttlMs,
    })
  }

  function getInFlight(keyParts) {
    return inFlight.get(buildKey(keyParts)) ?? null
  }

  function setInFlight(keyParts, promise) {
    const key = buildKey(keyParts)
    inFlight.set(key, promise)
    const cleanup = () => {
      if (inFlight.get(key) === promise) {
        inFlight.delete(key)
      }
    }
    promise.then(cleanup, cleanup)
    return promise
  }

  function clear() {
    entries.clear()
    inFlight.clear()
  }

  function size() {
    return entries.size
  }

  return Object.freeze({
    buildKey,
    clear,
    get,
    getInFlight,
    set,
    setInFlight,
    size,
  })
}

export const aiSummaryCache = createAiSummaryCache()

export function clearAiSummaryCache() {
  aiSummaryCache.clear()
}
