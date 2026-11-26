# Starting companies

Fifteen companies from the [a16z portfolio](https://a16z.com/portfolio/), picked for AI, developer tools and roles open to remote work or Poland. They are the test data for M1: the source check, the Greenhouse adapter and the first syncs.

Checked on 2026-11-26 through each board's public API. "Jobs" is the number of open postings that day. "Poland / remote" counts postings whose location mentions Poland (or a Polish city) and remote work. Greenhouse and Lever give one location string; for Ashby the count also uses its remote flag and secondary locations, so Ashby boards can look more remote-friendly.

## Supported boards

| Company | ATS | Board ID | Careers link | Jobs | Poland / remote | Notes |
|---|---|---|---|---|---|---|
| Databricks | Greenhouse | `databricks` | https://www.databricks.com/company/careers | 882 | 0 / 80 | Largest board; job links go to databricks.com with `gh_jid` |
| Stripe | Greenhouse | `stripe` | https://stripe.com/jobs | 768 | 4 / 112 | Job links go to stripe.com with `gh_jid` |
| Samsara | Greenhouse | `samsara` | https://www.samsara.com/company/careers | 299 | 2 / 255 | Job links go to samsara.com |
| Fivetran | Greenhouse | `fivetran` | https://www.fivetran.com/careers | 201 | 0 / 49 | 17 postings mention EMEA |
| Asana | Greenhouse | `asana` | https://asana.com/jobs | 109 | 25 / 3 | Warsaw office |
| Wiz | Greenhouse | `wizinc` | https://www.wiz.io/careers | 98 | 0 / 51 | Board ID differs from the name (`wiz` is an empty Ashby board) |
| Starburst | Greenhouse | `starburst` | https://www.starburst.io/careers/ | 36 | 4 / 0 | |
| Sourcegraph | Greenhouse | `sourcegraph91` | https://sourcegraph.com/jobs | 7 | 0 / 7 | Board ID can't be guessed from the name |
| PlanetScale | Greenhouse | `planetscale` | https://planetscale.com/careers | 7 | 0 / 4 | Small board |
| Netlify | Greenhouse | `netlify` | https://www.netlify.com/careers/ | 5 | 0 / 5 | Smallest Greenhouse board here |
| ElevenLabs | Ashby | `elevenlabs` | https://elevenlabs.io/careers | 114 | 31 / 99 | Job links use `ElevenLabs`; the API ignores case |
| Mistral AI | Ashby | `mistral.ai` | https://mistral.ai/careers | 266 | 17 / 103 | The careers page links to Ashby; a Lever board `mistral` answers 404. The board ID contains a dot |
| Resend | Ashby | `resend` | https://resend.com/careers | 11 | 0 / 11 | All remote, 5 mention EMEA |
| SnapLogic | Lever | `snaplogic` | https://www.snaplogic.com/company/careers | 8 | 0 / 0 | The only Lever board found; careers site returns 403 to scripts |

## Unsupported

| Company | Careers link | Notes |
|---|---|---|
| Revolut | https://www.revolut.com/careers | Own careers site that answers 403 to scripts; no board found on Greenhouse, Lever or Ashby under the obvious IDs (`revolut`, `revolutltd`). Offices in Poland. Kept to test the "unsupported" answer |

## What this list shows for the schema

- Most of the AI startups checked here use Ashby, not Greenhouse. Greenhouse still has the largest boards, so it stays the first adapter, and Ashby should come right after it.
- A board ID is not always the company name (`wizinc`, `sourcegraph91`, `mistral.ai`), so it has to be read from a link, not guessed.
- A company can change its ATS, and an old board link then answers 404. A company and its source are separate records, and a source can stop working while the company stays.
- Some boards link postings to the company's own site (`gh_jid` in the URL) instead of the ATS page. The apply link comes from the API, not from a URL pattern.
- Locations are free text ("Remote", "EMEA", city lists), so matching "Poland or remote" needs normalising later.

## How to check a board

```bash
curl -s https://boards-api.greenhouse.io/v1/boards/<id>/jobs | python3 -c "import json,sys; print(len(json.load(sys.stdin)['jobs']))"
curl -s "https://api.lever.co/v0/postings/<id>?mode=json" | python3 -c "import json,sys; print(len(json.load(sys.stdin)))"
curl -s https://api.ashbyhq.com/posting-api/job-board/<id> | python3 -c "import json,sys; print(len(json.load(sys.stdin)['jobs']))"
```

A board that doesn't exist answers 404 on all three.
