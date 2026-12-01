import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router'
import { Toaster } from 'sonner'
import './index.css'
import { TooltipProvider } from '@/components/ui/tooltip'
import { followSystemTheme } from '@/lib/theme'
import { router } from '@/router'

followSystemTheme()

// One cache for the whole app: every useQuery with the same key shares its data
const queryClient = new QueryClient()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {/* shadcn's Tooltip needs one provider at the root; the collapsed sidebar uses it */}
      <TooltipProvider>
        <RouterProvider router={router} />
        {/* Short confirmations ("Profile saved"), bottom right, in the app's
            own colours so they follow the theme */}
        <Toaster
          position="bottom-right"
          toastOptions={{
            classNames: {
              toast: '!bg-card !text-foreground !border-border !rounded-lg !shadow-lg !text-[13.5px]',
              description: '!text-muted-foreground',
            },
          }}
        />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
)
