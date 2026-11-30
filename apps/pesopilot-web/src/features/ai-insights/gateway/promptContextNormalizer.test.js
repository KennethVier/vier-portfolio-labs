import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { clearDatabase } from '@/lib/db/devTools.js'
import { db } from '@/lib/db/dexie.js'
import { seedDatabase } from '@/lib/db/seed.js'
import { insightService } from '../../insights/services/insightService.js'

import { buildCrossStackContractFixtures } from './crossStackContractFixture.js'
import { normalizePromptContextForGateway } from './promptContextNormalizer.js'

describe('promptContextNormalizer (real InsightBundle -> Spring AiPromptContextDto)', () => {
  beforeEach(async () => {
    await db.open()
    await clearDatabase()
    await seedDatabase()
  })

  afterEach(async () => {
    await clearDatabase()
    db.close()
  })

  it('normalizes an actual deterministic InsightBundle from Dexie into flat Spring DTO primitives without mutating inputs', async () => {
    const today = new Date().toISOString().slice(0, 10)
    const start = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10)
    const end = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10)

    const cutoffId = await db.salary_cutoffs.add({
      name: 'Synthetic Active Cutoff',
      mode: 'semi_monthly',
      startDate: start,
      endDate: end,
      expectedIncome: 25000,
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })

    await db.income.add({
      amount: 25000.456,
      source: 'Synthetic Salary',
      date: start,
      cutoffId,
      note: 'Private user salary note must never appear in AI context',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })

    await db.expenses.add({
      amount: 6400.123,
      categoryId: 'food',
      merchant: 'Synthetic Grocer',
      date: today,
      cutoffId,
      paymentMethod: 'Cash',
      source: 'manual',
      note: 'Private expense note must never leak',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })

    await db.savings.add({
      amount: 5000,
      source: 'Synthetic Emergency Reserve',
      date: today,
      cutoffId,
      note: 'Private savings note must never leak',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })

    const realBundle = await insightService.loadInsights()
    const snapshot = JSON.parse(JSON.stringify(realBundle))

    const normalized = normalizePromptContextForGateway({
      insightBundle: realBundle,
      recommendationBundle: { recommendations: realBundle.recommendations },
      financialSummary: realBundle.summary,
    })

    // Original bundle must remain completely unmutated
    expect(JSON.parse(JSON.stringify(realBundle))).toEqual(snapshot)

    // Strict canonical contract version, PHP authoritative currency, and MVP v1 exclusions
    expect(normalized.version).toBe('1.0.0')
    expect(normalized.financialSummary.metadata.currency).toBe('PHP')
    expect(normalized.insights.health).toBeNull()
    expect(normalized.insights.goals).toBeNull()
    expect(normalized.conversationContext).toBeNull()
    expect(normalized.memoryContext).toBeNull()

    // Monetary rounding and primitive/string DTO types required by Spring Jackson deserialization
    expect(typeof normalized.insights.income.totalIncome).toBe('number')
    expect(normalized.insights.income.totalIncome).toBe(25000.46)
    expect(typeof normalized.insights.income.missingIncome).toBe('boolean')
    expect(
      normalized.insights.income.stability === null ||
      typeof normalized.insights.income.stability === 'string',
    ).toBe(true)

    expect(typeof normalized.insights.expenses.totalExpenses).toBe('number')
    expect(normalized.insights.expenses.totalExpenses).toBe(6400.12)
    expect(
      normalized.insights.expenses.topSpendingCategory === null ||
      typeof normalized.insights.expenses.topSpendingCategory === 'string',
    ).toBe(true)

    expect(typeof normalized.insights.savings.totalSavings).toBe('number')
    expect(
      normalized.insights.savings.savingsRate === null ||
      typeof normalized.insights.savings.savingsRate === 'number',
    ).toBe(true)
    expect(
      normalized.insights.savings.contributionFrequency === null ||
      typeof normalized.insights.savings.contributionFrequency === 'string',
    ).toBe(true)

    expect(typeof normalized.insights.cashflow.remainingCash).toBe('number')
    expect(
      normalized.insights.cashflow.spendingPace === null ||
      typeof normalized.insights.cashflow.spendingPace === 'string',
    ).toBe(true)
    expect(
      normalized.insights.cashflow.incomeCoverage === null ||
      typeof normalized.insights.cashflow.incomeCoverage === 'number',
    ).toBe(true)
    expect(
      normalized.insights.cashflow.stability === null ||
      typeof normalized.insights.cashflow.stability === 'string',
    ).toBe(true)

    expect(typeof normalized.insights.cutoff.currentCutoff).toBe('string')
    expect(normalized.insights.cutoff.currentCutoff).toContain('Synthetic Active Cutoff')

    // Recommendations must have integer/null priority and string[] evidence
    for (const rec of normalized.recommendations) {
      expect(rec.priority === null || Number.isInteger(rec.priority)).toBe(true)
      expect(Array.isArray(rec.evidence)).toBe(true)
      for (const ev of rec.evidence) {
        expect(typeof ev).toBe('string')
      }
    }

    // Raw private notes must never appear in serialized cloud context
    const serialized = JSON.stringify(normalized)
    expect(serialized).not.toContain('Private user salary note')
    expect(serialized).not.toContain('Private expense note')
    expect(serialized).not.toContain('Private savings note')
  })

  it('maps cashflow No Data placeholder zeroes to null while preserving genuine zero, negative, and positive balances (E-2)', () => {
    // 1. No Data cashflow must map placeholder 0s to null
    const noDataNormalized = normalizePromptContextForGateway({
      insightBundle: {
        scope: 'current_cutoff',
        savings: {
          metrics: {
            totalSavings: 0,
            savingsRate: { rate: 0, status: 'No Data' },
          },
        },
        cashflow: {
          metrics: {
            position: 'No Data',
            remainingCash: 0,
            netCashflow: 0,
            spendingPace: { status: 'No Data', dailyRate: 0 },
            incomeCoverage: { status: 'No Data', coveragePercent: 0 },
            savingsCoverage: { status: 'No Data', coveragePercent: 0 },
            stability: { status: 'No Data' },
          },
        },
      },
      recommendationBundle: { recommendations: [] },
      financialSummary: {
        version: '1.0.0',
        scope: 'current_cutoff',
        sections: [],
      },
    })

    expect(noDataNormalized.insights.savings.savingsRate).toBeNull()
    expect(noDataNormalized.insights.cashflow.position).toBe('No Data')
    expect(noDataNormalized.insights.cashflow.remainingCash).toBeNull()
    expect(noDataNormalized.insights.cashflow.netCashflow).toBeNull()
    expect(noDataNormalized.insights.cashflow.incomeCoverage).toBeNull()
    expect(noDataNormalized.insights.cashflow.savingsCoverage).toBeNull()

    // 2. Genuine zero cashflow (Balanced) must remain numeric 0
    const genuineZeroNormalized = normalizePromptContextForGateway({
      insightBundle: {
        scope: 'current_cutoff',
        cashflow: {
          metrics: {
            position: 'Balanced',
            remainingCash: 0,
            netCashflow: 0,
            incomeCoverage: { status: 'Tight', coveragePercent: 100 },
            savingsCoverage: { status: 'Low', coveragePercent: 0 },
            stability: { status: 'Stable' },
          },
        },
      },
      recommendationBundle: { recommendations: [] },
      financialSummary: {
        version: '1.0.0',
        scope: 'current_cutoff',
        sections: [],
      },
    })

    expect(genuineZeroNormalized.insights.cashflow.remainingCash).toBe(0)
    expect(genuineZeroNormalized.insights.cashflow.netCashflow).toBe(0)
    expect(genuineZeroNormalized.insights.cashflow.incomeCoverage).toBe(100)
    expect(genuineZeroNormalized.insights.cashflow.savingsCoverage).toBe(0)

    // 3. Negative and positive balances preserved accurately
    const negativeNormalized = normalizePromptContextForGateway({
      insightBundle: {
        scope: 'current_cutoff',
        cashflow: {
          metrics: {
            position: 'Negative',
            remainingCash: -2400.556,
            netCashflow: -1400.123,
            incomeCoverage: { status: 'Shortfall', coveragePercent: 88.244 },
          },
        },
      },
      recommendationBundle: { recommendations: [] },
      financialSummary: { version: '1.0.0', scope: 'current_cutoff', sections: [] },
    })

    expect(negativeNormalized.insights.cashflow.remainingCash).toBe(-2400.56)
    expect(negativeNormalized.insights.cashflow.netCashflow).toBe(-1400.12)
    expect(negativeNormalized.insights.cashflow.incomeCoverage).toBe(88.24)
  })

  it('preserves authoritative PHP currency metadata explicitly and never relabels PHP figures as USD (E-2)', () => {
    const normalizedDefault = normalizePromptContextForGateway({
      insightBundle: { scope: 'current_cutoff' },
      recommendationBundle: { recommendations: [] },
      financialSummary: {
        version: '1.0.0',
        scope: 'current_cutoff',
        metadata: { summaryId: 's1', language: 'en' },
        sections: [],
      },
    })
    expect(normalizedDefault.financialSummary.metadata.currency).toBe('PHP')

    // Even if summary metadata explicitly says PHP while display preference differs
    const normalizedExplicit = normalizePromptContextForGateway({
      insightBundle: { scope: 'current_cutoff' },
      recommendationBundle: { recommendations: [] },
      financialSummary: {
        version: '1.0.0',
        scope: 'current_cutoff',
        metadata: { summaryId: 's2', language: 'en', currency: 'php' },
        sections: [],
      },
    })
    expect(normalizedExplicit.financialSummary.metadata.currency).toBe('PHP')
  })

  it('preserves priority mapping and stringified recommendation evidence', () => {
    const normalized = normalizePromptContextForGateway({
      insightBundle: { scope: 'current_cutoff' },
      recommendationBundle: {
        recommendations: [
          {
            id: 'rec-1',
            domain: 'expenses',
            priority: 'high',
            evidence: [{ label: 'Food Share', value: '45%' }],
          },
        ],
      },
      financialSummary: {
        version: '1.0.0',
        scope: 'current_cutoff',
        sections: [],
      },
    })

    expect(normalized.recommendations[0].priority).toBe(1)
    expect(normalized.recommendations[0].evidence).toEqual(['Food Share: 45%'])
  })

  it('matches the shared backend cross-stack contract fixture with full deep equality (H-1)', () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url))
    const fixturePath = path.resolve(
      currentDir,
      '../../../../../../services/pesopilot-service/src/test/resources/fixtures/frontend-normalized-context.json',
    )
    const fixtureFromDisk = JSON.parse(fs.readFileSync(fixturePath, 'utf8'))

    // Execute the real normalizePromptContextForGateway(...) pipeline via the shared generator
    const generated = JSON.parse(JSON.stringify(buildCrossStackContractFixtures()))

    // Full deep equality catches any key, nested value, type, currency, timestamp, or null-semantics drift
    expect(generated).toEqual(fixtureFromDisk)

    // Explicit assertions on critical nested contract fields
    expect(generated.richCutoffRequest.context.sourceTimestamps).toEqual({
      insights: '2026-10-18T10:00:00.000Z',
      recommendations: '2026-10-18T10:00:05.000Z',
      summary: '2026-10-18T10:00:10.000Z',
    })
    expect(generated.richCutoffRequest.context.financialSummary.metadata.currency).toBe('PHP')
    expect(generated.richCutoffRequest.context.insights.health).toBeNull()
    expect(generated.richCutoffRequest.context.insights.goals).toBeNull()
    expect(generated.noDataCutoffRequest.context.insights.cashflow.remainingCash).toBeNull()
    expect(generated.noDataCutoffRequest.context.insights.cashflow.netCashflow).toBeNull()
    expect(generated.noDataCutoffRequest.context.insights.income.totalIncome).toBe(0)
  })
})
