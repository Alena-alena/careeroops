# CareerOops web

React + TypeScript app built with Vite, styled with Tailwind CSS v4 and shadcn/ui.

## Commands

From the repo root:

```bash
pnpm dev:web                              # dev server on http://localhost:5173
pnpm --filter @careeroops/web build       # type-check and build to dist/
pnpm --filter @careeroops/web lint        # oxlint
```

## Theme

- Colors and fonts are the Meadow tokens from the prototype, in `src/index.css`:
  - `:root` and `.dark` hold the values under shadcn's variable names, plus `ok`, `warn`, `bad`, `ai` and `faint`;
  - `@theme inline` turns them into classes such as `bg-primary` and `text-ok`.
- Use these semantic classes, not raw palette colors like `bg-green-700`, so both themes work.
- Dark mode is the `dark` class on `<html>`. The inline script in `index.html` sets it before the first paint from `localStorage.theme`, or from the system setting. `src/lib/theme.ts` switches it.
- The theme menu at the bottom of the sidebar offers Light, Dark and System. System is stored as no `theme` key at all, and then the page follows the OS theme live.

## Pages and routes

- Routes are in `src/router.tsx`. One layout route renders `AppShell` (sidebar and header), and each page renders inside its `<Outlet />`.
- Pages live in `src/pages/`. To add one, create the page, add its route, and add a menu item to `NAV` in `src/components/app-sidebar.tsx`.
- Each page names its browser tab with `<PageTitle title="..." />`.
- The sidebar collapses to icons with the Collapse button at its bottom or Cmd/Ctrl+B. `localStorage['sidebar-collapsed']` remembers the choice.
- Desktop only for now: `index.html` sets a 1024px viewport, so phones show the desktop layout zoomed out. `src/components/ui/sidebar.tsx` is edited to match, so don't re-add it with `shadcn add`.

## API

- The app calls the API on relative paths such as `/api/health`. In dev, Vite proxies `/api` to `http://localhost:${PORT}`, with `PORT` taken from the repo-root `.env`, so there is no CORS to set up.
- Server data is loaded with `useQuery` from TanStack Query. The one `QueryClient` lives in `src/main.tsx`.
- Requests go through `api()` in `src/lib/api.ts`: JSON in and out, and a non-2xx answer becomes an `ApiError` carrying the API's own message, which pages show as is.
- Each feature keeps its API types and calls in one file, such as `src/lib/sources.ts`. The types mirror the API's by hand, with a comment naming the API file; keep them in step when the API changes.
- Every query about jobs has a key under `['jobs']` (`jobsKey` in `src/lib/jobs.ts`): the feed pages, the facets and each job page. One `invalidateQueries({ queryKey: jobsKey })` after a status change or a sync refreshes them all.
- The daily radar lives on the API: "Sync all now" and "Retry now" start a run there (`useRadar()` in `src/hooks/use-radar.ts`), which polls `GET /api/radar/latest` while it runs and refreshes the sources and the feed when it ends. `RadarBanner` shows the run's state on the feed and the Sources page, as the prototype's sync banner.
- Writes use `useMutation`. After one, either put the returned object in the cache with `setQueryData` (the pause switch) or refetch with `invalidateQueries` (add, sync, delete).
- The status at the bottom of the sidebar polls `/api/health`. To see it green, run `pnpm dev` from the repo root: it starts Postgres, the API and this app together.

## Look

- The design is the prototype (`careeroops-proto.html`): match it unless there is a reason not to, and say the reason in the pull request.
- Its building blocks are class strings in `src/lib/styles.ts`: `CARD`, `CARD_LOW`, `PILL`, `BTN`/`BTN_SM` with `BTN_PLAIN`/`BTN_ON`, `INPUT`, `LINK_BTN` and `SEG`. Use them instead of writing the same classes again.
- `Button` and `Badge` in `src/components/ui` are restyled to the prototype's `.btn` and `.pill`, so ordinary buttons need no extra classes. Their `ghost` variant and icon sizes stay shadcn's, for the sidebar.
- Tables (`src/components/ui/table.tsx`) have the prototype's small uppercase headers and no row hover.
- Text is drawn with the browser's own smoothing, as in the prototype. shadcn's `antialiased` on `body` turns off subpixel smoothing on macOS and makes Inter look thinner at the same weight, so it is gone (`src/index.css`).
- Links are accent and underlined, as the browser draws them in the prototype; buttons (`BTN_*`), menus and job titles turn the line off with `no-underline`. Focus is the prototype's 2px accent outline.

## Components

shadcn/ui copies component source into `src/components/ui`, so the code is ours to edit. Add one from `apps/web`:

```bash
pnpm dlx shadcn@latest add dialog
```

Imports use the `@/` alias for `src/`. It is set in `vite.config.ts`, `tsconfig.app.json` and `tsconfig.json`.

## Feed

- `/feed` (`src/pages/feed-page.tsx`) lists open jobs newest first, or best fit first (the sort select), 20 at a time.
  - It uses `useInfiniteQuery`: "Show more" passes the API's `nextCursor` back.
  - `keepPreviousData` keeps the old cards, dimmed, while a new filter loads.
- `/feed/:id` (`src/pages/job-page.tsx`) is one job: the posting text, my status, my note, and a link to the original.
- Filters live in the page URL (`src/lib/feed-filters.ts`, `src/hooks/use-feed-filters.ts`):
  - a link shows exactly what it says, and Back undoes a filter;
  - localStorage remembers the last ones, so opening the feed from the sidebar restores them.
  - The URL uses short names (`company`, `new=1`); `toApiParams()` turns them into the API's.
- Counts on the filters come from `GET /api/jobs/facets`, fetched with the same filters.
- The fit counted by code (`src/components/jobs/fit.tsx`, on the card and the job page): the score coloured by its band until the AI verdict exists (70+ green, 40+ amber), a location pill only when the location is off or unclear, "Filtered by a rule" with the reason, and the posting's skills with my level (✓ strong, ½ some, – missing, the main gap marked). Saving the profile refreshes the feed, since every score changed.
- Status buttons and the note save through `useSaveApplication`.
  - It is optimistic: every card and the job page change at once, and on an error the old value comes back and the API's message is shown.
  - Each save sends only the field it changes, built from the cache when it runs, and the saves of one job run in order (mutation `scope`): a status click can't overwrite a note saved a moment before.
- Links from job boards go into `href` only through `safeUrl()`: http(s) only, never `javascript:`.
