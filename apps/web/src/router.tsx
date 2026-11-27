import { createBrowserRouter, Navigate } from 'react-router'
import { AppShell } from '@/components/app-shell'
import { FeedPage } from '@/pages/feed-page'
import { JobPage } from '@/pages/job-page'
import { NotFoundPage } from '@/pages/not-found-page'
import { ProfilePage } from '@/pages/profile-page'
import { QualityPage } from '@/pages/quality-page'
import { SourcesPage } from '@/pages/sources-page'

export const router = createBrowserRouter([
  {
    // Layout route: no path of its own, renders the shell and the matched child in <Outlet />
    element: <AppShell />,
    children: [
      { path: '/', element: <Navigate to="/feed" replace /> },
      { path: '/feed', element: <FeedPage /> },
      { path: '/feed/:id', element: <JobPage /> },
      { path: '/sources', element: <SourcesPage /> },
      { path: '/profile', element: <ProfilePage /> },
      { path: '/quality', element: <QualityPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
