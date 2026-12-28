import { useEffect } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

const navGroups = [
  {
    label: 'Overview',
    items: [
      { icon: 'dashboard', label: 'Dashboard', to: '/dashboard' },
      { icon: 'receipt_long', label: 'Expenses', to: '/expenses' },
      { icon: 'account_balance_wallet', label: 'Income', to: '/income' },
      { icon: 'savings', label: 'Savings', to: '/savings' },
    ],
  },
  {
    label: 'Planning',
    items: [
      { icon: 'event_repeat', label: 'Rhythm', to: '/salary-cutoff' },
      { icon: 'wb_twilight', label: 'Horizon', to: '/horizon' },
      { icon: 'swap_calls', label: 'Cashflow', to: '/cashflow' },
      { icon: 'insights', label: 'Insights', to: '/insights' },
      { icon: 'bar_chart', label: 'Reports', to: '/reports' },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { icon: 'inbox', label: 'Expense Inbox', to: '/expense-inbox' },
      { icon: 'settings', label: 'Settings', to: '/settings' },
      ...(import.meta.env.DEV
        ? [{ icon: 'construction', label: 'Dev Tools', to: '/dev-tools' }]
        : []),
    ],
  },
]

const mobileItems = [
  { icon: 'home', label: 'Home', to: '/dashboard' },
  { icon: 'receipt_long', label: 'Expenses', to: '/expenses' },
  { icon: 'savings', label: 'Savings', to: '/savings' },
  { icon: 'insights', label: 'Insights', to: '/insights' },
]

function Brand() {
  return (
    <NavLink to="/dashboard" className="flex min-w-0 items-center gap-3 px-2 py-1" aria-label="Sulyap home">
      <img src="/images/sulyap-mark.svg" alt="" className="h-10 w-10 shrink-0 rounded-lg" width="40" height="40" />
      <div className="min-w-0">
        <p className="font-heading text-xl font-bold tracking-tight text-on-surface">Sulyap<span className="text-primary">.</span></p>
        <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-content-muted">Personal workspace</p>
      </div>
    </NavLink>
  )
}

function Navigation({ onNavigate }) {
  const { pathname } = useLocation()
  return (
    <nav className="mt-6 flex-1 space-y-5" aria-label="Primary navigation">
      {navGroups.map((group) => (
        <div key={group.label}>
          <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-content-muted">{group.label}</p>
          <div className="space-y-0.5">
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={onNavigate}
                className={({ isActive }) => [
                  'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors',
                  isActive || (pathname === '/' && item.to === '/dashboard')
                    ? 'bg-primary-fixed font-semibold text-primary'
                    : 'font-medium text-on-surface-variant hover:bg-surface-container',
                ].join(' ')}
              >
                <span aria-hidden="true" className="material-symbols-outlined">{item.icon}</span>
                <span>{item.label}</span>
              </NavLink>
            ))}
          </div>
        </div>
      ))}
    </nav>
  )
}

export function MobileNavigation({ isMoreOpen, onMoreClick }) {
  const { pathname } = useLocation()
  const isMoreActive = pathname !== '/' && !mobileItems.some((item) => pathname === item.to || pathname.startsWith(item.to + '/'))

  return (
    <nav className="pesopilot-bottom-nav lg:hidden" aria-label="Mobile navigation">
      {mobileItems.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) => 'pesopilot-bottom-item ' + (isActive || (pathname === '/' && item.to === '/dashboard') ? 'is-active' : '')}
          aria-current={pathname === '/' && item.to === '/dashboard' ? 'page' : undefined}
        >
          <span className="pesopilot-bottom-icon material-symbols-outlined" aria-hidden="true">{item.icon}</span>
          <span>{item.label}</span>
        </NavLink>
      ))}
      <button
        type="button"
        className={'pesopilot-bottom-item ' + (isMoreActive || isMoreOpen ? 'is-active' : '')}
        aria-label="More navigation"
        aria-expanded={isMoreOpen}
        onClick={onMoreClick}
      >
        <span className="pesopilot-bottom-icon material-symbols-outlined" aria-hidden="true">grid_view</span>
        <span>More</span>
      </button>
    </nav>
  )
}

export function Sidebar({ isMobileOpen = false, onClose }) {
  useEffect(() => {
    if (!isMobileOpen) return undefined

    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isMobileOpen, onClose])

  return (
    <>
      <aside className="fixed left-0 top-0 z-50 hidden h-dvh w-[240px] flex-col overflow-y-auto border-r border-outline-variant bg-surface-container-lowest px-4 py-6 lg:flex">
        <Brand />
        <Navigation />
        <div className="mt-5 rounded-xl bg-surface-container-low px-3 py-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-primary">
            <span className="material-symbols-outlined text-lg" aria-hidden="true">shield</span>
            Local-first workspace
          </div>
          <p className="mt-1 text-[11px] leading-4 text-content-muted">Your financial records stay on your device.</p>
        </div>
      </aside>

      {isMobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" className="absolute inset-0 bg-[#19314A]/45" aria-label="Close navigation" onClick={onClose} />
          <aside className="pesopilot-mobile-drawer relative flex h-full w-[min(86vw,340px)] flex-col bg-surface-container-lowest px-4 py-5 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <Brand />
              <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-container text-on-surface-variant" aria-label="Close navigation" onClick={onClose}>
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <Navigation onNavigate={onClose} />
          </aside>
        </div>
      ) : null}
    </>
  )
}
