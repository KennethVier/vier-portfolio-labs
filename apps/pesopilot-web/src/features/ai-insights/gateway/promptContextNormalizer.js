import { CONTEXT_VERSION, selectPromptContext } from '../prompt/contextSelector.js'

const PRIORITY_MAP = Object.freeze({
  critical: 1,
  high: 1,
  medium: 2,
  moderate: 2,
  low: 3,
  info: 4,
})

const NO_DATA_TOKENS = new Set(['no data', 'insufficient data', 'unavailable', 'none', ''])

function roundMoney(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null
  }
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function toFiniteInteger(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null
  }
  return Math.trunc(value)
}

function toTrimmedString(value, maxLength = 300) {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.replace(/\s+/g, ' ').trim()
  if (!trimmed) {
    return null
  }
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed
}

function isNoDataString(value) {
  if (typeof value !== 'string') {
    return false
  }
  return NO_DATA_TOKENS.has(value.trim().toLowerCase())
}

function normalizeStatusObject(value) {
  if (typeof value === 'string') {
    return toTrimmedString(value, 120)
  }
  if (value && typeof value === 'object') {
    const status = toTrimmedString(value.status, 80)
    if (status) {
      return status
    }
    const direction = toTrimmedString(value.direction, 80)
    if (direction) {
      return direction
    }
  }
  return null
}

function normalizeComparisonObject(value) {
  if (typeof value === 'string') {
    return toTrimmedString(value, 200)
  }
  if (!value || typeof value !== 'object') {
    return null
  }

  const direction = toTrimmedString(value.direction, 60)
  if (!direction) {
    return null
  }
  if (isNoDataString(direction)) {
    return 'No Data'
  }

  const pct = roundMoney(value.percentageChange)
  const diff = roundMoney(value.difference)

  if (pct !== null && diff !== null) {
    const sign = diff > 0 ? '+' : ''
    return `${direction} (${sign}${diff}, ${pct}%)`
  }
  if (pct !== null) {
    return `${direction} (${pct}%)`
  }
  return direction
}

function normalizeMultiFieldComparison(value) {
  if (typeof value === 'string') {
    return toTrimmedString(value, 300)
  }
  if (!value || typeof value !== 'object') {
    return null
  }

  const fields = ['income', 'expenses', 'savings', 'remainingCash']
  const parts = []
  for (const field of fields) {
    const summary = normalizeComparisonObject(value[field])
    if (summary && !isNoDataString(summary)) {
      parts.push(`${field}: ${summary}`)
    }
  }

  if (parts.length === 0) {
    return null
  }
  return toTrimmedString(parts.join('; '), 300)
}

function normalizeIncome(income) {
  if (!income || typeof income !== 'object') {
    return null
  }

  let missingIncome = null
  if (typeof income.missingIncome === 'boolean') {
    missingIncome = income.missingIncome
  } else if (income.missingIncome && typeof income.missingIncome === 'object') {
    if (typeof income.missingIncome.missing === 'boolean') {
      missingIncome = income.missingIncome.missing
    }
  }

  return {
    totalIncome: roundMoney(income.totalIncome),
    incomeCount: toFiniteInteger(income.incomeCount),
    averageIncome: roundMoney(income.averageIncome),
    trend: normalizeComparisonObject(income.trend),
    previousCutoffComparison: normalizeComparisonObject(income.previousCutoffComparison),
    missingIncome,
    stability: normalizeStatusObject(income.stability),
  }
}

function normalizeExpenses(expenses) {
  if (!expenses || typeof expenses !== 'object') {
    return null
  }

  let topSpendingCategory = null
  if (typeof expenses.topSpendingCategory === 'string') {
    topSpendingCategory = toTrimmedString(expenses.topSpendingCategory, 120)
  } else if (expenses.topSpendingCategory && typeof expenses.topSpendingCategory === 'object') {
    const name = toTrimmedString(
      expenses.topSpendingCategory.categoryName ?? expenses.topSpendingCategory.name,
      80,
    )
    const pct = roundMoney(expenses.topSpendingCategory.percentage)
    if (name && pct !== null) {
      topSpendingCategory = `${name} (${pct}%)`
    } else if (name) {
      topSpendingCategory = name
    }
  }

  const extractDeltaAmount = (val) => {
    if (typeof val === 'number') return roundMoney(val)
    if (val && typeof val === 'object') return roundMoney(val.amount)
    return null
  }

  return {
    totalExpenses: roundMoney(expenses.totalExpenses),
    expenseCount: toFiniteInteger(expenses.expenseCount),
    dailySpendingRate: roundMoney(expenses.dailySpendingRate),
    currentPeriodDays: toFiniteInteger(expenses.currentPeriodDays),
    topSpendingCategory,
    trend: normalizeComparisonObject(expenses.trend),
    increase: extractDeltaAmount(expenses.increase),
    decrease: extractDeltaAmount(expenses.decrease),
  }
}

function normalizeSavings(savings) {
  if (!savings || typeof savings !== 'object') {
    return null
  }

  let savingsRate = null
  if (typeof savings.savingsRate === 'number') {
    savingsRate = roundMoney(savings.savingsRate)
  } else if (savings.savingsRate && typeof savings.savingsRate === 'object') {
    if (!isNoDataString(savings.savingsRate.status)) {
      savingsRate = roundMoney(savings.savingsRate.rate)
    }
  }

  let contributionFrequency = null
  if (typeof savings.contributionFrequency === 'string') {
    contributionFrequency = toTrimmedString(savings.contributionFrequency, 120)
  } else if (
    savings.contributionFrequency &&
    typeof savings.contributionFrequency === 'object'
  ) {
    const count = toFiniteInteger(savings.contributionFrequency.contributionCount)
    const perWeek = roundMoney(savings.contributionFrequency.contributionsPerWeek)
    if (count !== null && perWeek !== null) {
      contributionFrequency = `${count} contribution(s), ${perWeek}/week`
    } else if (count !== null) {
      contributionFrequency = `${count} contribution(s)`
    }
  }

  return {
    totalSavings: roundMoney(savings.totalSavings),
    savingsCount: toFiniteInteger(savings.savingsCount),
    averageContribution: roundMoney(savings.averageContribution),
    savingsRate,
    trend: normalizeComparisonObject(savings.trend),
    previousCutoffComparison: normalizeComparisonObject(savings.previousCutoffComparison),
    contributionFrequency,
    consistency: normalizeStatusObject(savings.consistency),
  }
}

function normalizeCashflow(cashflow) {
  if (!cashflow || typeof cashflow !== 'object') {
    return null
  }

  const position = toTrimmedString(cashflow.position, 60)
  const hasNoCashflowData = isNoDataString(position)

  let spendingPace = null
  if (typeof cashflow.spendingPace === 'string') {
    spendingPace = toTrimmedString(cashflow.spendingPace, 120)
  } else if (cashflow.spendingPace && typeof cashflow.spendingPace === 'object') {
    const status = toTrimmedString(cashflow.spendingPace.status, 60)
    const dailyRate = roundMoney(cashflow.spendingPace.dailySpendingRate)
    if (status && !isNoDataString(status) && dailyRate !== null) {
      spendingPace = `${status} (${dailyRate}/day)`
    } else if (status) {
      spendingPace = status
    }
  }

  const normalizeCoverage = (val) => {
    if (typeof val === 'number') return roundMoney(val)
    if (val && typeof val === 'object') {
      if (isNoDataString(val.status)) return null
      return roundMoney(val.coveragePercent)
    }
    return null
  }

  // E-2: Preserve unavailable cashflow metrics as null rather than emitting placeholder zeroes
  // from createEmptyCashflowMetrics(). Genuine zero balances (position === 'Balanced') remain 0.
  return {
    remainingCash: hasNoCashflowData ? null : roundMoney(cashflow.remainingCash),
    netCashflow: hasNoCashflowData ? null : roundMoney(cashflow.netCashflow),
    position,
    spendingPace,
    incomeCoverage: hasNoCashflowData ? null : normalizeCoverage(cashflow.incomeCoverage),
    savingsCoverage: hasNoCashflowData ? null : normalizeCoverage(cashflow.savingsCoverage),
    stability: normalizeStatusObject(cashflow.stability),
  }
}

function normalizeCutoff(cutoff) {
  if (!cutoff || typeof cutoff !== 'object') {
    return null
  }

  let currentCutoff = null
  if (typeof cutoff.currentCutoff === 'string') {
    currentCutoff = toTrimmedString(cutoff.currentCutoff, 160)
  } else if (cutoff.currentCutoff && typeof cutoff.currentCutoff === 'object') {
    const label = toTrimmedString(
      cutoff.currentCutoff.cutoffName ?? cutoff.currentCutoff.name,
      80,
    )
    const start = toTrimmedString(cutoff.currentCutoff.startDate, 20)
    const end = toTrimmedString(cutoff.currentCutoff.endDate, 20)
    if (label && start && end) {
      currentCutoff = `${label} (${start} to ${end})`
    } else if (start && end) {
      currentCutoff = `${start} to ${end}`
    } else if (label) {
      currentCutoff = label
    }
  }

  let trend = null
  if (typeof cutoff.trend === 'string') {
    trend = toTrimmedString(cutoff.trend, 120)
  } else if (cutoff.trend && typeof cutoff.trend === 'object') {
    const direction = toTrimmedString(cutoff.trend.direction, 60)
    const basis = toTrimmedString(cutoff.trend.basis, 40)
    if (direction && !isNoDataString(direction) && basis) {
      trend = `${direction} (${basis})`
    } else if (direction) {
      trend = direction
    }
  }

  return {
    currentCutoff,
    previousCutoffComparison: normalizeMultiFieldComparison(cutoff.previousCutoffComparison),
    averageComparison: normalizeMultiFieldComparison(cutoff.averageComparison),
    trend,
  }
}

function normalizePriority(priority) {
  if (typeof priority === 'number' && Number.isFinite(priority)) {
    return Math.trunc(priority)
  }
  if (typeof priority === 'string') {
    const mapped = PRIORITY_MAP[priority.trim().toLowerCase()]
    return mapped ?? null
  }
  return null
}

function normalizeEvidenceItem(item) {
  if (typeof item === 'string') {
    return toTrimmedString(item, 240)
  }
  if (!item || typeof item !== 'object') {
    return null
  }
  const label = toTrimmedString(item.label, 80)
  const rawValue = item.value
  const valueStr =
    typeof rawValue === 'number' && Number.isFinite(rawValue)
      ? String(roundMoney(rawValue))
      : typeof rawValue === 'string'
        ? toTrimmedString(rawValue, 80)
        : typeof rawValue === 'boolean'
          ? String(rawValue)
          : null
  const desc = toTrimmedString(item.description, 120)

  if (label && valueStr) {
    return desc ? `${label}: ${valueStr} (${desc})` : `${label}: ${valueStr}`
  }
  if (label) {
    return desc ? `${label} (${desc})` : label
  }
  return desc
}

function normalizeRecommendations(recommendations) {
  if (!Array.isArray(recommendations)) {
    return []
  }

  return recommendations
    .filter((rec) => rec && typeof rec === 'object')
    .map((rec) => ({
      id: toTrimmedString(rec.id, 100),
      domain: toTrimmedString(rec.domain, 40),
      actionKey: toTrimmedString(rec.actionKey, 80),
      title: toTrimmedString(rec.title, 160),
      explanation: toTrimmedString(rec.explanation ?? rec.description, 320),
      severity: toTrimmedString(rec.severity, 40),
      priority: normalizePriority(rec.priority),
      rank: toFiniteInteger(rec.rank),
      evidence: Array.isArray(rec.evidence)
        ? rec.evidence.map(normalizeEvidenceItem).filter(Boolean)
        : [],
      sourceRuleIds: Array.isArray(rec.sourceRuleIds)
        ? rec.sourceRuleIds.map((id) => toTrimmedString(id, 100)).filter(Boolean)
        : [],
    }))
}

const AUTHORITATIVE_DEFAULT_CURRENCY = 'PHP'

function normalizeCurrencyCode(rawCurrency) {
  if (typeof rawCurrency !== 'string') {
    return AUTHORITATIVE_DEFAULT_CURRENCY
  }
  const trimmed = rawCurrency.trim().toUpperCase()
  return /^[A-Z]{3}$/.test(trimmed) ? trimmed : AUTHORITATIVE_DEFAULT_CURRENCY
}

function normalizeFinancialSummary(summary) {
  const safe = summary && typeof summary === 'object' ? summary : {}
  const meta = safe.metadata && typeof safe.metadata === 'object' ? safe.metadata : {}

  // E-2: Preserve authoritative currency of the financial records (PHP by default in PesoPilot v1.0).
  // Never relabel PHP-denominated deterministic balances as USD based on a display preference.
  const currency = normalizeCurrencyCode(meta.currency)

  return {
    version: toTrimmedString(safe.version, 20) ?? CONTEXT_VERSION,
    scope: toTrimmedString(safe.scope, 40) ?? 'current_cutoff',
    generatedAt: toTrimmedString(safe.generatedAt, 60),
    metadata: {
      summaryId: toTrimmedString(meta.summaryId, 100) ?? '',
      summaryType: toTrimmedString(meta.summaryType, 40) ?? '',
      engineVersion: toTrimmedString(meta.engineVersion, 20) ?? '',
      narrativeVersion: toTrimmedString(meta.narrativeVersion, 20) ?? '',
      templateVersion: toTrimmedString(meta.templateVersion, 20) ?? '',
      language: toTrimmedString(meta.language, 20) ?? 'en',
      currency,
    },
    state: toTrimmedString(safe.state, 40),
    sections: Array.isArray(safe.sections)
      ? safe.sections
        .filter((sec) => sec && typeof sec === 'object')
        .map((sec) => ({
          type: toTrimmedString(sec.type, 40) ?? '',
          title: toTrimmedString(sec.title, 120) ?? '',
          paragraphs: Array.isArray(sec.paragraphs)
            ? sec.paragraphs
              .filter((p) => p && typeof p === 'object')
              .map((p) => ({
                key: toTrimmedString(p.key, 80) ?? '',
                text: toTrimmedString(p.text, 600) ?? '',
                horizon: toTrimmedString(p.horizon, 40) ?? '',
                relatedInsights: Array.isArray(p.relatedInsights)
                  ? p.relatedInsights.map((v) => toTrimmedString(v, 60)).filter(Boolean)
                  : [],
                relatedRecommendations: Array.isArray(p.relatedRecommendations)
                  ? p.relatedRecommendations.map((v) => toTrimmedString(v, 80)).filter(Boolean)
                  : [],
              }))
            : [],
        }))
      : [],
  }
}

export function normalizePromptContextForGateway({
  insightBundle,
  recommendationBundle,
  financialSummary,
} = {}) {
  if (!insightBundle || typeof insightBundle !== 'object') {
    throw new Error('normalizePromptContextForGateway requires a valid insightBundle object.')
  }
  if (!financialSummary || typeof financialSummary !== 'object') {
    throw new Error('normalizePromptContextForGateway requires a valid financialSummary object.')
  }

  const recBundle =
    recommendationBundle && typeof recommendationBundle === 'object'
      ? recommendationBundle
      : {
        recommendations: Array.isArray(insightBundle.recommendations)
          ? insightBundle.recommendations
          : [],
      }

  // Reuse audited Phase 11B contextSelector for strict MVP v1 boundary exclusion
  // (strips Phase 14+ goals and Phase 16+ health provenance without mutating inputs).
  // Intentionally pass null for conversationContext and memoryContext to minimize cloud data egress.
  const selected = selectPromptContext({
    insightBundle,
    recommendationBundle: recBundle,
    financialSummary,
    conversationContext: null,
    memoryContext: null,
  })

  const normalized = {
    version: CONTEXT_VERSION,
    scope: toTrimmedString(selected.scope, 40) ?? 'current_cutoff',
    sourceTimestamps: {
      insights: toTrimmedString(selected.sourceTimestamps?.insights, 60),
      recommendations: toTrimmedString(selected.sourceTimestamps?.recommendations, 60),
      summary: toTrimmedString(selected.sourceTimestamps?.summary, 60),
    },
    financialSummary: normalizeFinancialSummary(selected.financialSummary),
    recommendations: normalizeRecommendations(selected.recommendations),
    insights: {
      health: null,
      income: normalizeIncome(selected.insights?.income),
      expenses: normalizeExpenses(selected.insights?.expenses),
      savings: normalizeSavings(selected.insights?.savings),
      goals: null,
      cashflow: normalizeCashflow(selected.insights?.cashflow),
      cutoff: normalizeCutoff(selected.insights?.cutoff),
    },
    conversationContext: null,
    memoryContext: null,
  }

  return Object.freeze(normalized)
}
