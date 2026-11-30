import { it, expect } from 'vitest'
import { createBusinessDb } from '../../src/features/business/repositories/businessDb.js'
import { createBusinessRepository } from '../../src/features/business/repositories/businessRepository.js'
import { createBusinessService } from '../../src/features/business/services/businessService.js'
import { inspectProductionBackup } from './production-backup-preflight.mjs'

const empty = () => ({
  app: 'PesoPilot Business', version: 3, databaseVersion: 3,
  exportedAt: new Date().toISOString(),
  stores: { products: [], inventoryPools: [], sales: [], saleItems: [],
    inventoryMovements: [], auditEvents: [], productPhotos: [] },
})

it('validates a private nonempty backup using the actual migration projection without modifying the source', async () => {
  const db = createBusinessDb('prod-preflight-' + crypto.randomUUID())
  try {
    const service = createBusinessService(createBusinessRepository(db))
    const product = await service.addProduct({ name: 'Synthetic only', pricePesos: '12.34', openingStock: 3 })
    await service.completeSale({ ownerConfirmed: true, paymentMethod: 'cash', requestKey: 'synthetic-sale',
      items: [{ productId: product.id, quantity: 1 }] })
    const input = { ...empty(), stores: Object.fromEntries(await Promise.all(
      db.tables.map(async table => [table.name, await table.toArray()]),
    )) }
    const before = JSON.stringify(input)
    const result = inspectProductionBackup(input)
    expect(result).toMatchObject({ projectionVerified: true, blockers: [],
      totalSalesCentavos: 1234, remainingPhysicalUnits: 2,
      counts: { products: 1, sales: 1, movements: 2 } })
    expect(JSON.stringify(input)).toBe(before)
    expect(await db.sales.count()).toBe(1)
    expect(JSON.stringify(result)).not.toContain('Synthetic only')
  } finally {
    await db.delete()
  }
})

it('rejects corrupt or incompatible input before producing a successful report', () => {
  const input = empty()
  input.stores.inventoryPools.push({ id: 'missing', name: 'Missing product', stockQuantity: 7, createdAt: input.exportedAt })
  expect(() => inspectProductionBackup(input)).toThrow()
  expect(() => inspectProductionBackup({})).toThrow()
})

it('keeps legacy corrected COGS and refuses a lossy import', async () => {
  const db = createBusinessDb('prod-preflight-correction-' + crypto.randomUUID())
  try {
    const service = createBusinessService(createBusinessRepository(db))
    const product = await service.addProduct({ name: 'Synthetic only', pricePesos: '12.34', openingStock: 3 })
    await service.setUnitCost(product.id, '5')
    await service.completeSale({ ownerConfirmed: true, paymentMethod: 'cash', requestKey: 'synthetic-sale',
      items: [{ productId: product.id, quantity: 1 }] })
    const item = await db.saleItems.toCollection().first()
    await service.correctHistoricalCost({ saleItemId: item.id, expectedCostCentavos: 500,
      correctedCost: '6.50', reason: 'Synthetic verified correction' })
    const input = { ...empty(), stores: Object.fromEntries(await Promise.all(
      db.tables.map(async table => [table.name, await table.toArray()]),
    )) }
    expect(inspectProductionBackup(input)).toMatchObject({
      projectionVerified: false,
      blockers: ['HISTORICAL_COST_CORRECTION_MIGRATION_REQUIRED'],
      totalSalesCentavos: 1234, costOfGoodsCentavos: 650, grossProfitCentavos: 584,
      remainingPhysicalUnits: 2, counts: { costCorrections: 1 },
    })
    expect((await db.saleItems.get(item.id)).unitCostCentavos).toBe(500)
  } finally {
    await db.delete()
  }
})
