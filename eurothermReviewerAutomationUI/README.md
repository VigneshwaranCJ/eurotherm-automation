# Report Runner UI

The Report Runner page, built in React and TypeScript from the design prototype (`prototype/report-runner.html`) with the
same look. It drives the Eurotherm report automation through the Report Runner server
(`D:\Ceiyone\ReportRunner\server.py`).

Four tabs (`#/run`, `#/setup`, `#/reports`, `#/history`):

- **Run reports**: pick the report day (23:58 the previous day to 23:58 that day, IST), see Reviewer's data
  range and the readiness checks, run with or without a visible browser, stop after the current report,
  follow progress and activity, see the result, clear a stale lock and open the output folder.
- **Setup**: choose the input folder and the .uhh file. These are saved on the server. The other sections
  (Reviewer URL, record, output folder, channels, report settings, daily schedule) are **previews** marked
  "Preview". They are kept in this browser until the server supports them. The company logo is also kept in
  this browser.
- **Reports**: the current run or a day opened from History, with outcome, PDFs, duration and the
  statistics check. Download it as a PDF or print it. A date-range summary is also available. The server
  does not list a run's files yet, so the page points to the output folder.
- **History**: every run this browser has seen finish, kept in this browser because the server only knows
  the current run. Filter it, then download it as CSV or PDF, or print it.

Sign-in is a placeholder: the server has no accounts, so any name is accepted and nothing is sent.
Shortcuts: `Shift`+`R` run, `1`–`4` tabs, `?` help, `[` menu.

Imports into Reviewer stay blocked. Re-running the same date reuses finished reports and continues
an unfinished run. Closing the page or the server window does not stop a run.

The default company logo is `public/company-logo.png`, a copy of the Spinos Life Science logo (300 × 80 px) served with the page, so it works without internet. To change it, replace that file. A logo uploaded on the Setup page replaces it in that browser.

## Start

Double-click `Start.cmd`. It starts the Report Runner server (`D:\Ceiyone\ReportRunner\server.py`,
port 8780) minimized, then opens this page at http://127.0.0.1:5173.

To start it by hand, open two terminals:

```powershell
# 1. The server that starts and tracks runs
D:\Ceiyone\EurothermReviewerAutomationPython\.venv\Scripts\python.exe D:\Ceiyone\ReportRunner\server.py

# 2. This page
cd D:\Ceiyone\eurothermReviewerAutomationUI
npm run dev
```

Requires Node.js 23.6 or later (the tests run the `.ts` files directly) and `npm install` once in this folder.

## How it connects

The page calls `/api/status`, `/api/run`, `/api/stop`, `/api/clear-lock`, `/api/open-folder` and `/api/input`.
Vite forwards them to the server on 127.0.0.1:8780 (see `vite.config.ts`). The server accepts
requests only from its own address. The proxy therefore presents this page's requests as
same-origin, and requests from any other website are still refused. The page polls every 3 s while
a run is active, and keeps retrying while the server cannot be reached.

The record, channels, shared-PDF rooms, workflow file and output folder are set in `server.py` and its
workflow file. The 23:58 day boundary is `DAY_CUT` in `server.py`; the server works out the range itself
and refuses a day that has not finished.

## Code

| Path | Purpose |
| --- | --- |
| `src/App.tsx` | Page frame, shortcuts, tabs |
| `src/types.ts` | Shapes of the server status, settings, history entries and readiness checks |
| `src/state/app.tsx` | Shared state (`useApp`): server status, setup, history, navigation |
| `src/components/Shell.tsx` | Header, sidebar, footer, help, toast, sign-in, company logo |
| `src/pages/*.tsx` | Run, Setup, Reports and History tabs |
| `src/hooks/useRunner.ts` | Status polling and actions |
| `src/services/runner.ts` | Requests to the server |
| `src/services/local.ts` | What this browser keeps: preview settings, logo, sign-in name, run history |
| `src/lib/*.ts` | Time (IST), status text, readiness checks, channels, schedule, run filters, CSV/PDF export (no React; unit-tested) |
| `src/styles/app.css` | Tailwind setup and the prototype's styles (its demo-only controls removed) |

## Checks

```powershell
npm test           # unit tests (node:test, runs the .ts files directly)
npm run typecheck  # tsc, no output files
npm run lint
npm run build      # type-checks, then builds dist/
```

`src/lib` and `src/services` import each other with the `.ts` extension so that Node can run the tests
without a build step; components import without an extension.

## Styling (Tailwind CSS 4)

`src/styles/app.css` loads Tailwind's theme and utilities, but not its reset (preflight): the prototype's
own base styles decide how plain elements look. The prototype's classes sit in the `components` layer,
so a utility class added to an element overrides them.

The design tokens are Tailwind theme values, so utilities use the same colours: `bg-surface`, `bg-surface-2`,
`text-ink`, `text-muted`, `border-line`, `text-accent`, `bg-accent-soft`, `text-ok` / `bg-ok-bg` (also
`warn`, `bad`, `info`, `neutral`), `rounded-card`, `rounded-control`, `shadow-card`, `shadow-pop`,
`font-mono`. Spacing is Tailwind's 4px step, the same as `--sp-*`.

Do not give a new component class the name of a Tailwind utility (`fixed`, `hidden`, `grid`, `block`,
`grow`...): the utility would also apply and win.
