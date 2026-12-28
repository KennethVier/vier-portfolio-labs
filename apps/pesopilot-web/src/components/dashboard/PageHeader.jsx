export function PageHeader({
  actions,
  description,
  eyebrow,
  meta,
  title,
}) {
  return (
    <div className="mb-5 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
      <div>
        {eyebrow ? (
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.13em] text-primary">
            {eyebrow}
          </p>
        ) : null}

        <h2 className="font-heading text-[26px] font-bold leading-tight tracking-tight text-on-surface sm:text-[30px]">
          {title}
        </h2>

        {description ? (
          <p className="mt-1.5 max-w-prose text-body-sm text-on-surface-variant">
            {description}
          </p>
        ) : null}

        {meta ? (
          <div className="mt-2 text-xs font-medium uppercase tracking-[0.05em] text-content-muted">
            {meta}
          </div>
        ) : null}
      </div>

      {actions ? (
        <div className="flex flex-wrap items-center gap-3">
          {actions}
        </div>
      ) : null}
    </div>
  )
}