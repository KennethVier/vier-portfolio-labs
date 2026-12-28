export function Card({ children, className = '', ...props }) {
  return (
    <section
      className={[
        'pesopilot-panel rounded-xl border border-outline-variant bg-surface-container-lowest shadow-sm shadow-slate-900/[0.03]',
        className,
      ].join(' ')}
      {...props}
    >
      {children}
    </section>
  )
}
