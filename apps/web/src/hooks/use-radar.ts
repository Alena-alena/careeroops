import { useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/lib/api'
import { jobsKey } from '@/lib/jobs'
import { fetchRadarLatest, radarKey, startRadarRun, type RadarLatest } from '@/lib/radar'
import { sourcesKey } from '@/lib/sources'

// The daily radar on the page: its latest run, polled while it runs, and
// "Sync all now" / "Retry now", which start a run on the API. The run itself
// goes on there, so it survives a reload and the schedule shows here too.
// `refreshOnEnd`: refresh the sources and the feed when a run ends. One
// caller per page sets it (RadarBanner), so it happens once.
export function useRadar({ refreshOnEnd = false } = {}) {
  const queryClient = useQueryClient()
  const latest = useQuery({
    queryKey: radarKey,
    queryFn: fetchRadarLatest,
    // Fast while a run goes; slowly otherwise, so a run the schedule starts
    // while the page is open shows up within a minute
    refetchInterval: (query) => (query.state.data?.run?.status === 'running' ? 2_000 : 60_000),
  })
  const running = latest.data?.run?.status === 'running'

  // When a run ends, the rows show their new results and the feed its new
  // and closed jobs. A ref, not state: it only remembers the last render.
  const wasRunning = useRef(running)
  useEffect(() => {
    if (refreshOnEnd && wasRunning.current && !running) {
      void queryClient.invalidateQueries({ queryKey: sourcesKey })
      void queryClient.invalidateQueries({ queryKey: jobsKey })
    }
    wasRunning.current = running
  }, [running, refreshOnEnd, queryClient])

  const start = useMutation({
    mutationFn: startRadarRun,
    // The answer is the new run: the banner turns to "checking" at once
    onSuccess: (run) => queryClient.setQueryData<RadarLatest>(radarKey, (old) => ({ nextAt: null, ...old, run })),
    // Busy means one is already going (the schedule, another tab): show it
    onError: (err) => {
      if (isBusy(err)) void queryClient.invalidateQueries({ queryKey: radarKey })
    },
  })

  return {
    latest: latest.data,
    running: running || start.isPending,
    start,
    // A busy radar is not an error to show: the banner shows the run instead
    startError: start.error && !isBusy(start.error) ? start.error : null,
  }
}

const isBusy = (err: unknown) => err instanceof ApiError && err.code === 'radar_busy'
