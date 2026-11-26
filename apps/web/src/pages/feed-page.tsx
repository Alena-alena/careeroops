import { PageTitle } from '@/components/page-title'

export function FeedPage() {
  return (
    <div className="space-y-2">
      <PageTitle title="Feed" />
      <p className="text-muted-foreground">New vacancies matched to your profile.</p>
    </div>
  )
}
