import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { jobsKey } from '@/lib/jobs'
import { sourcesKey, syncSource } from '@/lib/sources'

// "Sync all now" on the Sources page and "Sync now" on the feed: the given
// sources one after another, like the daily run will (M3). A failure is
// recorded as a failed run and shows on the Sources page, so the loop goes on.
export function useSyncAll() {
  const queryClient = useQueryClient()
  // The source being synced right now; its row shows Syncing
  const [syncingId, setSyncingId] = useState<number | null>(null)
  const syncAll = useMutation({
    mutationFn: async (ids: number[]) => {
      for (const id of ids) {
        setSyncingId(id)
        await syncSource(id).catch(() => undefined)
        await queryClient.invalidateQueries({ queryKey: sourcesKey })
      }
    },
    onSettled: () => {
      setSyncingId(null)
      // New and closed jobs reach the feed once, after the last source
      return queryClient.invalidateQueries({ queryKey: jobsKey })
    },
  })
  return { syncAll, syncingId }
}
