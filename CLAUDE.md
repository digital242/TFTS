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
- **Google Sheet database**: "Thermodrain Work Tracker — Database" (https://docs.google.com/spreadsheets/d/18ZrHMq3KYtOfxrfGQlAlVW9fKmPWV1qq-NQOcGPzXRc/edit). Tabs: `Items` (one row per item, same fields as above plus `board_name` / `group_name`), `Boards`, `Groups` (`board`, `name`, `color`, `position`), `Team` (name, role, email) and `Lists` (statuses and priorities with colours; `Items` dropdowns read from here). It currently holds the sample data and is **not yet synced live** with the app.
- All writes go through `put / patch / drop`. These are the only functions that touch storage, so swapping the backend means changing those three plus the boot block.

## Brand
- Navy `#13234b`, yellow `#ffc72c`, red `#d71920` (the red/yellow ring "O" in the logo).
- On light backgrounds use the navy wordmark, not black. Use the white wordmark on dark backgrounds.
- Tagline: "Easy to hold, tough to beat". Font: Figtree.
- Status colours follow monday: Done `#00c875`, Working `#fdab3d`, Waiting `#a25ddc`, Stuck `#e2445c`, Not started `#8d93a3`.

## Team (pre-filled in the owner list)
Miten (MD), Dhruv (Export Head), Pravin (Marketing Director), Shahid (Sr. Marketing), Sunil (VP), Yashwant (shoot & content), Darshan (production).

## Suggested next steps
1. **Shared backend so the whole team sees the same data**: Supabase (Postgres plus realtime) or Firebase. Replace `put/patch/drop` and subscribe to both tables for live updates. Add sign-in limited to `@frpmanholecover.com` email addresses.
2. **Weekly email to Dhruv** (dhruv@frpmanholecover.com), every Monday at 08:40 IST: a scheduled job (a Supabase Edge Function with cron, or a Node script using nodemailer or the Gmail API) that builds the same report as `buildReport()` and emails it as HTML. Move `buildReport()` into a shared module so the page and the job use one piece of logic.
3. More columns, as in monday: value (₹), linked distributor or customer, product (one of the 12 families), file attachments, timeline/Gantt view.
4. Activity log per item (who changed what, and when), plus comments.
5. Make it installable on phones as a PWA (manifest plus service worker) so the team can use it from the site.

## Conventions
- Treat all user data as text. Escape it with `esc()` before it goes into HTML, as the code already does throughout.
- Keep it one file until a backend is added. After that, split it into `index.html`, `app.js` and `styles.css`.
