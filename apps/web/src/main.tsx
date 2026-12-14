import '@fontsource-variable/manrope'
import '@fontsource-variable/jetbrains-mono'
import './styles.css'
import { TooltipProvider } from '@osim/ui'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { bootstrapData } from './data/bootstrap'
import { router } from './router'
import { BootError, BootLoading } from './shell/Boot'

async function start() {
  const el = document.getElementById('root')
  if (!el) throw new Error('index.html has no #root element')
  const root = createRoot(el)
  root.render(<BootLoading />)
  try {
    await bootstrapData()
  } catch (error) {
    console.error('bootstrapData failed', error)
    root.render(<BootError error={error} />)
    return
  }
  root.render(
    <StrictMode>
      <TooltipProvider delayDuration={300}>
        <RouterProvider router={router} />
      </TooltipProvider>
    </StrictMode>,
  )
}

void start()
