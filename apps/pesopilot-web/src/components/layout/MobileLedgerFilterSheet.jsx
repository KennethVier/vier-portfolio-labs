import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button.jsx'

function countActiveFilters(filters) {
  const fields = Object.entries(filters).filter(([key, value]) =>
    !['search', 'startDate', 'endDate'].includes(key) && Boolean(value),
  )
  return fields.length + Number(Boolean(filters.startDate || filters.endDate))
}

// The header search is independent of the sheet. Only apply a draft once the
// user confirms, so changing a select doesn't reload the list behind the popup.
export function MobileLedgerFilterSheet({
  title = 'Filter records',
  emptySummary,
  emptyFilters,
  filters,
  onChange,
  children,
}) {
  const [draft, setDraft] = useState(null)
  const triggerRef = useRef(null)
  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  const dialogId = useId()
  const titleId = useId()
  const descriptionId = useId()
  const open = draft !== null
  const count = countActiveFilters(filters)

  useEffect(() => {
    if (!open) return undefined
    const dialog = dialogRef.current
    const trigger = triggerRef.current
    const previousOverflow = document.body.style.overflow
    // Native modal dialogs provide an inert background and focus containment.
    if (!dialog.open) dialog.showModal()
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus({ preventScroll: true })
    return () => {
      document.body.style.overflow = previousOverflow
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [open])

  function dismiss() {
    setDraft(null)
  }

  function apply() {
    onChange({ ...draft, search: filters.search })
    dismiss()
  }

  return (
    <div className="min-w-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        onClick={() => setDraft({ ...filters })}
        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest px-4 py-3 text-left"
      >
        <span className="min-w-0">
          <span className="block break-words font-heading text-sm font-semibold text-content">{title}</span>
          <span className="mt-0.5 block break-words text-xs leading-relaxed text-content-muted">
            {count ? `${count} ${count === 1 ? 'filter' : 'filters'} applied` : emptySummary}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-primary">
          {count > 0 && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-primary" />}
          <span className="material-symbols-outlined" aria-hidden="true">tune</span>
        </span>
      </button>

      {open && (
        <dialog
          ref={dialogRef}
          id={dialogId}
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          aria-modal="true"
          className="pesopilot-filter-sheet rounded-xl border border-outline-variant bg-surface-container-lowest text-content shadow-[0_20px_60px_rgba(36,77,116,0.18)]"
          onCancel={(event) => { event.preventDefault(); dismiss() }}
          onClose={dismiss}
          onClick={(event) => { if (event.target === event.currentTarget) dismiss() }}
        >
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-outline-variant px-5 py-4">
            <div className="min-w-0">
              <h2 id={titleId} className="font-heading text-lg font-semibold text-content">{title}</h2>
              <p id={descriptionId} className="mt-1 text-xs text-content-muted">Choose which records to show.</p>
            </div>
            <button
              ref={closeRef}
              type="button"
              aria-label="Close filters"
              onClick={dismiss}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-content-muted hover:bg-surface-container"
            >
              <span className="material-symbols-outlined" aria-hidden="true">close</span>
            </button>
          </header>
          <div className="pesopilot-filter-sheet-body px-5 py-4">
            {children(draft, setDraft)}
          </div>
          <footer className="grid shrink-0 grid-cols-[1fr_1.5fr] gap-2 border-t border-outline-variant px-5 py-4">
            <Button variant="secondary" className="min-h-11" onClick={() => setDraft({ ...emptyFilters, search: filters.search })}>Clear filters</Button>
            <Button className="min-h-11" onClick={apply}>Apply filters</Button>
          </footer>
        </dialog>
      )}
    </div>
  )
}
