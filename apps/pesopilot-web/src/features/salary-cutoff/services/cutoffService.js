import { expenseRepository } from '@/lib/db/repositories/expenseRepository.js'
import { salaryCutoffRepository } from '@/lib/db/repositories/salaryCutoffRepository.js'

import { calendarEndDate, isIndependentRhythm, localDate } from '@/features/rhythm/services/rhythmModel.js'

import { cutoffSchema } from '../schemas/cutoffSchema.js'
import { generateSalaryCutoffCycle } from './cutoffCycle.js'

function nowIso() {
  return new Date().toISOString()
}

function todayIsoDate() {
  return localDate()
}

function parseIsoDate(value) {
  return new Date(`${value}T00:00:00.000Z`)
}

function formatIsoDate(date) {
  return date.toISOString().slice(0, 10)
}

function addDays(date, days) {
  const nextDate = new Date(date)
  nextDate.setUTCDate(nextDate.getUTCDate() + days)
  return nextDate
}

function sortCutoffs(cutoffs) {
  return [...cutoffs].sort((firstCutoff, secondCutoff) => {
    if (firstCutoff.startDate === secondCutoff.startDate) {
      return (secondCutoff.id ?? 0) - (firstCutoff.id ?? 0)
    }

    return secondCutoff.startDate.localeCompare(firstCutoff.startDate)
  })
}

function rangesOverlap(firstRange, secondRange) {
  return (
    firstRange.startDate <= secondRange.endDate &&
    firstRange.endDate >= secondRange.startDate
  )
}

function normalizeCutoffPayload(payload, existingCutoff = null) {
  const parsedCutoff = cutoffSchema.parse(payload)
  const timestamp = nowIso()
  const referenceDate =
    parsedCutoff.type === 'custom'
      ? parsedCutoff.startDate
      : parsedCutoff.referenceDate ?? existingCutoff?.startDate ?? todayIsoDate()
  const generatedCycle =
    parsedCutoff.type === 'custom'
      ? {
          startDate: parsedCutoff.startDate,
          endDate: parsedCutoff.endDate,
        }
      : generateSalaryCutoffCycle({
          payday1: parsedCutoff.payday1,
          payday2: parsedCutoff.payday2,
          referenceDate,
          type: parsedCutoff.type,
        })

  return {
    ...(parsedCutoff.rhythmMode ? {
      rhythmMode: parsedCutoff.rhythmMode,
      ...(parsedCutoff.rhythmCadence ? { rhythmCadence: parsedCutoff.rhythmCadence } : {}),
    } : {}),
    name: parsedCutoff.name,
    type: parsedCutoff.type,
    payday1: parsedCutoff.type === 'custom' ? null : parsedCutoff.payday1,
    payday2: parsedCutoff.type === 'semi_monthly' ? parsedCutoff.payday2 : null,
    startDate: generatedCycle.startDate,
    endDate: generatedCycle.endDate,
    expectedIncome: parsedCutoff.expectedIncome,
    status: parsedCutoff.status,
    createdAt: existingCutoff?.createdAt ?? timestamp,
    updatedAt: timestamp,
  }
}

async function ensureNoDateOverlap(cutoff, ignoredId = null) {
  const existingCutoffs = await salaryCutoffRepository.findAll()
  const overlappingCutoff = existingCutoffs.find(
    (existingCutoff) =>
      existingCutoff.id !== ignoredId && rangesOverlap(cutoff, existingCutoff),
  )

  if (overlappingCutoff) {
    throw new Error('Cutoff dates overlap an existing cutoff')
  }
}

async function deactivateOtherActiveCutoffs(activeCutoffId = null) {
  const cutoffs = await salaryCutoffRepository.findAll()
  const activeCutoffs = cutoffs.filter(
    (cutoff) => cutoff.id !== activeCutoffId && cutoff.status === 'active',
  )

  await Promise.all(
    activeCutoffs.map((cutoff) =>
      salaryCutoffRepository.update(cutoff.id, {
        status: 'planned',
        updatedAt: nowIso(),
      }),
    ),
  )
}

function buildNextCutoffPayload(cutoff) {
  if (cutoff.rhythmMode === 'calendar') {
    const startDate = formatIsoDate(addDays(parseIsoDate(cutoff.endDate), 1))
    return {
      type: 'custom', rhythmMode: 'calendar', rhythmCadence: cutoff.rhythmCadence,
      name: 'Calendar rhythm · ' + startDate, startDate,
      endDate: calendarEndDate(startDate, cutoff.rhythmCadence),
      status: 'planned', expectedIncome: 0,
    }
  }
  if (!['monthly', 'semi_monthly'].includes(cutoff.type)) {
    throw new Error('Only Monthly and Semi-monthly cutoffs can generate a next cutoff')
  }

  if (!cutoff.endDate || !cutoff.payday1) {
    throw new Error('This cutoff is missing payday details required to generate the next cutoff')
  }

  if (cutoff.type === 'semi_monthly' && !cutoff.payday2) {
    throw new Error('Semi-monthly cutoffs require Payday 1 and Payday 2 to generate the next cutoff')
  }

  const referenceDate = formatIsoDate(addDays(parseIsoDate(cutoff.endDate), 1))
  const nextCycle = generateSalaryCutoffCycle({
    payday1: cutoff.payday1,
    payday2: cutoff.payday2,
    referenceDate,
    type: cutoff.type,
  })

  return {
    expectedIncome: cutoff.expectedIncome,
    name: `${cutoff.name} Next (${nextCycle.startDate})`,
    payday1: cutoff.payday1,
    payday2: cutoff.payday2,
    referenceDate,
    status: 'planned',
    type: cutoff.type,
  }
}

function findCurrentCutoffFromList(cutoffs, date = todayIsoDate()) {
  const activeCutoffs = sortCutoffs(
    cutoffs.filter(
      (cutoff) =>
        cutoff.status === 'active' &&
        cutoff.startDate <= date &&
        cutoff.endDate >= date,
    ),
  )

  if (activeCutoffs.length > 0) {
    return activeCutoffs[0]
  }

  const matchingCutoffs = sortCutoffs(
    cutoffs.filter(
      (cutoff) =>
        cutoff.status !== 'closed' &&
        cutoff.startDate <= date &&
        cutoff.endDate >= date,
    ),
  )

  return matchingCutoffs[0] ?? null
}

async function syncCutoffLifecycle(date = todayIsoDate()) {
  const timestamp = nowIso()
  const cutoffs = await salaryCutoffRepository.findAll()
  let changed = false

  await Promise.all(
    cutoffs.map((cutoff) => {
      if (cutoff.status !== 'closed' && cutoff.endDate < date) {
        changed = true
        return salaryCutoffRepository.update(cutoff.id, {
          status: 'closed',
          updatedAt: timestamp,
        })
      }

      if (cutoff.status === 'active' && cutoff.startDate > date) {
        changed = true
        return salaryCutoffRepository.update(cutoff.id, {
          status: 'planned',
          updatedAt: timestamp,
        })
      }

      return Promise.resolve()
    }),
  )

  let refreshedCutoffs = await salaryCutoffRepository.findAll()
  const activeCurrentCutoff = findCurrentCutoffFromList(
    refreshedCutoffs.filter((cutoff) => cutoff.status === 'active'),
    date,
  )

  if (activeCurrentCutoff) {
    const extraActiveCutoffs = refreshedCutoffs.filter(
      (cutoff) =>
        cutoff.status === 'active' &&
        cutoff.id !== activeCurrentCutoff.id,
    )

    await Promise.all(
      extraActiveCutoffs.map((cutoff) => {
        changed = true
        return salaryCutoffRepository.update(cutoff.id, {
          status: 'planned',
          updatedAt: timestamp,
        })
      }),
    )

    refreshedCutoffs = await salaryCutoffRepository.findAll()

    return {
      changed,
      currentCutoff: activeCurrentCutoff,
      cutoffs: sortCutoffs(refreshedCutoffs),
    }
  }

  const plannedCurrentCutoff = sortCutoffs(
    refreshedCutoffs.filter(
      (cutoff) =>
        cutoff.status === 'planned' &&
        cutoff.startDate <= date &&
        cutoff.endDate >= date,
    ),
  )[0]

  if (plannedCurrentCutoff) {
    changed = true
    await salaryCutoffRepository.update(plannedCurrentCutoff.id, {
      status: 'active',
      updatedAt: timestamp,
    })
    refreshedCutoffs = await salaryCutoffRepository.findAll()

    return {
      changed,
      currentCutoff: await salaryCutoffRepository.findById(plannedCurrentCutoff.id),
      cutoffs: sortCutoffs(refreshedCutoffs),
    }
  }

  return {
    changed,
    currentCutoff: null,
    cutoffs: sortCutoffs(refreshedCutoffs),
  }
}

export const cutoffService = {
  async loadCutoffs() {
    const result = await syncCutoffLifecycle()

    return {
      cutoffs: result.cutoffs,
      currentCutoff: result.currentCutoff,
    }
  },

  async createCutoff(payload) {
    const cutoff = normalizeCutoffPayload(payload)
    await ensureNoDateOverlap(cutoff)

    if (cutoff.status === 'active') {
      await deactivateOtherActiveCutoffs()
    }

    const id = await salaryCutoffRepository.create(cutoff)
    return salaryCutoffRepository.findById(id)
  },

  async updateCutoff(id, payload) {
    const existingCutoff = await salaryCutoffRepository.findById(id)

    if (!existingCutoff) {
      throw new Error('Salary cutoff not found')
    }

    if (isIndependentRhythm(existingCutoff)) {
      throw new Error('Keep this period intact. Choose a new rhythm for your next period.')
    }
    const cutoff = normalizeCutoffPayload(payload, existingCutoff)
    await ensureNoDateOverlap(cutoff, id)

    if (cutoff.status === 'active') {
      await deactivateOtherActiveCutoffs(id)
    }

    await salaryCutoffRepository.update(id, cutoff)
    return salaryCutoffRepository.findById(id)
  },

  async deleteCutoff(id) {
    await salaryCutoffRepository.remove(id)
  },

  async markCutoffActive(id) {
    const cutoff = await salaryCutoffRepository.findById(id)

    if (!cutoff) {
      throw new Error('Salary cutoff not found')
    }

    await deactivateOtherActiveCutoffs(id)
    await salaryCutoffRepository.update(id, {
      status: 'active',
      updatedAt: nowIso(),
    })

    return salaryCutoffRepository.findById(id)
  },

  async closeCutoff(id) {
    const cutoff = await salaryCutoffRepository.findById(id)

    if (!cutoff) {
      throw new Error('Salary cutoff not found')
    }

    await salaryCutoffRepository.update(id, {
      status: 'closed',
      updatedAt: nowIso(),
    })

    return salaryCutoffRepository.findById(id)
  },

  async createNextCutoff(id) {
    const cutoff = await salaryCutoffRepository.findById(id)

    if (!cutoff) {
      throw new Error('Salary cutoff not found')
    }

    return this.createCutoff(buildNextCutoffPayload(cutoff))
  },

  // Read-only lookup for reactive views. Lifecycle synchronization is a separate
  // operation because Dexie live queries must not write to the database.
  async readCurrentCutoff(date = todayIsoDate()) {
    return findCurrentCutoffFromList(await salaryCutoffRepository.findAll(), date)
  },

  async findCurrentCutoff(date = todayIsoDate()) {
    return (await syncCutoffLifecycle(date)).currentCutoff
  },

  async syncCutoffLifecycle(date = todayIsoDate()) {
    return syncCutoffLifecycle(date)
  },

  async assignExpensesToCutoff(cutoffId) {
    const cutoff = await salaryCutoffRepository.findById(cutoffId)

    if (!cutoff) {
      throw new Error('Salary cutoff not found')
    }

    const matchingExpenses = await expenseRepository.findByDateRange(
      cutoff.startDate,
      cutoff.endDate,
    )
    const unassignedExpenses = matchingExpenses.filter((expense) => !expense.cutoffId)
    const timestamp = nowIso()

    await Promise.all(
      unassignedExpenses.map((expense) =>
        expenseRepository.update(expense.id, {
          cutoffId,
          updatedAt: timestamp,
        }),
      ),
    )

    return unassignedExpenses.length
  },
}

export const cutoffServiceInternals = {
  buildNextCutoffPayload,
  findCurrentCutoffFromList,
  syncCutoffLifecycle,
}
