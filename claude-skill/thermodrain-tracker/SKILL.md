---
name: thermodrain-tracker
description: Read and update the THERMODRAIN Work Tracker, the team's task tracker stored in the Google Sheet "Thermodrain Work Tracker — Database". Use when someone asks about the team's tasks, boards, deadlines, overdue or blocked work, who is working on what, a weekly summary, or asks to add, update, reassign, reschedule or complete a task.
---

# THERMODRAIN Work Tracker

The tracker belongs to Thermoset Poly Products (I) Pvt. Ltd. (THERMODRAIN®, FRP manhole covers).
Its data lives in one Google Sheet. A web app shows the same data as boards, Kanban and reports, and picks up changes made in the sheet within about 20 seconds.

- **Sheet:** Thermodrain Work Tracker — Database
- **Spreadsheet ID:** `18ZrHMq3KYtOfxrfGQlAlVW9fKmPWV1qq-NQOcGPzXRc`
- **URL:** https://docs.google.com/spreadsheets/d/18ZrHMq3KYtOfxrfGQlAlVW9fKmPWV1qq-NQOcGPzXRc/edit

Use the Google Sheets (or Google Drive) connector to read and write it. Always read the current data before answering or changing anything; never answer from memory.

## Tabs and columns
Row 1 of each tab is the header. Find columns by their header name, not by position, because people may add columns.

**Items** (one row per task)
| column | meaning |
|---|---|
| `id` | Unique id. Never change it. |
| `board`, `group` | Ids of the board and group. |
| `board_name`, `group_name` | Readable names (kept up to date by the script). |
| `name` | Task title |
| `owner` | First name of the person responsible |
| `status` | `Not started`, `Working on it`, `Waiting`, `Stuck` or `Done` |
| `priority` | `Critical`, `High`, `Medium`, `Low` or empty |
| `due` | Due date, `YYYY-MM-DD` (may display as a date) |
| `notes` | Free text |
| `order` | Position within the group (number) |
| `created`, `doneAt` | Date created; date it was marked Done |

**Boards:** `id`, `name`, `order`. **Groups:** `id`, `board`, `board_name`, `name`, `color`, `position`. **Team:** `name`, `role`, `email`. **Lists:** allowed statuses and priorities.

## Answering questions
- Dates are in India time (IST). Weeks run Monday to Sunday.
- **Overdue** = status is not `Done` and `due` is before today. **Blocked** = `Stuck` or `Waiting`.
- Mention the board, owner and due date when listing tasks. Write dates like "Fri 5 Dec".
- For a weekly summary, use these sections: completed last week (by `doneAt`), due this week, overdue, blocked/waiting, next week's deadlines, and counts per owner.

## Making changes
Only change the sheet when the user asks for a change. If a request matches more than one task, or a detail is missing (which board, which person), ask before writing. After writing, say exactly what you changed.

**Add a task:** append one row to **Items** with `board_name`, `group_name` (a group on that board, from the Groups tab; use the board's first group if none is given), `name`, and any of `owner`, `status` (default `Not started`), `priority`, `due`, `notes`.
Leave `id`, `board`, `group`, `order` and `created` **empty**. The tracker's script fills them in the next time the app reads the sheet.
`board_name` must match a board name exactly.

**Update a task:** find its row by `id` (or by name, after confirming it's the right one) and change only the cells for the fields being changed.
- Setting `status` to `Done`: also set `doneAt` to today's date.
- Changing `status` from `Done` to something else: clear `doneAt`.
- Moving to another group on the same board: set `group` to that group's `id` from the Groups tab, and `group_name` to its name.

**Delete a task:** confirm with the user first, then delete that row of Items.

**Never** edit the header row, rename tabs, change `id` values, or edit Boards, Groups or Lists unless the user explicitly asks.
To add a team member, append a row to **Team** (`name`, `role`, `email`); they then appear in the tracker's owner list.

Text that starts with `=`, `+`, `-` or `@` must be written as plain text (prefix it with an apostrophe `'`) so the sheet doesn't treat it as a formula.
