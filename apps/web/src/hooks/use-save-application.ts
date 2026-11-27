import { useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { jobsKey, saveApplication, type Application, type FeedPage, type JobDetail } from '@/lib/jobs'

type Input = { jobId: number; status: Application['status']; note: string | null }

// Saves my status and note of a job. Optimistic: every card and the job page
// show the new value at once; if the API refuses, the old value comes back.
export function useSaveApplication() {
  const queryClient = useQueryClient()

  // The application as the cache should show it right now
  const preview = ({ status, note }: Input): Application | null =>
    status === null && note === null ? null : { status, note, appliedAt: null, updatedAt: new Date().toISOString() }

  const patch = (jobId: number, application: Application | null) => {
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
    mutationFn: ({ jobId, status, note }: Input) => saveApplication(jobId, { status, note }),
    onMutate: async (input) => {
      // A refetch already on its way would land after this and undo it
      await queryClient.cancelQueries({ queryKey: jobsKey })
      // Everything this change touches, to put back on failure
      const before = queryClient.getQueriesData({ queryKey: jobsKey })
      patch(input.jobId, preview(input))
      return { before }
    },
    onError: (_err, _input, context) => {
      for (const [key, data] of context?.before ?? []) queryClient.setQueryData(key, data)
    },
    // The saved row (with appliedAt from the server) replaces the preview
    onSuccess: ({ application }, { jobId }) => patch(jobId, application),
    // Counts and filtered lists change with a status: the facets and the
    // feed are fetched again. A card that no longer matches leaves then.
    onSettled: () => queryClient.invalidateQueries({ queryKey: jobsKey }),
  })
}
