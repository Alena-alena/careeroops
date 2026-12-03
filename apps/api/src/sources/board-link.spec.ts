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
    // Boards hosted in the EU
    ['https://jobs.eu.lever.co/xtb/12ab', 'lever_eu', 'xtb'],
    [
      'https://job-boards.eu.greenhouse.io/polyai/jobs/5032627101',
      'greenhouse',
      'polyai',
    ],
    ['https://jobs.ashbyhq.com/ElevenLabs/c7d5', 'ashby', 'elevenlabs'],
    ['  https://jobs.ashbyhq.com/mistral.ai  ', 'ashby', 'mistral.ai'],
    [
      'jobs.lever.co/snaplogic/1?utm_source=https://news.example',
      'lever',
      'snaplogic',
    ],
    // An aggregator: the search is the boardId, in one canonical spelling
    [
      'https://himalayas.app/jobs/api/search?q=TypeScript&country=pl&sort=recent&page=3',
      'himalayas',
      'q=typescript&country=PL',
    ],
    [
      'himalayas.app/jobs/api/search?seniority=Senior,Mid-level&country=Poland',
      'himalayas',
      'country=Poland&seniority=Mid-level%2CSenior',
    ],
    // Systems common in Europe: a subdomain per company, or Workable's path
    [
      'https://acme.jobs.personio.de/job/2908467?language=en',
      'personio',
      'acme',
    ],
    ['acme-gmbh.jobs.personio.com', 'personio', 'acme-gmbh'],
    [
      'https://career.teamtailor.com/jobs/8796302-technology-partnerships-manager',
      'teamtailor',
      'career',
    ],
    ['https://Skroutz.Teamtailor.com/jobs.rss', 'teamtailor', 'skroutz'],
    ['https://apply.workable.com/skroutz/j/00C85BAC46/', 'workable', 'skroutz'],
    [
      'https://apply.workable.com/api/v1/widget/accounts/blueground?details=true',
      'workable',
      'blueground',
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
    // Every remote job on the site: too wide to be a source
    [
      'a Himalayas search with no keywords or country',
      'https://himalayas.app/jobs/api/search?seniority=Senior',
    ],
    ['a Himalayas site page', 'https://himalayas.app/jobs/countries/poland'],
    // A Workable short link names no account
    ['a Workable job short link', 'https://apply.workable.com/j/00C85BAC46'],
    ['Teamtailor’s own site', 'https://www.teamtailor.com/en/'],
    ['the Teamtailor app', 'https://app.teamtailor.com/companies/x'],
    ['Personio’s own site', 'https://www.personio.de/karriere/'],
    // The other job sites: a search needs something to search for
    [
      'a Remotive search for everything',
      'https://remotive.com/api/remote-jobs',
    ],
    ['a Remote OK feed with no tag', 'https://remoteok.com/api'],
    [
      'an Arbeitnow feed with no filter',
      'https://www.arbeitnow.com/api/job-board-api?remote=true',
    ],
    ['a We Work Remotely page', 'https://weworkremotely.com/remote-jobs/x'],
    // Dropped on 3 Dec 2026: its feed is no source any more
    [
      'a We Work Remotely feed',
      'https://weworkremotely.com/categories/remote-front-end-programming-jobs.rss',
    ],
    ['a Jobicy job page', 'https://jobicy.com/jobs/165217-engineer'],
    ['a Djinni job page', 'https://djinni.co/jobs/859174-senior-frontend/'],
    ['a Djinni search with no keywords', 'https://djinni.co/jobs/?region=eu'],
  ])('returns null for %s', (_, link) => {
    expect(parseBoardLink(link)).toBeNull();
  });
});

describe('parseBoardLink, job-site searches', () => {
  it.each([
    [
      'https://remotive.com/api/remote-jobs?search=React%20Native&category=software-dev&limit=5',
      'remotive',
      'search=react+native&category=software-dev',
    ],
    [
      'https://jobicy.com/api/jobs?count=100&industry=engineering&geo=Europe&tag=react,typescript',
      'jobicy',
      'tag=react%2Ctypescript&geo=europe&industry=engineering',
    ],
    ['https://jobicy.com/api/v2/remote-jobs?tag=react', 'jobicy', 'tag=react'],
    [
      'https://djinni.co/jobs/?all_keywords=Angular%20TypeScript&exp_level=5y&exp_level=3y&page=2',
      'djinni',
      'all_keywords=angular+typescript&exp_level=3y%2C5y',
    ],
    [
      'djinni.co/jobs/?primary_keyword=Angular&employment=remote',
      'djinni',
      'primary_keyword=angular&employment=remote',
    ],
    ['https://remoteOK.com/api?tag=React', 'remoteok', 'tag=react'],
    [
      'https://www.arbeitnow.com/api/job-board-api?page=3&remote=true&q=Frontend',
      'arbeitnow',
      'q=frontend&remote=true',
    ],
    [
      'https://jobs.workable.com/api/v1/jobs?location=Poland&query=React&pageToken=abc',
      'workable_search',
      'query=react&location=poland',
    ],
    [
      'https://jobs.workable.com/search?query=AI%20engineer&location=Poland&workplace=remote',
      'workable_search',
      'query=ai+engineer&location=poland&workplace=remote',
    ],
  ])('reads %s as one canonical search', (link, provider, boardId) => {
    expect(parseBoardLink(link)).toEqual({ provider, boardId });
  });
});

it('needs words for a Workable search: a place alone is the whole site', () => {
  expect(
    parseBoardLink('https://jobs.workable.com/api/v1/jobs?location=Poland'),
  ).toBeNull();
});
