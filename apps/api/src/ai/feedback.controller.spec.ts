import { feedbackBody } from './feedback.controller.js';

describe('feedback body', () => {
  it('takes agreeing, or disagreeing with Ready or Not yet', () => {
    expect(feedbackBody.parse({ agree: true })).toEqual({
      agree: true,
      comment: null,
    });
    expect(
      feedbackBody.parse({
        agree: false,
        myVerdict: 'not_yet',
        comment: '  Too senior  ',
      }),
    ).toEqual({ agree: false, myVerdict: 'not_yet', comment: 'Too senior' });
    // A blank comment is none
    expect(
      feedbackBody.parse({ agree: true, comment: '   ' }).comment,
    ).toBeNull();
  });

  it.each([
    ['disagreeing without a verdict', { agree: false }],
    ['Stretch as my own verdict', { agree: false, myVerdict: 'stretch' }],
    ['a comment too long', { agree: true, comment: 'x'.repeat(1001) }],
    ['no answer at all', {}],
  ])('refuses %s', (_, body) => {
    expect(feedbackBody.safeParse(body).success).toBe(false);
  });
});
