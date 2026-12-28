import { useId, useState } from 'react'
import { useCompactViewport } from './useCompactViewport.js'

// Always show the existing desktop content. On phones, reveal detail only when
// requested. Keep forms mounted so a disclosure never discards a draft.
export function MobileDisclosure({ title, summary, children, defaultOpen = false, open: requestedOpen, onOpenChange, id, defer = false }) {
  const compact = useCompactViewport()
  const [selected, setSelected] = useState(null)
  const contentId = useId()
  const open = requestedOpen ?? selected ?? defaultOpen
  const update = () => {
    if (onOpenChange) onOpenChange(!open)
    else setSelected(!open)
  }
  return (
    <div id={id} className="min-w-0 scroll-mt-24" data-mobile-disclosure={title}>
      {compact && (
        <button type="button" onClick={update} aria-expanded={open} aria-controls={contentId}
          className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest px-4 py-3 text-left">
          <span className="min-w-0">
            <span className="block break-words font-heading text-sm font-semibold text-content">{title}</span>
            {summary && <span className="mt-0.5 block break-words text-xs leading-relaxed text-content-muted">{summary}</span>}
          </span>
          <span className="material-symbols-outlined shrink-0 text-primary" aria-hidden="true">{open ? 'expand_less' : 'expand_more'}</span>
        </button>
      )}
      <div id={contentId} hidden={compact && !open} className={compact ? 'mt-2 min-w-0' : 'min-w-0'}>
        {(!defer || !compact || open) && children}
      </div>
    </div>
  )
}
