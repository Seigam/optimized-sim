import { Outlet } from '@tanstack/react-router'
import { Rail } from './Rail'

/**
 * Root layout: the rail on the left, the routed screen on the right.
 *
 * The content area is a flex row and is NOT padded, so a screen can put a <SidePanel> flush
 * against the rail. Screens wrap their content in <Page> from @osim/ui, which adds the
 * designs' padding (20 × 24 px), the 18 px section gap and the max width.
 */
export function AppLayout() {
  return (
    <div className="flex min-h-screen bg-bg text-text">
      <a
        href="#main"
        className="sr-only z-50 rounded-chip bg-jade px-3 py-2 font-extrabold text-on-jade focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <Rail />
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 outline-none">
        <Outlet />
      </main>
    </div>
  )
}
