import { api } from '@/lib/api'

// Same shape as the API: CvView in apps/api/src/profile/cvs.repository.ts
export type Cv = {
  id: number
  filename: string
  size: number
  uploadedAt: string
  // Applications marked as sent with this CV
  sentWith: number
}

export const cvsKey = ['profile', 'cvs'] as const

// The API's limit: a larger file is refused with 413 before it is read
export const MAX_CV_BYTES = 5 * 1024 * 1024

export const fetchCvs = () => api<Cv[]>('/profile/cvs')

export function uploadCv(file: File) {
  const body = new FormData()
  body.append('file', file)
  return api<Cv>('/profile/cvs', { method: 'POST', body })
}

export const deleteCv = (id: number) => api<null>(`/profile/cvs/${id}`, { method: 'DELETE' })

// The PDF itself, opened in a new tab
export const cvFileUrl = (id: number) => `/api/profile/cvs/${id}/file`

export const fileSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
