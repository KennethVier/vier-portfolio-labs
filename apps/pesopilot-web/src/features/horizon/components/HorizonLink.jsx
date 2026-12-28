import { useEffect, useState } from 'react'
import { liveQuery } from 'dexie'
import { localDate } from '@/features/rhythm/services/rhythmModel.js'
import { horizonService } from '../services/horizonService.js'
import { scheduleReminders } from '../services/recurrenceModel.js'
import { Link } from 'react-router-dom'

export function HorizonLink() {
  const [today, setToday] = useState(localDate)
  const [reminders, setReminders] = useState(null)
  useEffect(() => {
    const refresh = () => setToday(localDate())
    const timer = setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [])
  useEffect(() => {
    const subscription = liveQuery(() => horizonService.load(today)).subscribe({
      next: ({ funds }) => setReminders(scheduleReminders(funds, today)),
      error: () => setReminders(null),
    })
    return () => subscription.unsubscribe()
  }, [today])
  const bills = reminders?.bills
  const income = reminders?.income
  const hasReminders = bills && (bills.items.length || income.items.length)
  return (
    <Link to="/horizon" className="flex items-center gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 transition hover:border-primary">
      <span className="material-symbols-outlined rounded-xl bg-primary-fixed p-2 text-primary" aria-hidden="true">wb_twilight</span>
      <div className="min-w-0 flex-1">
        <h3 className="font-heading font-semibold text-content">Horizon · A glimpse ahead</h3>
        <p className="mt-1 text-sm text-content-muted">Check what you have, what is due, and what you can spend.</p>
        {Boolean(hasReminders) && <p className="mt-2 text-xs font-semibold text-primary">{bills.overdue + bills.today} {bills.overdue + bills.today === 1 ? 'bill' : 'bills'} overdue or due today · {bills.upcoming} coming up · {income.items.length} expected {income.items.length === 1 ? 'receipt' : 'receipts'} to review</p>}
      </div>
      <span aria-hidden="true" className="material-symbols-outlined text-primary">arrow_forward</span>
    </Link>
  )
}
