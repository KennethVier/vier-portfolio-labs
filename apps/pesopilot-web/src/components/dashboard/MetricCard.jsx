const toneStyles = {
  neutral: 'border-outline-variant',
  info: 'border-primary/25',
  success: 'border-secondary/25',
  warning: 'border-tertiary/25',
  critical: 'border-error/25',
}

const valueToneStyles = {
  neutral: 'text-content',
  info: 'text-primary',
  success: 'text-secondary',
  warning: 'text-tertiary',
  critical: 'text-error',
}

export function MetricCard({
  align = 'right',
  className = '',
  label,
  subValue,
  tone = 'neutral',
  value,
}) {
  const alignment = align === 'left' ? 'text-left' : 'text-right'

  return (
    <section
      className={[
        'pesopilot-panel rounded-xl border bg-surface-container-lowest p-4 shadow-sm shadow-slate-900/[0.02]',
        toneStyles[tone] ?? toneStyles.neutral,
        className,
      ].join(' ')}
    >
      <p className="text-[11px] font-bold uppercase leading-4 tracking-[0.05em] text-content-muted">
        {label}
      </p>
      <p
        className={[
          'mt-2 font-heading tabular-nums text-lg font-semibold leading-6',
          alignment,
          valueToneStyles[tone] ?? valueToneStyles.neutral,
        ].join(' ')}
      >
        {value}
      </p>
      {subValue ? (
        <p className={['mt-1 text-xs text-content-muted', alignment].join(' ')}>
          {subValue}
        </p>
      ) : null}
    </section>
  )
}
