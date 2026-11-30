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

// Words that say nothing about which fact it is
const STOP = new Set(
  'a an the and or of for to in on at by with from into via as its it is was were be my our your their this that these those per across over under than then using use used'.split(
    ' ',
  ),
);

// A fact's telling words: no stop words, no one- or two-letter ones
// (numbers stay: "19 block types", "90 to 40 minutes")
export function factWords(text: string): Set<string> {
  return new Set(
    words(text)
      .split(' ')
      .filter((w) => w && !STOP.has(w) && (w.length > 2 || /^\d+$/.test(w))),
  );
}

// Two wordings of one fact. Each read of a CV words its facts anew
// ("synced between" / "synchronized across"), so the exact key alone lets
// the same achievement in twice. The same fact: half or more of all their
// telling words shared, or the shorter one almost wholly inside the longer
// (a fact retold with a detail more). Measured on real reads: paraphrases
// score 0.5–1.0; two roles at one company ("Frontend Team Lead, Revuze" /
// "Senior Frontend Developer, Revuze") 0.46 and 0.67, kept apart.
export function sameFact(a: string, b: string): boolean {
  const x = factWords(a);
  const y = factWords(b);
  if (!x.size || !y.size) return false;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  const jaccard = shared / (x.size + y.size - shared);
  const smaller = Math.min(x.size, y.size);
  return jaccard >= 0.5 || (smaller >= 5 && shared / smaller >= 0.85);
}

// The draft's items the profile doesn't have yet, each once. A fact counts
// as had when it is another wording of one (sameFact). `earlier`: the facts
// earlier reads suggested, in any status; a new wording of one is left out
// too, so a rejected fact doesn't come back reworded. Exact repeats of
// earlier items are also left to the database: the unique (kind, key)
// refuses them on insert
export function newSuggestions(
  draft: CvDraft,
  profile: Pick<ProfileView, 'facts' | 'skills' | 'roles'>,
  earlier: string[] = [],
): { items: NewSuggestion[]; inProfile: number; suggestedBefore: number } {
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
  const profileFacts = profile.facts.map((f) => f.text);
  let inProfile = 0;
  let suggestedBefore = 0;
  for (const item of candidates) {
    const id = `${item.kind}|${item.key}`;
    // An empty key is a fact or title of punctuation only: nothing to add
    if (!item.key || item.key.endsWith(':')) continue;
    if (have.has(id)) {
      inProfile++;
      continue;
    }
    if (item.kind === 'fact') {
      const text = item.data.text;
      if (profileFacts.some((f) => sameFact(f, text))) {
        inProfile++;
        continue;
      }
      if (earlier.some((f) => sameFact(f, text))) {
        suggestedBefore++;
        continue;
      }
      // The same fact twice in one draft: the first wording stays
      if (items.some((i) => i.kind === 'fact' && sameFact(i.data.text, text))) {
        continue;
      }
    }
    have.add(id);
    items.push(item);
  }
  return { items, inProfile, suggestedBefore };
}
