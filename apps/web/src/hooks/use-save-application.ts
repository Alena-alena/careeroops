import { useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { jobsKey, saveApplication, type Application, type FeedPage, type JobDetail } from '@/lib/jobs'

// What one save changes: the status (with the CV sent, when marking
// Applied), the note, or the CV alone. The other fields are read from the
// cache when the save runs, not when it was clicked.
// What went with an application: a CV, a tailored resume version, or
// neither. Both are sent together, so one replaces the other
export type SentDoc = { cvId: number | null; resumeId: number | null }

export type ApplicationChange =
  | ({ status: Application['status'] } & Partial<SentDoc>)
  | { note: string | null }
  | SentDoc

// Saves my status or note of one job. Optimistic: every card and the job
// page show the new value at once; if the API refuses, the old value comes
// back.
//
// PUT replaces both fields, so two saves in flight could undo each other: a
// status click sending the note as it was before a note save still on its
// way. So the saves of one job run one after another (the mutation `scope`),
// and each builds its body from the cache when its turn comes.
export function useSaveApplication(jobId: number) {
  const queryClient = useQueryClient()

  // The job's application as the cache shows it now: the job page if it is
  // loaded, else any feed page that has the card
  const current = (): Application | null => {
    const detail = queryClient.getQueryData<JobDetail>([...jobsKey, jobId])
    if (detail) return detail.application
    for (const [, data] of queryClient.getQueriesData<InfiniteData<FeedPage>>({ queryKey: [...jobsKey, 'feed'] })) {
      const job = data?.pages.flatMap((page) => page.items).find((item) => item.id === jobId)
      if (job) return job.application
    }
    return null
  }

  const merged = (change: ApplicationChange) => {
    const now = current()
    // cvId and resumeId go only with a change that sets them: left out, the
    // API keeps them as they are, so a note saved here can't undo a CV
    // picked in another tab
    return { status: now?.status ?? null, note: now?.note ?? null, ...change }
  }

  const patch = (application: Application | null) => {
    queryClient.setQueriesData<InfiniteData<FeedPage>>({ queryKey: [...jobsKey, 'feed'] }, (data) =>
      data
        ? {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.map((job) => (job.id === jobId ? { ...job, application } : job)),
            })),
          }
        : data,
    )
    queryClient.setQueryData<JobDetail>([...jobsKey, jobId], (job) => (job ? { ...job, application } : job))
  }

  return useMutation({
    scope: { id: `application-${jobId}` },
    mutationFn: (change: ApplicationChange) => saveApplication(jobId, merged(change)),
    onMutate: async (change) => {
      // A refetch already on its way would land after this and undo it
      await queryClient.cancelQueries({ queryKey: jobsKey })
      // Everything this change touches, to put back on failure
      const before = queryClient.getQueriesData({ queryKey: jobsKey })
      const next = merged(change)
      const now = current()
      patch(
        next.status === null && next.note === null
          ? null
          : {
              ...next,
              cvId: 'cvId' in next ? (next.cvId ?? null) : (now?.cvId ?? null),
              resumeId: 'resumeId' in next ? (next.resumeId ?? null) : (now?.resumeId ?? null),
              appliedAt: now?.appliedAt ?? null,
              updatedAt: new Date().toISOString(),
            },
      )
      return { before }
    },
    onError: (_err, _change, context) => {
      for (const [key, data] of context?.before ?? []) queryClient.setQueryData(key, data)
    },
    // The saved row (with appliedAt from the server) replaces the preview
    onSuccess: ({ application }) => patch(application),
    // Counts and filtered lists change with a status: the facets and the
    // feed are fetched again. A card that no longer matches leaves then.
    onSettled: () => queryClient.invalidateQueries({ queryKey: jobsKey }),
  })
}
