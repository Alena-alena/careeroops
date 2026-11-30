import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { latestModelRun, RUNS_DIR } from './eval-runs.js';

const fields = (role: number) => ({
  role,
  level: 1,
  workMode: 1,
  whereExact: 0.8,
  whereOverlap: 0.9,
  skills: { precision: 0.5, recall: 0.9, f1: 0.64 },
});

describe('latestModelRun', () => {
  it('reads the newest model run, ignoring baseline runs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'runs-'));
    const run = (name: string, body: object) =>
      writeFileSync(join(dir, name), JSON.stringify(body));
    run('2026-11-28T10-00-baseline.json', {
      at: 'x',
      postings: 20,
      fields: fields(0.5),
    });
    run('2026-11-29T15-22-model.json', {
      at: 'old',
      postings: 20,
      fields: fields(0.9),
    });
    run('2026-11-29T15-27-model.json', {
      at: '2026-11-29T15:27:45Z',
      model: 'gpt-6-luna',
      promptVersion: 'extract_job/v2',
      postings: 20,
      costUsd: 0.0055,
      fields: fields(0.95),
      baseline: fields(0.9),
    });
    run('2026-11-30T09-00-baseline.json', {
      at: 'y',
      postings: 20,
      fields: fields(0.1),
    });

    await expect(latestModelRun(dir)).resolves.toEqual({
      at: '2026-11-29T15:27:45Z',
      file: '2026-11-29T15-27-model.json',
      model: 'gpt-6-luna',
      promptVersion: 'extract_job/v2',
      postings: 20,
      costUsd: 0.0055,
      fields: fields(0.95),
      baseline: fields(0.9),
    });
  });

  it('answers null with no model run, no folder, or a broken file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'runs-'));
    await expect(latestModelRun(dir)).resolves.toBeNull();
    await expect(latestModelRun(join(dir, 'missing'))).resolves.toBeNull();
    writeFileSync(join(dir, '2026-11-29T15-27-model.json'), '{"at":');
    await expect(latestModelRun(dir)).resolves.toBeNull();
  });

  it('finds the runs committed with the code', async () => {
    const run = await latestModelRun(RUNS_DIR);
    expect(run?.promptVersion).toMatch(/^extract_job\//);
  });
});
