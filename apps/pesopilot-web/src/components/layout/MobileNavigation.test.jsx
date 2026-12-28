// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'

import { MobileNavigation, Sidebar } from './Sidebar.jsx'

function renderAt(path, element) {
  const holder = document.createElement('div')
  holder.innerHTML = renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>,
  )
  return holder
}

describe('Responsive navigation', () => {
  it('uses the neutral Sulyap identity without the legacy finance tagline', () => {
    const root = renderAt('/dashboard', <Sidebar isMobileOpen />)
    const drawer = root.querySelector('.pesopilot-mobile-drawer')
    const brand = drawer.querySelector('[aria-label="Sulyap home"]')
    expect(brand).not.toBeNull()
    expect(brand.querySelector('img').getAttribute('src')).toBe('/images/sulyap-mark.svg')
    expect(brand.textContent).toContain('Sulyap')
    expect(brand.textContent).toContain('Personal workspace')
    expect(brand.textContent).not.toContain('PesoPilot')
    expect(brand.textContent).not.toContain('Personal finance')
  })

  it('exposes the four daily routes and a More control', () => {
    const root = renderAt('/dashboard', <MobileNavigation isMoreOpen={false} />)
    expect([...root.querySelectorAll('a')].map((link) => link.getAttribute('href')))
      .toEqual(['/dashboard', '/expenses', '/savings', '/insights'])
    expect(root.querySelector('button').getAttribute('aria-expanded')).toBe('false')
  })

  it('matches home at both the root and dashboard URL', () => {
    for (const path of ['/', '/dashboard']) {
      const root = renderAt(path, <MobileNavigation isMoreOpen={false} />)
      expect(root.querySelector('.is-active').getAttribute('href')).toBe('/dashboard')
    }
  })

  it('highlights the current route or More for secondary routes', () => {
    const expenses = renderAt('/expenses', <MobileNavigation />)
    expect(expenses.querySelector('.is-active').getAttribute('href')).toBe('/expenses')
    const settings = renderAt('/settings', <MobileNavigation isMoreOpen />)
    expect(settings.querySelector('button').classList.contains('is-active')).toBe(true)
    expect(settings.querySelector('button').getAttribute('aria-expanded')).toBe('true')
  })

  it('keeps all existing workspace routes accessible in the drawer', () => {
    const root = renderAt('/cashflow', <Sidebar isMobileOpen />)
    const drawer = root.querySelector('.pesopilot-mobile-drawer')
    const links = [...drawer.querySelectorAll('nav a')].map((link) => link.getAttribute('href'))
    expect(links).toEqual(expect.arrayContaining([
      '/dashboard', '/expenses', '/salary-cutoff', '/income', '/savings',
      '/horizon', '/cashflow', '/insights', '/reports', '/expense-inbox', '/settings',
    ]))
  })
})
