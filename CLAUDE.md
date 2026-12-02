# Thermodrain Work Tracker

A work-management tracker in the style of monday.com, built for Thermoset Poly Products (I) Pvt. Ltd. / THERMODRAIN®.
It started as a single self-contained `index.html` with no build step and no dependencies other than the Google Font Figtree.

## Run it
Open `index.html` in a browser, or serve the folder (`npx serve .`).
In standalone mode, data is saved to `localStorage` (key `tdt-local`). On first load, sample data fills the tracker (see `SEED` in the script).
To clear the data, run `localStorage.removeItem('tdt-local')` and reload.

## Features
- **Boards** listed in the sidebar. Each board has colour-coded **groups**, and each group holds **items**.
- **Main table**: inline-edit the name, owner, due date and notes. Status and priority are pills that open a picker. Drag the ⠿ grip to move an item to another group. Each group shows a status bar, and groups can collapse.
- **Kanban**: one column per status. Drag a card to change its status.
- **Dashboard**: % complete, open / overdue / stuck counts, progress by group, workload by owner and an overdue list.
- **Ask Claude** panel (top right): questions about all boards, and adding/updating tasks, via the Apps Script.
- **Weekly report**: Monday–Sunday weeks, with Prev/Next and a choice of this board or all boards. It lists items completed, due this week, carried-over overdue items, blocked/waiting items, next week's deadlines and a table by owner. **Copy report** gives a text version formatted for WhatsApp.
- Search, filter by person and status, undo after deleting, and "Copy table for Excel / Sheets".

## Data model
```
board: { id, name, order, sample?, groups: [{ id, name, color }] }
item:  { id, board, group, name, owner, status, priority, due, notes, order, created, doneAt }
```
- `status` is one of: Not started · Working on it · Waiting · Stuck · Done
- `priority` is one of: Critical · High · Medium · Low · "" (none)
- Dates are `YYYY-MM-DD` strings. `doneAt` is set automatically inside `patch()` when the status changes to Done, and cleared when it changes back. `created` is set in `addItem()`.
- Logo: `logo.png` (navy wordmark, cropped from the uploaded PNG). The UI uses a white background throughout, sidebar included.
- **Google Sheet database**: "Thermodrain Work Tracker — Database" (https://docs.google.com/spreadsheets/d/18ZrHMq3KYtOfxrfGQlAlVW9fKmPWV1qq-NQOcGPzXRc/edit). Tabs: `Items` (one row per item, same fields as above plus `board_name` / `group_name`), `Boards`, `Groups` (`board`, `name`, `color`, `position`), `Team` (name, role, email) and `Lists` (statuses and priorities with colours; `Items` dropdowns read from here). - All writes go through `put / patch / drop`. Each updates the in-memory `DB` and the browser copy, and when connected queues the change for the sheet.

## Google Sheet sync
- Backend: `apps-script/Code.gs`, a Google Apps Script bound to the sheet and deployed as a web app (setup steps for people: `apps-script/SETUP.md`).
  - `GET <url>?k=KEY` returns `{ok, boards, items, team}`. `POST <url>?k=KEY` with body `{ops:[{op:'put'|'drop', table:'items'|'boards', rec|id}]}` applies the ops under a script lock and returns the same full payload.
  - Boards are stored as a `Boards` row plus one `Groups` row per group. The script fills the readable `board_name` / `group_name` columns and sorts rows on every write.
  - Rows typed into the sheet without an `id` are given one on the next read (matched to a board/group by name).
  - Text starting with `= + - @` is written with a leading `'` so it can't become a formula.
  - The connection key lives in Script Properties (`TEAM_KEY`). The sheet menu "Work Tracker" shows or resets it.
- Client (in `index.html`, "Sync" section): `localStorage` keys `tdt-api` ({url, key}), `tdt-queue` (unsent ops) and `tdt-local` (last copy of the data).
  - `runSync()` sends the queue in one POST, or does a GET when the queue is empty. It runs 0.5 s after each write, every 20 s while the tab is visible, and every 15 s while offline.
  - `applyRemote()` replaces `DB` with the sheet's data, but never while changes are still queued or a table cell has focus.
  - Conflicts are last write wins, per record.
- Weekly email (end of `Code.gs`): `setupWeeklyEmail()` makes one time trigger (Monday, 08:40 IST ±15 min) for `sendWeeklyReport()`, which emails `REPORT_TO` (default dhruv@frpmanholecover.com) via `MailApp`. `buildWeeklyReport_()` mirrors the app's report, but "completed" covers last week (Monday morning send). The sheet menu also has a test send and on/off.
- Claude (end of `Code.gs`): `claude_()` calls the Messages API with `UrlFetchApp` (model `claude-opus-5-5`, effort `low`, `fallbacks: "default"` with beta `server-side-fallback-2026-07-01`; retries 429/5xx twice). The key is in Script Properties `ANTHROPIC_API_KEY`, set from the sheet menu.
  - Ask Claude: the client POSTs `{ask:{question, history}}`. `askClaude_()` runs a tool loop (tools `add_item`, `update_item`, max 8 steps, assistant content echoed back unchanged), with the whole tracker in the system prompt, and returns `{answer, changes}` plus the full data.
  - Email: `claudeSummary_()` writes 3–5 sentences that go in place of `<!--SUMMARY-->` in the HTML. Any failure is logged and the email goes out without it.
- `claude-skill/thermodrain-tracker/SKILL.md`: a Claude skill so Claude (claude.ai, with the Google Sheets connector) can read and edit the sheet directly. Keep it in step with the columns above.
- Testing without Google: the test harness used during development ran `Code.gs` in Node with a fake in-memory SpreadsheetApp and routed the app's requests to it with Playwright. Recreate it that way if you change the protocol.

## Brand
- Navy `#13234b`, yellow `#ffc72c`, red `#d71920` (the red/yellow ring "O" in the logo).
- On light backgrounds use the navy wordmark, not black. Use the white wordmark on dark backgrounds.
- Tagline: "Easy to hold, tough to beat". Font: Figtree.
- Status colours follow monday: Done `#00c875`, Working `#fdab3d`, Waiting `#a25ddc`, Stuck `#e2445c`, Not started `#8d93a3`.

## Team (pre-filled in the owner list)
Miten (MD), Dhruv (Export Head), Pravin (Marketing Director), Shahid (Sr. Marketing), Sunil (VP), Yashwant (shoot & content), Darshan (production).

## Install as an app (PWA)
- `manifest.webmanifest` (name "Thermodrain Work Tracker", short name "Thermodrain", standalone, theme `#13234b`) and `icons/`: navy square with the red/yellow ring and a white tick. Files: `icon-192`, `icon-512`, `maskable-512` (ring inside the safe zone), `apple-touch-icon` (180 px) and `favicon-64`.
- `sw.js` caches the app shell so the app opens offline. `index.html` is network-first so updates arrive straight away; logo and icons are cache-first; Figtree is cache-first with a background refresh. Apps Script calls are never cached. **Bump `VERSION` in `sw.js` when the shell file list changes.**
- The service worker registers only over http(s). Installing needs HTTPS (the Netlify site) or localhost.
- Sidebar **Install app** button: Android/desktop Chrome uses `beforeinstallprompt`; on iPhone/iPad it opens the `#imodal` steps (Safari → Share → Add to Home Screen). It is hidden when the app already runs standalone.
- Phone layout: safe-area insets (`viewport-fit=cover`) and tabs that scroll sideways at ≤860px.

## Suggested next steps
1. **Host the page** (e.g. GitHub Pages or Netlify) so the team opens one URL and invite links work.
2. More columns, as in monday: value (₹), linked distributor or customer, product (one of the 12 families), file attachments, timeline/Gantt view.
3. Activity log per item (who changed what, and when), plus comments.

## Conventions
- Treat all user data as text. Escape it with `esc()` before it goes into HTML, as the code already does throughout.
- The page is still one file (`index.html`) plus `logo.png`, `manifest.webmanifest`, `sw.js` and `icons/`; split it into `index.html`, `app.js` and `styles.css` if it grows much further.
