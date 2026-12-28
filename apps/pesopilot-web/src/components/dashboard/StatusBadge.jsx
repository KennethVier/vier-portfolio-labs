const toneStyles = {
  neutral: 'bg-surface-container text-content-muted ring-outline-variant',
  info: 'bg-primary-fixed text-primary ring-primary/15',
  success: 'bg-secondary-container text-secondary ring-secondary/15',
  warning: 'bg-tertiary-container text-tertiary ring-tertiary/15',
  critical: 'bg-error-container text-error ring-error/15',
}

export function StatusBadge({ children, tone = 'neutral', className = '' }) {
  return (
    <span
      className={[
        'inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold leading-4 ring-1',
        toneStyles[tone] ?? toneStyles.neutral,
        className,
      ].join(' ')}
    >
      {children}
    </span>
  )
}
