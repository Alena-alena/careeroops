import example from '../ai/tailor-resume.example.json' with { type: 'json' };
import type { TailoredResume } from '../ai/extraction.js';
import { editBody } from './resume.controller.js';
import { resumeContentSchema } from './resume-content.js';
import { editProblem, toContent } from './resume.service.js';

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

const content = toContent(example.resume as TailoredResume, facts);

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
    editBody.safeParse({ basedOnId: 1, content: toContent(r, facts) }).success,
  ).toBe(true);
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
