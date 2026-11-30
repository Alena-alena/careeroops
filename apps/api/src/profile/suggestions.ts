import type {
  CvDraft,
  DraftFact,
  DraftRole,
  DraftSkill,
} from '../ai/extraction.js';
import type { ProfileView } from './profile.repository.js';
import { normalizeSkill, skillKey } from './skills.js';

export type SuggestionKind = 'fact' | 'skill' | 'role';

export type NewSuggestion =
  | { kind: 'fact'; key: string; data: DraftFact }
  | { kind: 'skill'; key: string; data: DraftSkill }
  | { kind: 'role'; key: string; data: DraftRole };

// Words only, in lower case: "Senior Frontend Engineer, Acme (2021–2024)."
// and "senior frontend engineer acme 2021 2024" are one fact
const words = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

// What makes two items the same, whoever wrote them: a skill by the
// dictionary's key (React.js is React), a role by its title's words, a
// fact by its kind and words
export const skillItemKey = (name: string) => skillKey(normalizeSkill(name));
export const roleKey = (title: string) => words(title);
export const factKey = (kind: string, text: string) => `${kind}:${words(text)}`;

// The draft's items the profile doesn't have yet, each once. What earlier
// analyses already suggested (pending, accepted or rejected) is left to the
// database: the unique (kind, key) refuses it on insert, so a rejected
// item never comes back
export function newSuggestions(
  draft: CvDraft,
  profile: Pick<ProfileView, 'facts' | 'skills' | 'roles'>,
): { items: NewSuggestion[]; inProfile: number } {
  const have = new Set([
    ...profile.facts.map((f) => `fact|${factKey(f.kind, f.text)}`),
    ...profile.skills.map((s) => `skill|${skillItemKey(s.name)}`),
    ...profile.roles.map((r) => `role|${roleKey(r.title)}`),
  ]);
  const candidates: NewSuggestion[] = [
    ...draft.facts.map((data) => ({
      kind: 'fact' as const,
      key: factKey(data.kind, data.text),
      data,
    })),
    ...draft.skills.map((data) => ({
      kind: 'skill' as const,
      key: skillItemKey(data.name),
      data: { ...data, name: normalizeSkill(data.name) },
    })),
    ...draft.roles.map((data) => ({
      kind: 'role' as const,
      key: roleKey(data.title),
      data,
    })),
  ];
  const items: NewSuggestion[] = [];
  let inProfile = 0;
  for (const item of candidates) {
    const id = `${item.kind}|${item.key}`;
    // An empty key is a fact or title of punctuation only: nothing to add
    if (!item.key || item.key.endsWith(':')) continue;
    if (have.has(id)) {
      inProfile++;
      continue;
    }
    have.add(id);
    items.push(item);
  }
  return { items, inProfile };
}
