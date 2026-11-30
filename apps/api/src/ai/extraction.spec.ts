import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LEVELS, ROLES } from '../eval/baseline.js';
import example from './extract-job.example.json' with { type: 'json' };
import fitExample from './assess-fit.example.json' with { type: 'json' };
import {
  assessFitResponseSchema,
  extractJobResponseSchema,
  jobExtractionSchema,
  parseCvResponseSchema,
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
