import { parseBoardLink } from './board-link.js';

describe('parseBoardLink', () => {
  it.each([
    ['https://job-boards.greenhouse.io/vercel', 'greenhouse', 'vercel'],
    ['https://boards.greenhouse.io/wizinc/jobs/4567', 'greenhouse', 'wizinc'],
    [
      'https://boards.greenhouse.io/embed/job_board?for=sourcegraph91',
      'greenhouse',
      'sourcegraph91',
    ],
    [
      'https://boards-api.greenhouse.io/v1/boards/stripe/jobs',
      'greenhouse',
      'stripe',
    ],
    ['jobs.lever.co/snaplogic/28907abc', 'lever', 'snaplogic'],
    ['https://jobs.ashbyhq.com/ElevenLabs/c7d5', 'ashby', 'elevenlabs'],
    ['  https://jobs.ashbyhq.com/mistral.ai  ', 'ashby', 'mistral.ai'],
    [
      'jobs.lever.co/snaplogic/1?utm_source=https://news.example',
      'lever',
      'snaplogic',
    ],
  ])('reads %s', (link, provider, boardId) => {
    expect(parseBoardLink(link)).toEqual({ provider, boardId });
  });

  it.each([
    ['a company careers page', 'https://stripe.com/jobs'],
    ['a board host with no board', 'https://job-boards.greenhouse.io/'],
    [
      'an embed link with no board',
      'https://boards.greenhouse.io/embed/job_board',
    ],
    ['an API URL that is not a board', 'https://boards-api.greenhouse.io/v2/x'],
    ['a board ID with odd characters', 'https://jobs.lever.co/%3Cscript%3E'],
    ['text that is not a link', 'not a link at all'],
    ['another scheme', 'ftp://jobs.lever.co/snaplogic'],
  ])('returns null for %s', (_, link) => {
    expect(parseBoardLink(link)).toBeNull();
  });
});
