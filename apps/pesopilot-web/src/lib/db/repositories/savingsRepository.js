import { eligible } from '@/features/grow/model.js'
import { db } from '../dexie.js'
import { STORE_NAMES } from '../schema.js'
import { createCrudRepository } from './createCrudRepository.js'

const baseRepository = createCrudRepository(STORE_NAMES.savings)

export const savingsRepository = {
  ...baseRepository,
  remove(id) {
    return db.transaction('rw', db.savings, db.allocations, async () => {
      await db.allocations.where('saving').equals(id).delete()
      await baseRepository.remove(id)
    })
  },
  update(id, changes) {
    return db.transaction('rw', db.savings, db.challenges, db.allocations, async () => {
      const link = await db.allocations.where('saving').equals(id).first()
      if (link) {
        const plan = await db.challenges.get(link.challenge)
        const row = { ...await db.savings.get(id), ...changes }
        if (!eligible(row, plan)) throw new Error('Use a valid amount and date within the linked challenge.')
      }
      return baseRepository.update(id, changes)
    })
  },
  findByCutoff(cutoffId) {
    return db.savings.where('cutoffId').equals(cutoffId).toArray()
  },
  findByGoal(goalId) {
    return db.savings.where('goalId').equals(goalId).toArray()
  },
  findByDateRange(startDate, endDate) {
    return db.savings.where('date').between(startDate, endDate, true, true).toArray()
  },
}
