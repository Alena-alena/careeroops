import example from '../ai/tailor-resume.example.json' with { type: 'json' };
import type { TailoredResume } from '../ai/extraction.js';
import { checkResume, summarize, support, words } from './resume-grounding.js';

const facts = [
  {
    id: 1,
    kind: 'role',
    text: 'Frontend Team Lead, Revuze, March 2025 - Present',
  },
  {
    id: 2,
    kind: 'role',
    text: 'Senior Frontend Engineer, Getty Images, 2018 - 2025',
  },
  {
    id: 3,
    kind: 'achievement',
    text: 'Cut the Playwright pipeline at Revuze from 90 to 40 minutes',
  },
  {
    id: 4,
    kind: 'project',
    text: 'Built a shared React component library used across products at Getty Images',
  },
  { id: 5, kind: 'education', text: 'MSc Computer Science, 2012' },
  { id: 6, kind: 'achievement', text: 'Spoke at a frontend meetup' },
];
const resume = () => structuredClone(example.resume) as TailoredResume;

describe('support', () => {
  it('counts the words of a line its facts contain', () => {
    expect(
      support('Cut the Playwright pipeline from 90 to 40 minutes.', [
        facts[2].text,
      ]),
    ).toBe(1);
    // Kubernetes, migration, Terraform, rollout come from nowhere
    expect(
      support(
        'Led the Kubernetes migration and Terraform rollout for the Playwright pipeline',
        [facts[2].text],
      ),
    ).toBeLessThan(0.5);
  });

  it('reads teams and team, React and react as one word', () => {
    expect(words('Teams using React')).toEqual(words('team react'));
  });
});

describe('checkResume', () => {
  it('counts a role’s project as support for a line citing the role', () => {
    const r = resume();
    const line =
      'Shipped features for an AI-powered consumer intelligence platform.';
    r.experience[0].bullets[0] = { text: line, fact_ids: [1] };
    const withAbout = facts.map((f) =>
      f.id === 1
        ? { ...f, about: 'An AI-powered consumer intelligence platform.' }
        : f,
    );
    const weak = (fs: typeof facts) =>
      checkResume(r, fs, []).weak.some((l) => l.text === line);
    expect(weak(facts)).toBe(true);
    expect(weak(withAbout)).toBe(false);
  });

  it('passes the example: every line rests on its facts', () => {
    const report = checkResume(resume(), facts, [['React'], ['Playwright']]);
    expect(report.weak).toEqual([]);
    expect(report.misplaced).toEqual([]);
    expect(report.mustHaves).toEqual({ met: 2, of: 2 });
    // 2 of 3 projects and achievements are cited; the meetup isn't.
    // Education is added by code, so it isn't counted
    expect(report.factsUsed).toEqual({ used: 2, of: 3 });
  });

  it('flags a line that says more than its facts', () => {
    const r = resume();
    r.experience[1].bullets[0].text =
      'Architected a micro-frontend platform adopted company-wide by twelve squads.';
    const report = checkResume(r, facts, []);
    expect(report.weak.map((l) => l.where)).toEqual([
      'Getty Images · bullet 1',
    ]);
  });

  it('flags an achievement filed under another company’s role', () => {
    const r = resume();
    // The Revuze pipeline, listed under Getty Images
    r.experience[1].bullets.push({
      text: 'Cut the Playwright pipeline from 90 to 40 minutes.',
      fact_ids: [3],
    });
    const report = checkResume(r, facts, []);
    expect(report.misplaced).toEqual([
      expect.objectContaining({
        where: 'Getty Images · bullet 2',
        names: 'revuze',
      }),
    ]);
  });

  it('matches a company as a whole word, not inside another', () => {
    const r = resume();
    r.experience[1].company = 'AI';
    // "maintained" holds "ai" but doesn't name the company
    r.experience[0].bullets[0].fact_ids = [7];
    const more = [
      ...facts,
      { id: 7, kind: 'achievement', text: 'Maintained the design system' },
    ];
    expect(checkResume(r, more, []).misplaced).toEqual([]);
  });

  it('counts a must-have met by any skill of its group', () => {
    expect(
      checkResume(resume(), facts, [['Vue', 'react'], ['GraphQL']]).mustHaves,
    ).toEqual({ met: 1, of: 2 });
  });
});

describe('summarize', () => {
  it('adds up one version, a refused answer counted apart', () => {
    const report = checkResume(resume(), facts, [['React']]);
    expect(
      summarize('tailor_resume/v1', [
        { report, attempts: 2, costUsd: 0.002 },
        { refused: 'llm_invalid_response', costUsd: 0.003 },
      ]),
    ).toMatchObject({
      jobs: 2,
      refused: 1,
      retried: 1,
      lines: 3,
      weak: 0,
      mustHaveRate: 1,
      costUsd: 0.005,
    });
  });
});
