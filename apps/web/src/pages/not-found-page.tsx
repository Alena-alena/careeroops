import { Link } from 'react-router'
import { PageTitle } from '@/components/page-title'

export function NotFoundPage() {
  return (
    <div className="space-y-2">
      <PageTitle title="Page not found" />
      <Link to="/feed" className="text-primary underline-offset-4 hover:underline">
        Back to Feed
      </Link>
    </div>
  )
}
