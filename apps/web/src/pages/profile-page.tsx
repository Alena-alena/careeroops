import { PageTitle } from '@/components/page-title'

export function ProfilePage() {
  return (
    <div className="space-y-2">
      <PageTitle title="Profile" />
      <p className="text-muted-foreground">Your skills, preferences and CV.</p>
    </div>
  )
}
