// Compact, consistent period total; secondary statistics remain in the desktop
// cards or a detail disclosure. These are recorded totals, not account balances.
export function MobileLedgerSummary({ title, scope, amount, count, countLabel = 'records' }) {
  return (
    <section aria-label={title} className="rounded-xl border border-outline-variant bg-surface-container-lowest px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs font-semibold text-content-muted">
        <span>{title}</span><span>{scope}</span>
      </div>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 max-w-full break-words font-heading text-2xl font-bold tabular-nums text-primary">{amount}</p>
        <p className="text-xs text-content-muted">{count} {countLabel}</p>
      </div>
    </section>
  )
}
