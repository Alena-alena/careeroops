import { agreement, flips, type Rated } from './fit-agreement.js';

const rated: Rated[] = [
  {
    assessmentId: 1,
    jobId: 10,
    title: 'A',
    aiVerdict: 'ready',
    mine: 'ready',
    comment: null,
  },
  {
    assessmentId: 2,
    jobId: 11,
    title: 'B',
    aiVerdict: 'not_yet',
    mine: 'ready',
    comment: 'undervalues lead work',
  },
  {
    assessmentId: 3,
    jobId: 12,
    title: 'C',
    aiVerdict: 'stretch',
    mine: 'stretch',
    comment: null,
  },
];

describe('agreement', () => {
  it('counts the verdicts that match mine, a failed call as a miss', () => {
    const v1 = {
      promptVersion: 'assess_fit/v1',
      verdicts: new Map([
        [10, 'ready'],
        [11, 'not_yet'],
        [12, 'stretch'],
      ] as const),
    };
    expect(agreement(rated, v1)).toEqual({
      promptVersion: 'assess_fit/v1',
      rated: 3,
      agreed: 2,
      failed: 0,
      rate: 2 / 3,
    });
    const v2 = {
      promptVersion: 'assess_fit/v2',
      verdicts: new Map([
        [10, 'ready'],
        [11, 'ready'],
        [12, null],
      ] as const),
    };
    expect(agreement(rated, v2)).toMatchObject({ agreed: 2, failed: 1 });
  });

  it('has no rate without ratings', () => {
    expect(
      agreement([], { promptVersion: 'v', verdicts: new Map() }).rate,
    ).toBeNull();
  });
});

describe('flips', () => {
  it('lists the jobs where the versions disagree, with my verdict', () => {
    const v1 = {
      promptVersion: 'v1',
      verdicts: new Map([
        [10, 'ready'],
        [11, 'not_yet'],
        [12, 'stretch'],
      ] as const),
    };
    const v2 = {
      promptVersion: 'v2',
      verdicts: new Map([
        [10, 'ready'],
        [11, 'ready'],
        [12, 'stretch'],
      ] as const),
    };
    expect(flips(rated, v1, v2)).toEqual([
      {
        jobId: 11,
        title: 'B',
        mine: 'ready',
        before: 'not_yet',
        after: 'ready',
        comment: 'undervalues lead work',
      },
    ]);
  });
});
