import { Button } from '@/components/ui/Button.jsx'

export function MobileLedgerRow({ title, date, secondary, amount, icon, children, onEdit, onDelete }) {
  return (
    <details className="group rounded-xl border border-outline-variant bg-surface-container-lowest">
      <summary className="flex min-h-[68px] cursor-pointer list-none items-center gap-2.5 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="material-symbols-outlined grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary-fixed text-primary">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-semibold text-content">{title}</span>
          <span className="mt-0.5 block break-words text-xs text-content-muted">{date}{secondary ? ' · ' + secondary : ''}</span>
        </span>
        <span className="max-w-[43%] break-words text-right font-heading text-sm font-bold tabular-nums text-content">{amount}</span>
        <span className="material-symbols-outlined shrink-0 text-base text-primary group-open:rotate-180" aria-hidden="true">expand_more</span>
      </summary>
      <div className="space-y-3 border-t border-outline-variant px-3 py-3">
        {children}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onEdit}>Edit</Button>
          <Button type="button" variant="ghost" onClick={onDelete}>Delete</Button>
        </div>
      </div>
    </details>
  )
}
