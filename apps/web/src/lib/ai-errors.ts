import { ApiError } from '@/lib/api'

// What the AI errors every model call can meet mean, in words. Errors only
// one call has (assessment_running…) are handled by its caller first
export function aiCallError(err: unknown, what: string): string {
  if (!(err instanceof ApiError)) return 'Could not reach the API. Nothing was spent.'
  switch (err.code) {
    case 'budget_exceeded':
      return `${err.message}. Raise LLM_MONTHLY_BUDGET_USD in .env or wait for next month.`
    case 'ai_not_configured':
      return 'AI is off: set AI_INTERNAL_TOKEN in .env, and AI_PROVIDER=openai for a real model.'
    case 'ai_unavailable':
      return 'The AI service is not running. Start it with pnpm dev:ai and try again.'
    case 'ai_timeout':
      return 'The AI service took too long. Try again in a minute.'
    case 'ai_bad_response':
    case 'llm_invalid_response':
      return `The model’s answer was refused: it cited something your profile doesn’t have, or broke the format. Its cost is counted; try again.`
    case 'job_not_extracted':
    case 'profile_no_facts':
      return err.message
    default:
      return `${what} failed (${err.message}). Try again.`
  }
}
