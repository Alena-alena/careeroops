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
- The header menu offers Light, Dark and System. System is stored as no `theme` key at all, and then the page follows the OS theme live.

## Pages and routes

- Routes are in `src/router.tsx`. One layout route renders `AppShell` (sidebar and header), and each page renders inside its `<Outlet />`.
- Pages live in `src/pages/`. To add one, create the page, add its route, and add a menu item to `NAV` in `src/components/app-sidebar.tsx`.
- Each page names its browser tab with `<PageTitle title="..." />`.
- The sidebar collapses to icons with the Collapse button at its bottom or Cmd/Ctrl+B. `localStorage['sidebar-collapsed']` remembers the choice.
- Desktop only for now: `index.html` sets a 1024px viewport, so phones show the desktop layout zoomed out. The shadcn sidebar in `src/components/ui/sidebar.tsx` has its mobile sheet and cookie removed.

## Components

shadcn/ui copies component source into `src/components/ui`, so the code is ours to edit. Add one from `apps/web`:

```bash
pnpm dlx shadcn@latest add dialog
```

Imports use the `@/` alias for `src/`. It is set in `vite.config.ts`, `tsconfig.app.json` and `tsconfig.json`.
