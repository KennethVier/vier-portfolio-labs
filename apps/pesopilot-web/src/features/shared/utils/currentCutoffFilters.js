import { isIndependentRhythm, localDate, isIsoDate } from '@/features/rhythm/services/rhythmModel.js'

export function isCurrentCutoffRecord(record, currentCutoff) {
  if (isIndependentRhythm(currentCutoff)) {
    return isIsoDate(record?.date) && record.date >= currentCutoff.startDate && record.date <= currentCutoff.endDate && record.date <= localDate()
  }
  return Boolean(
    currentCutoff?.id &&
      record?.cutoffId &&
      String(record.cutoffId) === String(currentCutoff.id),
  )
}

export function filterRecordsByCurrentCutoff(records = [], currentCutoff = null) {
  return records.filter((record) => isCurrentCutoffRecord(record, currentCutoff))
}
