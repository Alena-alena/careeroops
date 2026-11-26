import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import './index.css'
import { TooltipProvider } from '@/components/ui/tooltip'
import { followSystemTheme } from '@/lib/theme'
import { router } from '@/router'

followSystemTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* shadcn's Tooltip needs one provider at the root; the collapsed sidebar uses it */}
    <TooltipProvider>
      <RouterProvider router={router} />
    </TooltipProvider>
  </StrictMode>,
)
