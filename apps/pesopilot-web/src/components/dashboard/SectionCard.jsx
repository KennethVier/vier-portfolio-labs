import { Card } from '@/components/ui/Card.jsx'

export function SectionCard({
  actions,
  children,
  className = '',
  description,
  title,
  titleClassName = '',
}) {
  return (
    <Card className={[' p-0', className].join(' ')}>
      {(title || description || actions) ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-5 py-4">
          <div>
            {title ? (
              <h2
                className={[
                  'font-heading text-base font-semibold text-on-surface',
                  titleClassName,
                ].join(' ')}
              >
                {title}
              </h2>
            ) : null}

            {description ? (
              <p className="mt-1 text-body-sm text-on-surface-variant">
                {description}
              </p>
            ) : null}
          </div>

          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}

      <div className="p-4 sm:p-5">{children}</div>
    </Card>
  )
}
