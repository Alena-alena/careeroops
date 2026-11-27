// What changed between the posting I applied to and the current one, without
// AI: which fields differ, and in the text, which paragraphs went and came.
// The prototype's "the salary range was removed" sentence needs the model (M6).

export type PostingText = {
  title: string
  locationRaw: string | null
  descriptionText: string | null
  applyUrl: string
}

export type PostingDiff = {
  // In reading order: "the title", "the location"…
  fields: string[]
  // Paragraphs of the text that are only in the old or only in the new one
  removed: string[]
  added: string[]
}

const paragraphs = (text: string | null) =>
  (text ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)

export function diffPosting(applied: PostingText, current: PostingText): PostingDiff {
  const before = paragraphs(applied.descriptionText)
  const after = paragraphs(current.descriptionText)
  const removed = before.filter((p) => !after.includes(p))
  const added = after.filter((p) => !before.includes(p))
  const fields = [
    applied.title !== current.title && 'the title',
    applied.locationRaw !== current.locationRaw && 'the location',
    applied.applyUrl !== current.applyUrl && 'the apply link',
    (removed.length > 0 || added.length > 0) && 'the description',
  ].filter((f): f is string => !!f)
  return { fields, removed, added }
}

// "the title and the description (1 paragraph removed, 2 added)"
export function describeDiff({ fields, removed, added }: PostingDiff): string {
  if (fields.length === 0) return 'only spacing or formatting'
  const counts = [
    removed.length && `${removed.length} ${removed.length === 1 ? 'paragraph' : 'paragraphs'} removed`,
    added.length && `${added.length} added`,
  ].filter(Boolean)
  const named = fields.map((f) => (f === 'the description' && counts.length ? `${f} (${counts.join(', ')})` : f))
  return named.length === 1 ? named[0] : `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`
}
