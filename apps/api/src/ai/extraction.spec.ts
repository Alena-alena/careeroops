import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LEVELS, ROLES } from '../eval/baseline.js';
import example from './extract-job.example.json' with { type: 'json' };
import fitExample from './assess-fit.example.json' with { type: 'json' };
import resumeExample from './tailor-resume.example.json' with { type: 'json' };
import {
  assessFitResponseSchema,
  extractJobResponseSchema,
  jobExtractionSchema,
  parseCvResponseSchema,
  tailoredResumeSchema,
  tailorResumeResponseSchema,
} from './extraction.js';
import cvExample from './parse-cv.example.json' with { type: 'json' };

describe('the contract with the AI service', () => {
  it('accepts the shared example (services/ai checks the same file)', () => {
    expect(extractJobResponseSchema.parse(example)).toEqual(example);
  });

  it('accepts the shared parse-cv example (services/ai checks it too)', () => {
    expect(parseCvResponseSchema.parse(cvExample)).toEqual(cvExample);
  });

  it('accepts the shared assess-fit example (services/ai checks it too)', () => {
    expect(assessFitResponseSchema.parse(fitExample)).toEqual(fitExample);
  });

  it('names the same roles and levels as the eval baseline', () => {
    const shape = jobExtractionSchema.shape;
    expect(shape.role_family.options).toEqual([...ROLES]);
    expect(shape.level.element.options).toEqual([...LEVELS]);
  });

  it('is the file the Python test reads', () => {
    const python = readFileSync(
      resolve(
        import.meta.dirname,
        '../../../../services/ai/tests/test_contract.py',
      ),
      'utf8',
    );
    expect(python).toContain('apps/api/src/ai/extract-job.example.json');
    // The other examples sit next to it, by name
    expect(python).toContain('"parse-cv.example.json"');
    expect(python).toContain('"assess-fit.example.json"');
    expect(python).toContain('"tailor-resume.example.json"');
  });

  it('refuses what the AI service never sends', () => {
    const data = example.data;
    for (const wrong of [
      { ...data, level: [] },
      { ...data, level: ['mid', 'senior', 'staff'] },
      { ...data, must_have: [[]] },
      { ...data, salary: { ...data.salary, currency: 'euro' } },
      { ...data, summary: 'x'.repeat(401) },
      { ...data, salary: { ...data.salary, min: 50, max: 10 } },
      { ...data, salary: { ...data.salary, min: null, max: null } },
      { ...data, extra: true },
    ]) {
      expect(jobExtractionSchema.safeParse(wrong).success).toBe(false);
    }
    expect(
      extractJobResponseSchema.safeParse({ ...example, extra: 1 }).success,
    ).toBe(false);
    for (const salary of [
      { ...data.salary, min: null },
      { ...data.salary, max: null },
    ]) {
      expect(jobExtractionSchema.safeParse({ ...data, salary }).success).toBe(
        true,
      );
    }
  });
});

describe('the tailor-resume contract', () => {
  it('reads the example the Python service is tested against', () => {
    const parsed = tailorResumeResponseSchema.parse(resumeExample);
    expect(parsed.resume?.experience[0].bullets[0].fact_ids).toEqual([3]);
  });

  it('refuses a bullet with no source, and a field the service never sends', () => {
    const resume = structuredClone(resumeExample.resume);
    resume.experience[0].bullets[0].fact_ids = [];
    expect(tailoredResumeSchema.safeParse(resume).success).toBe(false);
    expect(
      tailoredResumeSchema.safeParse({ ...resumeExample.resume, name: 'x' })
        .success,
    ).toBe(false);
  });
});
