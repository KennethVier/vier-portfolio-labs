// Local read-only inspection of a Phase 0 Business backup. Never opens a database,
// contacts a provider, restores a file, writes a journal, or uploads records.
import { readFile, stat } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { validateBusinessBackup, BUSINESS_BACKUP_MAX_BYTES } from '../../src/features/business/services/businessBackupValidation.js'
import { applyHistoricalCostCorrections, summarizeProfit } from '../../src/features/business/services/salesProfit.js'
import { prepareLegacyImport } from '../../src/features/business/operations/legacyMigration.js'
import { projectBranch } from '../../src/features/business/operations/branchRepository.js'

const branchId = 'rlm-pesopilot-branch-preflight-only'
const total = (rows, field) => rows.reduce((sum, row) => {
  const result = sum + row[field]
  if (!Number.isSafeInteger(result)) throw new Error('Aggregate exceeds supported range.')
  return result
}, 0)

function assert(condition) {
  if (!condition) throw new Error('Projected migration differs from the original backup.')
}

export function inspectProductionBackup(input) {
  const backup = validateBusinessBackup(input)
  const s = backup.stores
  const costCorrections = s.auditEvents.filter(row => row.type === 'cost_correction').length
  const sampleProducts = s.products.filter(row => row.catalog?.sampleKey).length
  const photoCount = s.productPhotos?.length ?? 0
  const bytes = new TextEncoder().encode(JSON.stringify(input)).length
  const blockers = []
  if (bytes > 1024 * 1024) blockers.push('ATOMIC_IMPORT_SIZE_LIMIT')
  if (costCorrections) blockers.push('HISTORICAL_COST_CORRECTION_MIGRATION_REQUIRED')
  if (sampleProducts) blockers.push('SAMPLE_DATA_OWNER_REVIEW_REQUIRED')
  // Legacy import retains the source photo payload in the envelope; it does
  // not establish that the new shared catalog renders the original device photos.
  if (photoCount) blockers.push('PRODUCT_PHOTO_MAPPING_REVIEW_REQUIRED')
  const profit = summarizeProfit(applyHistoricalCostCorrections(s.saleItems, s.auditEvents))
  const report = {
    version: backup.version,
    bytes,
    counts: {
      products: s.products.length, pools: s.inventoryPools.length,
      sales: s.sales.length, items: s.saleItems.length,
      movements: s.inventoryMovements.length, auditEvents: s.auditEvents.length,
      photos: photoCount, costCorrections, sampleProducts,
    },
    totalSalesCentavos: total(s.sales, 'totalCentavos'),
    costOfGoodsCentavos: profit.costOfGoods,
    grossProfitCentavos: profit.grossProfit,
    uncostedUnits: profit.uncostedUnits,
    remainingPhysicalUnits: total(s.inventoryPools, 'stockQuantity'),
    blockers,
    projectionVerified: false,
  }
  for (const amount of [report.costOfGoodsCentavos, report.grossProfitCentavos, report.uncostedUnits])
    if (!Number.isSafeInteger(amount)) throw new Error('Aggregate exceeds supported range.')
  if (blockers.length) return report

  const plan = prepareLegacyImport(input, branchId)
  const projection = projectBranch(plan.source.products, [{
    id: 'preflight-only', realmId: branchId, branchId, actorId: 'preflight-only',
    owner: 'preflight-only', occurredAt: plan.occurredAt, kind: 'legacyImport',
    source: plan.source, movements: plan.source.movements,
  }], branchId)
  const sales = new Map(projection.sales.map(row => [row.id, row]))
  const items = new Map(projection.items.map(row => [row.sourceId, row]))
  const pools = new Map(projection.pools.map(row => [row.id, row]))
  const products = new Map(projection.products.map(row => [row.id, row]))
  assert(!projection.conflicts.length &&
    sales.size === s.sales.length && items.size === s.saleItems.length &&
    pools.size === s.inventoryPools.length && products.size === s.products.length &&
    projection.movements.length === s.inventoryMovements.length)
  for (const row of s.sales)
    assert(Object.entries(row).every(([key, value]) => sales.get(row.id)?.[key] === value))
  for (const row of s.saleItems)
    assert(Object.entries(row).every(([key, value]) => key === 'id' || items.get(row.id)?.[key] === value))
  for (const row of s.inventoryPools)
    assert(pools.get(row.id)?.stockQuantity === row.stockQuantity)
  for (const row of s.products)
    assert(products.get(row.id)?.stockQuantity === row.stockQuantity &&
      products.get(row.id)?.unitPriceCentavos === row.unitPriceCentavos &&
      products.get(row.id)?.unitCostCentavos === row.unitCostCentavos)
  report.projectionVerified = true
  return report
}

export async function inspectBackupFile(file) {
  if (!file || !(await stat(file)).isFile() || (await stat(file)).size > BUSINESS_BACKUP_MAX_BYTES)
    throw new Error('Supply a Business backup JSON file up to 10 MiB.')
  const bytes = await readFile(file)
  if (bytes.length > BUSINESS_BACKUP_MAX_BYTES) throw new Error('Backup exceeds the size limit.')
  return inspectProductionBackup(JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const report = await inspectBackupFile(process.argv[2])
    console.log(JSON.stringify(report, null, 2))
    console.log(report.projectionVerified
      ? 'PRODUCTION_BACKUP_LOCAL_PROJECTION_VERIFIED'
      : 'PRODUCTION_BACKUP_VALID; MIGRATION_REVIEW_REQUIRED')
    console.log('Cloud changes: NONE; local backup changes: NONE')
  } catch {
    // No raw validation error, paths, IDs, product or customer records in console.
    console.error('PRODUCTION_BACKUP_PREFLIGHT_STOP: unreadable, incompatible, or non-reconciling backup.')
    process.exitCode = 1
  }
}
