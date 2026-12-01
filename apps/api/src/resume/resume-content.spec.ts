import {
  citedFactIds,
  resumeContentSchema,
  type ResumeContent,
} from './resume-content.js';

const content: ResumeContent = {
  headline: 'Senior Frontend Engineer',
  summary: {
    text: 'Frontend lead with a decade of Angular and React.',
    factIds: [1, 2],
  },
  experience: [
    {
      roleFactId: 1,
      title: 'Frontend Team Lead',
      company: 'Revuze',
      dates: 'March 2025 – Present',
      bullets: [
        {
          text: 'Cut the visual test pipeline from 90 to 40 minutes.',
          factIds: [3],
        },
      ],
    },
  ],
  skillGroups: [{ name: 'Frontend', skills: ['Angular', 'React'] }],
  skills: ['Angular', 'React'],
  other: [{ kind: 'education', text: 'MSc Computer Science', factId: 9 }],
};

describe('resume content', () => {
  it('lists every fact the resume cites, once', () => {
    expect([...citedFactIds(content)].sort((a, b) => a - b)).toEqual([
      1, 2, 3, 9,
    ]);
  });

  it('refuses a bullet with no source', () => {
    const bad = structuredClone(content);
    bad.experience[0].bullets[0].factIds = [];
    expect(resumeContentSchema.safeParse(bad).success).toBe(false);
    expect(resumeContentSchema.safeParse(content).success).toBe(true);
  });

  it('still reads a resume made before skill groups and projects', () => {
    const old = structuredClone(content);
    delete old.skillGroups;
    expect(resumeContentSchema.safeParse(old).success).toBe(true);
  });
});
