const toneStyles = {
  neutral: 'border-outline-variant',
  info: 'border-primary/25',
  success: 'border-secondary/25',
  warning: 'border-tertiary/25',
  critical: 'border-error/25',
}

const valueStyles = {
  neutral: 'text-on-surface',
  info: 'text-primary',
  success: 'text-secondary',
  warning: 'text-tertiary',
  critical: 'text-error',
}

const progressStyles = {
  neutral: 'bg-outline',
  info: 'bg-primary',
  success: 'bg-secondary',
  warning: 'bg-tertiary',
  critical: 'bg-error',
}

const trendStyles = {
  neutral: 'bg-surface-container text-on-surface-variant',
  positive: 'bg-secondary-container/20 text-secondary',
  warning: 'bg-tertiary-container/20 text-tertiary',
  negative: 'bg-error-container text-error',
}

const valueSizeStyles = {
  display: 'text-2xl leading-8 xl:text-display-lg',
  headline: 'text-xl leading-7 xl:text-headline-md',
  normal: 'text-xl leading-7',
}

export function StatCard({
  className = '',
  helperText,
  icon,
  label,
  progress,
  tone = 'neutral',
  trend,
  value,
  valueSize = 'headline',
}) {
  const trendTone = typeof trend === 'object' ? trend.tone : 'neutral'
  const trendLabel = typeof trend === 'object' ? trend.label : trend

  return (
    <section
      className={[
        'pesopilot-panel flex min-w-0 flex-col justify-between rounded-xl border bg-surface-container-lowest p-4 shadow-sm shadow-slate-900/[0.03]',
        toneStyles[tone] ?? toneStyles.neutral,
        className,
      ].join(' ')}
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="font-body-sm text-body-sm font-semibold text-on-surface-variant">
          {label}
        </span>

        {icon ? (
          <span className={['grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-surface-container-low', valueStyles[tone] ?? valueStyles.neutral].join(' ')}>
            {icon}
          </span>
        ) : null}
      </div>

      <div
        className={[
          'min-w-0 max-w-full break-words font-heading font-semibold tabular-nums tracking-tight',
          valueSizeStyles[valueSize] ?? valueSizeStyles.headline,
          valueStyles[tone] ?? valueStyles.neutral,
        ].join(' ')}
      >
        {value}
      </div>

      {progress !== undefined ? (
        <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-surface-container">
          <div
            className={[
              'h-full',
              progressStyles[tone] ?? progressStyles.neutral,
            ].join(' ')}
            style={{
              width: `${Math.max(0, Math.min(100, Number(progress) || 0))}%`,
            }}
          />
        </div>
      ) : null}

      {(helperText || trendLabel) ? (
        <div className="mt-2 flex flex-wrap items-center gap-1 text-body-sm text-on-surface-variant">
          {helperText ? <span>{helperText}</span> : null}

          {trendLabel ? (
            <span
              className={[
                'inline-block w-max rounded-full px-2 py-0.5 text-[10px] font-bold',
                trendStyles[trendTone] ?? trendStyles.neutral,
              ].join(' ')}
            >
              {trendLabel}
            </span>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
