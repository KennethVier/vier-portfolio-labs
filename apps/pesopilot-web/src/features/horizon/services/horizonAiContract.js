export const HORIZON_SIGNAL_VERSION = '1.0.0'
const coverage = ['shortfall', 'zero_room', 'positive_room']
const optional = ['due_bills', 'overdue_bills', 'protected_money', 'expected_income', 'receipt_review', 'later_bills', 'low_daily_room']
export const horizonAiEnabled = () => import.meta.env.VITE_HORIZON_AI_ENABLED === 'true'

export function validTopics(topics) {
  return Array.isArray(topics) && topics.length >= 1 && topics.length <= 8
    && new Set(topics).size === topics.length
    && Array.from(topics).every(t => typeof t === 'string' && [...coverage, ...optional].includes(t))
    && coverage.includes(topics[0]) && topics.filter(t => coverage.includes(t)).length === 1
    && (!topics.includes('overdue_bills') || topics.includes('due_bills'))
    && (!topics.includes('low_daily_room') || topics.includes('positive_room'))
}

export function validHorizonContext(context) {
  return Boolean(context && typeof context === 'object' && !Array.isArray(context)
    && Object.keys(context).length === 2 && Object.hasOwn(context, 'version') && Object.hasOwn(context, 'topics')
    && context.version === HORIZON_SIGNAL_VERSION && validTopics(context.topics))
}
