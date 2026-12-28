import { Navigate } from 'react-router'
import { BAR } from './components/screens.ts'

/** The app opens on the first screen of the bar. */
export default function Home() {
  return <Navigate to={`/${BAR[0]!.name}`} replace />
}
