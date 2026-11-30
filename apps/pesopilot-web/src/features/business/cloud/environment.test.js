import { describe, expect, it } from 'vitest'
import {
  DEVELOPMENT_URL, SECURITY_QA_URL, PRODUCTION_ORIGIN,
  DEVELOPMENT_REALM, PRODUCTION_REALM, resolveCloudTarget,
} from './environment.ts'

const url = 'https://zsynthetic.dexie.cloud'
const development = { mode: 'development', configuredUrl: DEVELOPMENT_URL }
const production = { mode: 'production', configuredUrl: url }

describe('Business release environment isolation', () => {
  it('retains the accepted localhost development realm and cache', () => {
    expect(resolveCloudTarget(DEVELOPMENT_URL, development, 'http://localhost:5173')).toEqual({
      url: DEVELOPMENT_URL, realmId: DEVELOPMENT_REALM, cacheName: 'pesopilot-business-operations-dev',
    })
    expect(resolveCloudTarget(DEVELOPMENT_URL, development, 'http://127.0.0.1:5173')).not.toBeNull()
  })
  it('rejects development on production and its generated aliases even with a preview override', () => {
    for (const origin of [PRODUCTION_ORIGIN, 'https://pesopilot-business-pilot-abc.vercel.app']) {
      expect(resolveCloudTarget(DEVELOPMENT_URL, { ...development, previewOrigin: origin }, origin)).toBeNull()
    }
    expect(resolveCloudTarget(DEVELOPMENT_URL, development, 'https://unknown.vercel.app')).toBeNull()
  })
  it('allows an explicitly configured separate development preview only', () => {
    const origin = 'https://protected-v2-example.vercel.app'
    expect(resolveCloudTarget(DEVELOPMENT_URL, { ...development, previewOrigin: origin }, origin)).not.toBeNull()
  })
  it('binds production to the exact public origin, configured DB and separate realm/cache', () => {
    expect(resolveCloudTarget(url, production, PRODUCTION_ORIGIN)).toEqual({
      url, realmId: PRODUCTION_REALM, cacheName: 'pesopilot-business-operations-prod-zsynthetic',
    })
    expect(resolveCloudTarget(url, production, 'http://localhost:5173')).toBeNull()
    expect(resolveCloudTarget(url, production, undefined)).toBeNull()
    expect(resolveCloudTarget(url, production, 'https://pesopilot-business-pilot-abc.vercel.app')).toBeNull()
    expect(resolveCloudTarget('https://zanother.dexie.cloud', production, PRODUCTION_ORIGIN)).toBeNull()
  })
  it('rejects known QA/dev, malformed or missing endpoints and unknown deployment modes', () => {
    for (const candidate of [DEVELOPMENT_URL, SECURITY_QA_URL, 'http://zsynthetic.dexie.cloud',
      url + '/', url + '/all', url + '?x=1', url + '.example.com',
      'https://name:password@zsynthetic.dexie.cloud', undefined]) {
      expect(resolveCloudTarget(candidate, { mode: 'production', configuredUrl: candidate }, PRODUCTION_ORIGIN)).toBeNull()
    }
    expect(resolveCloudTarget(url, { ...production, mode: 'typo' }, PRODUCTION_ORIGIN)).toBeNull()
    expect(resolveCloudTarget(url, development, 'http://localhost:5173')).toBeNull()
  })
})
