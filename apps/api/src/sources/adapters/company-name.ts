// A readable company name from a board ID, for when the board gives none:
// "quanta-ledger" -> "Quanta Ledger", "mistral.ai" -> "Mistral Ai". Only a
// fallback: the board's own name is always better.
export function boardIdAsName(boardId: string): string {
  return boardId
    .split(/[-_.]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');
}
