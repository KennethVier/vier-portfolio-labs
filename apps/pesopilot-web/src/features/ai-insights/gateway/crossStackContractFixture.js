import { normalizePromptContextForGateway } from './promptContextNormalizer.js'

/**
 * Deterministic synthetic inputs for generating and verifying the shared cross-stack
 * contract fixture (`services/pesopilot-service/src/test/resources/fixtures/frontend-normalized-context.json`).
 *
 * Always invokes the real `normalizePromptContextForGateway(...)` execution path.
 */
export function buildCrossStackContractFixtures() {
  const richInsightBundle = {
    scope: 'current_cutoff',
    generatedAt: '2026-10-18T10:00:00.000Z',
    income: {
      metrics: {
        totalIncome: 25000.456,
        incomeCount: 1,
        averageIncome: 25000.456,
        trend: { direction: 'No Data' },
        previousCutoffComparison: { direction: 'No Data' },
        missingIncome: { missing: false },
        stability: { status: 'Insufficient History' },
      },
    },
    expenses: {
      metrics: {
        totalExpenses: 6400.123,
        expenseCount: 1,
        dailySpendingRate: 1066.687,
        currentPeriodDays: 15,
        topSpendingCategory: { categoryName: 'Food', percentage: 100 },
        trend: { direction: 'No Data' },
        increase: null,
        decrease: null,
      },
    },
    savings: {
      metrics: {
        totalSavings: 5000,
        savingsCount: 1,
        averageContribution: 5000,
        savingsRate: { rate: 20, status: 'Strong' },
        trend: { direction: 'No Data' },
        previousCutoffComparison: { direction: 'No Data' },
        contributionFrequency: { contributionCount: 1, contributionsPerWeek: 0.47 },
        consistency: { status: 'Insufficient History' },
      },
    },
    cashflow: {
      metrics: {
        remainingCash: 13600.34,
        netCashflow: 18600.34,
        position: 'Positive',
        spendingPace: { status: 'On Pace', dailySpendingRate: 1066.69 },
        incomeCoverage: { status: 'Strong', coveragePercent: 219.3 },
        savingsCoverage: { status: 'Strong', coveragePercent: 372.01 },
        stability: { status: 'Stable' },
      },
    },
    cutoff: {
      metrics: {
        currentCutoff: {
          cutoffName: 'Synthetic Active Cutoff',
          startDate: '2026-10-01',
          endDate: '2026-10-15',
        },
        previousCutoffComparison: null,
        averageComparison: null,
        trend: null,
      },
    },
    // Prohibited MVP v1 domains intentionally present on input to prove normalizer strips them
    health: { score: 88, label: 'healthy' },
    goals: { totalGoals: 2, totalTargetAmount: 100000 },
  }

  const richRecommendationBundle = {
    generatedAt: '2026-10-18T10:00:05.000Z',
    recommendations: [
      {
        id: 'rec-maintain-savings',
        domain: 'savings',
        actionKey: 'maintain_savings',
        title: 'Maintain Emergency Reserve',
        explanation: 'Savings rate is 20% of recorded cutoff income.',
        severity: 'positive',
        priority: 'high',
        rank: 1,
        evidence: [
          { label: 'Savings Rate', value: '20%' },
          { label: 'Total Savings', value: '₱5,000.00' },
        ],
        sourceRuleIds: ['rule-savings-rate'],
      },
    ],
  }

  const richFinancialSummary = {
    version: '1.0.0',
    scope: 'current_cutoff',
    generatedAt: '2026-10-18T10:00:10.000Z',
    metadata: {
      summaryId: 'summary-cutoff-2026-10-a',
      summaryType: 'cutoff',
      engineVersion: '1.0.0',
      narrativeVersion: '1.0.0',
      templateVersion: '1.0.0',
      language: 'en',
      currency: 'PHP',
    },
    state: 'ready',
    sections: [
      {
        type: 'overview',
        title: 'Current Cutoff Summary',
        paragraphs: [
          {
            key: 'position_cashflow',
            text: 'You have ₱13,600.34 remaining for this cutoff after ₱6,400.12 in expenses and ₱5,000.00 in savings.',
            horizon: 'current',
            relatedInsights: ['cashflow', 'savings'],
            relatedRecommendations: ['rec-maintain-savings'],
          },
        ],
      },
    ],
  }

  const noDataInsightBundle = {
    scope: 'current_cutoff',
    generatedAt: '2026-10-18T11:00:00.000Z',
    income: {
      metrics: {
        totalIncome: 0,
        incomeCount: 0,
        averageIncome: 0,
        trend: { direction: 'No Data' },
        previousCutoffComparison: { direction: 'No Data' },
        missingIncome: { missing: true },
        stability: { status: 'No Data' },
      },
    },
    expenses: {
      metrics: {
        totalExpenses: 0,
        expenseCount: 0,
        dailySpendingRate: 0,
        currentPeriodDays: 15,
        topSpendingCategory: null,
        trend: { direction: 'No Data' },
        increase: null,
        decrease: null,
      },
    },
    savings: {
      metrics: {
        totalSavings: 0,
        savingsCount: 0,
        averageContribution: 0,
        savingsRate: { rate: 0, status: 'No Data' },
        trend: { direction: 'No Data' },
        previousCutoffComparison: { direction: 'No Data' },
        contributionFrequency: { contributionCount: 0, contributionsPerWeek: 0 },
        consistency: { status: 'No Data' },
      },
    },
    cashflow: {
      metrics: {
        remainingCash: 0,
        netCashflow: 0,
        position: 'No Data',
        spendingPace: { status: 'No Data', dailySpendingRate: 0 },
        incomeCoverage: { status: 'No Data', coveragePercent: 0 },
        savingsCoverage: { status: 'No Data', coveragePercent: 0 },
        stability: { status: 'No Data' },
      },
    },
    cutoff: {
      metrics: {
        currentCutoff: {
          cutoffName: 'Synthetic Empty Cutoff',
          startDate: '2026-10-01',
          endDate: '2026-10-15',
        },
        previousCutoffComparison: null,
        averageComparison: null,
        trend: null,
      },
    },
  }

  const noDataRecommendationBundle = {
    generatedAt: '2026-10-18T11:00:05.000Z',
    recommendations: [],
  }

  const noDataFinancialSummary = {
    version: '1.0.0',
    scope: 'current_cutoff',
    generatedAt: '2026-10-18T11:00:10.000Z',
    metadata: {
      summaryId: 'summary-cutoff-empty',
      summaryType: 'cutoff',
      engineVersion: '1.0.0',
      narrativeVersion: '1.0.0',
      templateVersion: '1.0.0',
      language: 'en',
      currency: 'PHP',
    },
    state: 'partial',
    sections: [
      {
        type: 'overview',
        title: 'Limited Cutoff Data',
        paragraphs: [
          {
            key: 'p1',
            text: 'Cashflow metrics are unavailable until cutoff income and expenses are recorded.',
            horizon: 'current',
            relatedInsights: ['cashflow'],
            relatedRecommendations: [],
          },
        ],
      },
    ],
  }

  return {
    richCutoffRequest: {
      context: normalizePromptContextForGateway({
        insightBundle: richInsightBundle,
        recommendationBundle: richRecommendationBundle,
        financialSummary: richFinancialSummary,
      }),
    },
    noDataCutoffRequest: {
      context: normalizePromptContextForGateway({
        insightBundle: noDataInsightBundle,
        recommendationBundle: noDataRecommendationBundle,
        financialSummary: noDataFinancialSummary,
      }),
    },
  }
}
