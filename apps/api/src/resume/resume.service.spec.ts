import example from '../ai/tailor-resume.example.json' with { type: 'json' };
import type { JobExtraction, TailoredResume } from '../ai/extraction.js';
import { editBody } from './resume.controller.js';
import { resumeContentSchema } from './resume-content.js';
import {
  askedLanguages,
  editProblem,
  refreshed,
  roleParts,
  toContent,
} from './resume.service.js';

const fact = (id: number, kind: string, text: string, about = '') => ({
  id,
  kind,
  text,
  about,
  skills: [],
});
const facts = [
  fact(1, 'role', 'Frontend Team Lead, Revuze', ' Revuze is an AI platform. '),
  fact(2, 'role', 'Senior Frontend Engineer, Getty'),
  fact(3, 'achievement', 'Cut the pipeline'),
  fact(4, 'project', 'Component library'),
  fact(5, 'education', 'BSc Computer Engineering, Chernihiv, 2012–2016'),
  fact(6, 'education', 'MSc Project Management, Kyiv, 2016–2018'),
  fact(7, 'language', 'Ukrainian, English, Polish'),
];

const extraction: JobExtraction = {
  role_family: 'frontend',
  level: ['senior'],
  work_mode: 'remote',
  allowed_countries: [],
  allowed_regions: ['EU'],
  salary: null,
  must_have: [['Angular'], ['English']],
  nice_to_have: [],
  summary: 'Senior Angular role.',
};
const job = { title: 'Senior Angular Developer', extraction };

const content = toContent(example.resume as TailoredResume, facts, job);

describe('toContent', () => {
  it('turns the model answer into a valid stored resume, sources kept', () => {
    expect(resumeContentSchema.parse(content)).toEqual(content);
    expect(content.summary.factIds).toEqual([1, 3, 4]);
    expect(content.experience[0]).toMatchObject({
      roleFactId: 1,
      company: 'Revuze',
      bullets: [{ factIds: [3] }],
    });
  });

  it('keeps what the job asks and the facts that show it', () => {
    expect(content.coverage).toEqual([
      { requirement: 'React', factIds: [4] },
      { requirement: 'Playwright', factIds: [3] },
      { requirement: 'Kubernetes', factIds: [] },
    ]);
    // An answer of an older prompt has none, and the resume none either
    const { coverage: _, ...older } = example.resume;
    expect(
      toContent(older as TailoredResume, facts, job).coverage,
    ).toBeUndefined();
  });

  it('keeps the skill groups, and every skill in their order', () => {
    expect(content.skillGroups).toEqual([
      { name: 'Frontend', skills: ['React', 'Angular'] },
      { name: 'Testing', skills: ['Playwright'] },
    ]);
    expect(content.skills).toEqual(['React', 'Angular', 'Playwright']);
  });

  it('copies each project and my education from the profile as written', () => {
    expect(content.experience.map((e) => e.about)).toEqual([
      'Revuze is an AI platform.',
      '',
    ]);
    // The latest degree first, as my CV lists them; no languages
    expect(content.other.map((o) => o.factId)).toEqual([6, 5]);
  });
});

it('keeps a section the model left without a title editable', () => {
  const r = structuredClone(example.resume) as TailoredResume;
  r.experience[0].title = '';
  expect(
    editBody.safeParse({ basedOnId: 1, content: toContent(r, facts, job) })
      .success,
  ).toBe(true);
});

describe('languages', () => {
  it('are left out when the job asks for none, or only for English', () => {
    expect(askedLanguages(job)).toEqual([]);
    expect(content.languages).toBeUndefined();
  });

  it('are listed when the job asks for one I speak', () => {
    const polish = {
      title: 'Frontend Developer',
      extraction: { ...extraction, nice_to_have: [['Polish']] },
    };
    expect(askedLanguages(polish)).toEqual(['Polish']);
    const r = toContent(example.resume as TailoredResume, facts, polish);
    expect(r.languages).toEqual([
      { text: 'Ukrainian, English, Polish', factId: 7 },
    ]);
    // German I don't speak: nothing to list
    const german = { ...polish, title: 'Frontend Developer (German C1)' };
    expect(
      toContent(example.resume as TailoredResume, facts.slice(0, 6), german)
        .languages,
    ).toBeUndefined();
  });
});

describe('roleParts', () => {
  it.each([
    [
      'Frontend Team Lead, Revuze Project via AllstarsIT, March 2025–Present',
      'Frontend Team Lead',
      'Revuze Project via AllstarsIT',
      'March 2025–Present',
    ],
    [
      'Senior Frontend Engineer, Getty Images, 2018 - 2025',
      'Senior Frontend Engineer',
      'Getty Images',
      '2018 - 2025',
    ],
    // A company with a comma in its name stays whole
    [
      'Developer, Acme, Inc., 2020 - now',
      'Developer',
      'Acme, Inc.',
      '2020 - now',
    ],
    // No dates: nothing is taken for them
    ['Frontend Team Lead, Revuze', 'Frontend Team Lead', 'Revuze', ''],
    ['Freelancer', 'Freelancer', '', ''],
  ])('reads "%s"', (text, title, company, dates) => {
    expect(roleParts(text)).toEqual({ title, company, dates });
  });
});

describe('refreshed', () => {
  it('takes each role, project and my education from the profile as it is now', () => {
    const now = facts.map((f) =>
      f.id === 1
        ? {
            ...f,
            text: 'Frontend Team Lead, Revuze, April 2025–Present',
            about: 'New about.',
          }
        : f,
    );
    const { content: fresh, dropped } = refreshed(content, now);
    expect(dropped).toBe(0);
    expect(fresh.experience[0]).toMatchObject({
      title: 'Frontend Team Lead',
      company: 'Revuze',
      dates: 'April 2025–Present',
      about: 'New about.',
      bullets: content.experience[0].bullets,
    });
    expect(fresh.summary).toEqual(content.summary);
    expect(fresh.other).toEqual(content.other);
    expect(resumeContentSchema.safeParse(fresh).success).toBe(true);
  });

  it('stops citing a fact I deleted, and drops a line left citing none', () => {
    const without = facts.filter((f) => f.id !== 3);
    const { content: fresh, dropped } = refreshed(content, without);
    const cited = fresh.experience.flatMap((e) =>
      e.bullets.flatMap((b) => b.factIds),
    );
    expect(cited).not.toContain(3);
    expect(fresh.summary.factIds).not.toContain(3);
    const before = content.experience.flatMap((e) => e.bullets).length;
    const after = fresh.experience.flatMap((e) => e.bullets).length;
    expect(before - after).toBe(dropped);
    // A requirement only that fact showed is shown by none now
    expect(fresh.coverage?.find((c) => c.requirement === 'Playwright')).toEqual(
      { requirement: 'Playwright', factIds: [] },
    );
    // A deleted role takes its section with it
    const noRole = refreshed(
      content,
      facts.filter((f) => f.id !== 2),
    );
    expect(noRole.content.experience.map((e) => e.roleFactId)).toEqual([1]);
  });
});

describe('editProblem', () => {
  it('lets me change the words', () => {
    const edited = structuredClone(content);
    edited.experience[0].bullets[0].text = 'Halved the test pipeline time.';
    edited.skills = ['React'];
    expect(editProblem(edited, facts)).toBeNull();
  });

  it('refuses a fact my profile no longer holds', () => {
    expect(editProblem(content, facts.slice(0, 4))).toMatch(
      /Facts 6, 5 are no longer/,
    );
  });

  it('refuses a section on a fact that is not a role, or twice', () => {
    const notRole = structuredClone(content);
    notRole.experience[1].roleFactId = 4;
    expect(editProblem(notRole, facts)).toMatch(/not a role/);
    const twice = structuredClone(content);
    twice.experience[1].roleFactId = 1;
    expect(editProblem(twice, facts)).toMatch(/two sections/);
  });

  it('refuses showing a fact as another kind', () => {
    const wrong = structuredClone(content);
    wrong.other[0].kind = 'certification';
    expect(editProblem(wrong, facts)).toMatch(/is education/);
  });
});

describe('edit body', () => {
  it('needs the version it started from and a whole resume', () => {
    expect(editBody.safeParse({ basedOnId: 3, content }).success).toBe(true);
    expect(editBody.safeParse({ content }).success).toBe(false);
    const noSource = structuredClone(content);
    noSource.experience[0].bullets[0].factIds = [];
    expect(
      editBody.safeParse({ basedOnId: 3, content: noSource }).success,
    ).toBe(false);
  });
});
