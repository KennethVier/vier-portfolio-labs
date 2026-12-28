export function MobileMetricList({ title, description, metrics }) {
  return (
    <section aria-label={title} className="rounded-xl border border-outline-variant bg-surface-container-lowest px-4 py-3">
      <h3 className="font-heading text-sm font-semibold text-content">{title}</h3>
      {description && <p className="mt-1 text-xs text-content-muted">{description}</p>}
      <dl className="mt-2 divide-y divide-outline-variant">
        {metrics.map(({ label, value, helper }) => (
          <div key={label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 py-2 text-sm">
            <dt className="break-words text-content-muted">{label}</dt>
            <dd className="break-words text-right font-semibold tabular-nums text-content">{value}{helper && <span className="mt-0.5 block text-xs font-normal text-content-muted">{helper}</span>}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
