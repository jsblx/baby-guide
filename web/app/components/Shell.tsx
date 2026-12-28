import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router'
import { APP_NAME } from '../../shared/config.ts'
import { BAR } from './screens.ts'

/** The header and the bottom bar that every page shares. */
export function Shell({ children }: { children?: ReactNode }) {
  return (
    <>
      <div className="shell">
        <header className="top-bar">
          <span className="app-name">{APP_NAME}</span>
          <Link className="settings-link" to="/settings" aria-label="Settings">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
              <circle cx="16" cy="7" r="2" />
              <circle cx="8" cy="17" r="2" />
            </svg>
          </Link>
        </header>
        <main>{children}</main>
      </div>
      <nav className="bottom-bar" aria-label="Screens">
        {BAR.map(({ name, title, icon }) => (
          // Marks itself as the current page, also on the pages below it.
          <NavLink key={name} to={`/${name}`}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {icon}
            </svg>
            <span>{title}</span>
          </NavLink>
        ))}
      </nav>
    </>
  )
}
