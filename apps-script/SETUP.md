# Connect the tracker to the Google Sheet

One-time setup, about 5 minutes. Do it from the Google account that owns the sheet.

## 1. Add the script to the sheet
1. Open the sheet **Thermodrain Work Tracker — Database**.
2. Click **Extensions → Apps Script**.
3. Delete everything in `Code.gs`, then paste in the whole of [`Code.gs`](Code.gs) from this folder.
4. Click **Save** (the disk icon).

## 2. Run setup once
1. In the function dropdown at the top, choose **setup**, then click **Run**.
2. Google asks for permission. Click **Review permissions**, pick your account, then **Advanced → Go to … (unsafe) → Allow**.
   (The warning appears because the script is yours and not published by Google. It only touches this sheet.)
3. Open **Execution log** and copy the **Connection key**.
   You can see it again any time from the sheet menu **Work Tracker → Show app connection key** (reload the sheet to see the menu).

## 3. Deploy as a web app
1. Click **Deploy → New deployment**.
2. Click the gear next to "Select type" and choose **Web app**.
3. Set **Execute as: Me** and **Who has access: Anyone**.
   The connection key protects the data, so only people you give the key to can read or change it.
4. Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

## 4. Connect the tracker
1. Open the tracker (`index.html`).
2. Click the **Not connected** box at the bottom of the sidebar.
3. Paste the **Web app URL** and the **Connection key**, then click **Connect**.
4. Click the box again and use **Copy invite link** to send teammates a link that fills both values in for them.
   (The invite link only works once the tracker is hosted on a website, not opened as a file.)

## Good to know
- **Changing the script later:** after you paste new code, use **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**.
  This keeps the same URL. Choosing "New deployment" again would create a new URL.
- **Editing in the sheet works too.** The app picks up changes within about 20 seconds.
  To add an item straight in the sheet, fill `name` and `board_name` (and `group_name`) and leave `id` empty; the script fills in the rest.
- **Team tab:** names added here appear in the tracker's owner list.
- **Do not rename the tabs** (`Items`, `Boards`, `Groups`, `Team`) or the column headers in row 1. Extra columns of your own are fine and are left alone.
- **Lost key / someone left the team:** sheet menu **Work Tracker → Make a new key**, then everyone reconnects with the new key.
- **No connection?** The tracker keeps working and saves in the browser. Waiting changes are sent automatically when the sheet is reachable again.
