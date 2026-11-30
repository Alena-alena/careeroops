import { changes, rightFields } from './compare.js';
import type { JobResult } from './metrics.js';

const result = (id: number, over: Partial<JobResult> = {}): JobResult => ({
  id,
  title: `Job ${id}`,
  role: ['frontend', 'frontend'],
  level: ['mid|senior', 'senior|mid'],
  workMode: ['remote', 'remote'],
  where: { expected: ['Poland'], got: ['Poland'], overlap: 1 },
  skills: { missed: [], extra: [] },
  ...over,
});

describe('comparing two readers posting by posting', () => {
  it('counts a field right as the metrics do', () => {
    expect([...rightFields(result(1))]).toEqual([
      'role',
      'level',
      'work format',
      'where from',
      'must-haves',
    ]);
    const wrong = rightFields(
      result(1, {
        level: ['senior', 'mid'],
        skills: { missed: [], extra: ['Jira'] },
      }),
    );
    expect(wrong.has('level')).toBe(false);
    // An extra skill makes the must-haves wrong for this view
    expect(wrong.has('must-haves')).toBe(false);
  });

  it('lists what the second reader fixed and broke, and skips postings that agree', () => {
    const before = [
      result(1, { role: ['frontend', 'backend'] }),
      result(2),
      result(3),
      result(4),
    ];
    const after = [
      result(1),
      result(2, { workMode: ['remote', 'hybrid'] }),
      result(3),
      // Posting 4 failed with the second reader: not a change of field
    ];
    expect(changes(before, after)).toEqual([
      { id: 1, title: 'Job 1', fixed: ['role'], broken: [] },
      { id: 2, title: 'Job 2', fixed: [], broken: ['work format'] },
    ]);
  });
});
