// The public URL is not a credential. Production must use a separate, owner-verified
// hosted database; the existing development and security QA databases are excluded.
export const DEVELOPMENT_URL = 'https://z5jxogiwe.dexie.cloud'
export const SECURITY_QA_URL = 'https://z5rsr9s2v.dexie.cloud'
export const PRODUCTION_ORIGIN = 'https://pesopilot-business-pilot.vercel.app'
export const DEVELOPMENT_REALM = 'rlm-pesopilot-business-dev'
export const PRODUCTION_REALM = 'rlm-pesopilot-business-prod'

type Target = { url: string; realmId: string; cacheName: string }
type BuildEnvironment = { mode: string; configuredUrl?: string; previewOrigin?: string }

export function isProductionDatabaseUrl(url: unknown): url is string {
  return typeof url === 'string' &&
    /^https:\/\/[a-z0-9]+\.dexie\.cloud$/.test(url) &&
    url !== DEVELOPMENT_URL && url !== SECURITY_QA_URL
}

function developmentOrigin(origin: string | undefined, previewOrigin?: string) {
  // Non-browser use is limited to the existing development test factory.
  if (origin === undefined) return true
  try {
    const parsed = new URL(origin)
    if (parsed.origin !== origin) return false
    if (['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname))
      return ['http:', 'https:'].includes(parsed.protocol)
    // A protected preview must be explicitly configured; exclude every alias
    // of the live Business project, including its generated Vercel URLs.
    return parsed.protocol === 'https:' && origin === previewOrigin &&
      !parsed.hostname.startsWith('pesopilot-business-pilot') &&
      origin !== PRODUCTION_ORIGIN
  } catch {
    return false
  }
}

export function resolveCloudTarget(
  url: unknown,
  environment: BuildEnvironment,
  origin: string | undefined,
): Target | null {
  if (environment.mode === 'development') {
    if (url !== DEVELOPMENT_URL || !developmentOrigin(origin, environment.previewOrigin)) return null
    return { url, realmId: DEVELOPMENT_REALM, cacheName: 'pesopilot-business-operations-dev' }
  }
  if (environment.mode !== 'production' || origin !== PRODUCTION_ORIGIN ||
    url !== environment.configuredUrl || !isProductionDatabaseUrl(url)) return null
  const databaseId = new URL(url).hostname.split('.')[0]
  return { url, realmId: PRODUCTION_REALM, cacheName: 'pesopilot-business-operations-prod-' + databaseId }
}

const environment: BuildEnvironment = {
  mode: import.meta.env?.VITE_BUSINESS_ENV ?? 'development',
  configuredUrl: import.meta.env?.VITE_BUSINESS_DEXIE_URL,
  previewOrigin: import.meta.env?.VITE_BUSINESS_DEV_PREVIEW_ORIGIN,
}
const origin = typeof location === 'undefined' ? undefined : location.origin

export const businessRealm = environment.mode === 'production' ? PRODUCTION_REALM : DEVELOPMENT_REALM
export const configuredCloudUrl = environment.configuredUrl
export const currentCloudTarget = (url: unknown) => resolveCloudTarget(url, environment, origin)
