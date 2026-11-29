import example from '../ai/extract-job.example.json' with { type: 'json' };
import type { JobExtraction } from '../ai/extraction.js';
import { score, type LabelledJob } from './metrics.js';
import { toReading, UNREAD } from './model-reader.js';

const data = example.data as JobExtraction;

describe('toReading', () => {
  it('puts the model reading in the shape the metrics compare', () => {
    expect(
      toReading({
        ...data,
        role_family: 'frontend',
        level: ['mid', 'senior'],
        allowed_countries: ['Poland'],
        allowed_regions: ['Baltic States'],
        must_have: [['React', 'Vue'], ['TypeScript']],
      }),
    ).toEqual({
      role: 'frontend',
      level: 'mid|senior',
      workMode: 'remote',
      where: ['Estonia', 'Latvia', 'Lithuania', 'Poland'],
      // Every alternative counts as found
      mustHave: ['React', 'Vue', 'TypeScript'],
    });
  });

  it('scores a level range and alternatives as the labels write them', () => {
    const job: LabelledJob = {
      id: 1,
      company: 'Acme',
      title: 'Middle/Senior Frontend Engineer',
      location: 'Remote · Poland',
      text: '',
      label: {
        role: 'frontend',
        level: 'senior|mid',
        workMode: 'remote',
        where: ['Poland'],
        mustHave: ['React | Vue', 'TypeScript'],
      },
    };
    const reading = toReading({
      ...data,
      role_family: 'frontend',
      level: ['mid', 'senior'],
      allowed_countries: ['Poland'],
      allowed_regions: [],
      must_have: [['Vue'], ['TypeScript']],
    });
    const { fields } = score([job], () => reading);
    expect(fields).toMatchObject({ role: 1, level: 1, whereExact: 1 });
    expect(fields.skills).toMatchObject({ precision: 1, recall: 1 });
  });

  it('counts a posting the model failed to read as wrong on every field', () => {
    const job: LabelledJob = {
      id: 1,
      company: 'Acme',
      title: 'Recruiter',
      location: null,
      text: '',
      label: {
        role: 'non_tech',
        level: 'unstated',
        workMode: 'unstated',
        where: ['Not stated'],
        mustHave: ['Recruiting'],
      },
    };
    const { fields } = score([job], () => UNREAD);
    expect(fields).toMatchObject({
      role: 0,
      level: 0,
      workMode: 0,
      whereExact: 0,
    });
    expect(fields.skills.recall).toBe(0);
  });
});
