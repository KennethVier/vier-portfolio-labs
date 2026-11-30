// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'

const origin = 'https://pesopilot-business-pilot.vercel.app'
const production = 'https://zsynthetic.dexie.cloud'
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})
async function loadClient(mode, url, where) {
  vi.resetModules()
  vi.stubEnv('VITE_BUSINESS_ENV', mode)
  vi.stubEnv('VITE_BUSINESS_DEXIE_URL', url)
  vi.stubGlobal('location', { origin: where })
  return import('./client.ts')
}
it('uses the isolated production cache and same realm in the addon and branch repository', async () => {
  const { db, realmId, createCloudDb } = await loadClient('production', production, origin)
  const { BUSINESS_REALM } = await import('../operations/branchRepository.js')
  try {
    // The pinned addon appends the database ID to our already isolated base name.
    expect(db.name).toBe('pesopilot-business-operations-prod-zsynthetic-zsynthetic')
    expect(db.cloud.options.databaseUrl).toBe(production)
    expect(realmId).toBe('rlm-pesopilot-business-prod')
    expect(BUSINESS_REALM).toBe(realmId)
    expect(() => createCloudDb('https://z5jxogiwe.dexie.cloud')).toThrow()
  } finally {
    db?.close()
  }
})
it('refuses to create any cloud client for a development build loaded at the live origin', async () => {
  const { db, createCloudDb } = await loadClient('development', 'https://z5jxogiwe.dexie.cloud', origin)
  expect(db).toBeNull()
  expect(() => createCloudDb('https://z5jxogiwe.dexie.cloud')).toThrow()
})
it('does not open a production client from a preview host', async () => {
  const { db } = await loadClient('production', production, 'https://test.vercel.app')
  expect(db).toBeNull()
})
