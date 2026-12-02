# Report Runner UI

A React page for running the Eurotherm report automation for a chosen day. It does what
`D:\Ceiyone\ReportRunner` does: the same controls, the same server, and the same rules.

- Pick a date. The report day is fixed: 23:58 on the previous day to 23:58 on that day (IST, +05:30, 24-hour clock).
- See Reviewer's data range for SLS733(EUT-01), with a warning when the day is not fully inside it.
- Run, with or without a visible browser window, and stop after the current report.
- Follow progress: reports done out of 78, time used, estimated time left, current profile and channel, and recent activity.
- Clear a lock left by an interrupted run, and open the output folder.

Imports into Reviewer stay blocked. Re-running the same date reuses finished reports and continues
an unfinished run. Closing the page or the server window does not stop a run.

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

Requires Node.js and `npm install` once in this folder.

## How it connects

The page calls `/api/status`, `/api/run`, `/api/stop`, `/api/clear-lock` and `/api/open-folder`.
Vite forwards them to the server on 127.0.0.1:8780 (see `vite.config.js`). The server accepts
requests only from its own address. The proxy therefore presents this page's requests as
same-origin, and requests from any other website are still refused. The page polls every 3 s while
a run is active, and keeps retrying while the server cannot be reached.

The record, channels, shared-PDF rooms, workflow file and output folder are set in `server.py` and its
workflow file. The 23:58 day boundary is `DAY_CUT` in `server.py`; the server works out the range itself
and refuses a day that has not finished.

## Code

| Path | Purpose |
| --- | --- |
| `src/App.jsx` | Page layout and messages |
| `src/components/ReportDayCard.jsx` | Report date, browser option, Run/Stop, Clear lock |
| `src/components/ProgressCard.jsx` | Status badge, progress bar, activity, output folder |
| `src/hooks/useRunner.js` | Status polling and actions |
| `src/services/runner.js` | Requests to the server |
| `src/lib/time.js`, `src/lib/status.js` | Range, summary, progress and error text (no React; unit-tested) |

## Checks

```powershell
npm test        # unit tests (node:test)
npm run lint
npm run build
```
