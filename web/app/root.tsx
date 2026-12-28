import { QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Links, Meta, Outlet, Scripts, ScrollRestoration } from 'react-router'
import type { Route } from './+types/root'
import { Page } from './components/Page.tsx'
import { Shell } from './components/Shell.tsx'
import { createClient } from './data/client.ts'
import { APP_NAME } from '../shared/config.ts'
import './styles/global.css'

export const meta = () => [{ title: APP_NAME }]

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="color-scheme" content="light dark" />
        {/* The two values of --bg in styles/global.css. */}
        <meta name="theme-color" content="#faf7f2" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#17161a" media="(prefers-color-scheme: dark)" />
        <meta name="application-name" content={APP_NAME} />
        <meta name="apple-mobile-web-app-title" content={APP_NAME} />
        <link rel="icon" href="data:," />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  )
}

export default function App() {
  const [client] = useState(createClient)
  return (
    <QueryClientProvider client={client}>
      <Shell>
        <Outlet />
      </Shell>
    </QueryClientProvider>
  )
}

/** Goes into index.html, so the frame is there before the scripts have loaded. */
export function HydrateFallback() {
  return <Shell />
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  console.error(error)
  return (
    <Shell>
      <Page title="Something went wrong">
        <p className="card">Please reload the page.</p>
      </Page>
    </Shell>
  )
}
