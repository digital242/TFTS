/**
 * Thermodrain Digital Marketing tracker — Google Sheets backend
 * ------------------------------------------------
 * Paste this file into the "Thermodrain Digital Marketing — Database" sheet
 * (Extensions → Apps Script), then deploy it as a web app.
 * Step-by-step instructions are in apps-script/SETUP.md.
 *
 * The tracker (index.html) talks to this script:
 *   GET  <web app url>?k=KEY             → all boards, groups, items and team
 *   POST <web app url>?k=KEY {ops:[...]} → save changes, then return all data
 *
 * ops: {op:'put',  table:'items'|'boards', rec:{...}}   insert or replace one record
 *      {op:'drop', table:'items'|'boards', id:'...'}    delete one record
 *      {op:'put',  table:'team', rec:{id:name, name, role}} / {op:'drop', table:'team', id:name}
 *                                                       add, edit or remove a person (matched by name)
 *
 * Rows typed straight into the Items tab (no id yet) are picked up too:
 * fill in at least `name` and `board_name` (and ideally `group_name`).
 */

const TABLES = {
  items:  {sheet: 'Items',  cols: ['id','board','board_name','group','group_name','name','channel','owner','status','priority','due','link','notes','order','created','doneAt']},
  boards: {sheet: 'Boards', cols: ['id','name','order','sample']},
  groups: {sheet: 'Groups', cols: ['id','board','board_name','name','color','position']},
  team:   {sheet: 'Team',   cols: ['name','role','email']},
};
const ITEM_FIELDS = ['id','board','group','name','channel','owner','status','priority','due','link','notes','order','created','doneAt'];
const DATE_FIELDS = {due: 1, created: 1, doneAt: 1};
const NUM_FIELDS  = {order: 1, position: 1};

/* ---------------- web app entry points ---------------- */

function doGet(e) {
  return respond_(function () {
    auth_(e, null);
    return readAll_();
  });
}

function doPost(e) {
  return respond_(function () {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    auth_(e, body);
    if (body.ask) {
      const out = askClaude_(body.ask);
      return Object.assign(out, readAll_());
    }
    withLock_(function () { applyOps_(body.ops || []); });
    return readAll_();
  });
}

function respond_(fn) {
  let out;
  try { out = Object.assign({ok: true}, fn()); }
  catch (err) { out = {ok: false, error: String((err && err.message) || err)}; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function auth_(e, body) {
  const k = (e && e.parameter && e.parameter.k) || (body && body.k);
  if (!k || k !== teamKey_()) throw new Error('Wrong or missing connection key');
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { fn(); SpreadsheetApp.flush(); }
  finally { lock.releaseLock(); }
}

/* ---------------- connection key + sheet menu ---------------- */

function teamKey_() {
  const p = PropertiesService.getScriptProperties();
  let k = p.getProperty('TEAM_KEY');
  if (!k) { k = Utilities.getUuid().replace(/-/g, ''); p.setProperty('TEAM_KEY', k); }
  return k;
}

/** Run once from the Apps Script editor: checks the tabs and prints the connection key in the log. */
function setup() {
  withLock_(function () { Object.keys(TABLES).forEach(function (t) { load_(t); }); });
  Logger.log('Connection key: ' + teamKey_());
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Work Tracker')
    .addItem('Show app connection key', 'showKey')
    .addItem('Make a new key (everyone must reconnect)', 'resetKey')
    .addSeparator()
    .addItem('Send test report to me', 'sendTestReportToMe')
    .addItem('Turn on weekly email (Mon ~08:40 IST)', 'setupWeeklyEmail')
    .addItem('Turn off weekly email', 'stopWeeklyEmail')
    .addSeparator()
    .addItem('Set Claude API key', 'setClaudeKey')
    .addItem('Remove Claude API key', 'removeClaudeKey')
    .addToUi();
}

function showKey() {
  const ui = SpreadsheetApp.getUi();
  ui.alert('Work Tracker connection key',
    teamKey_() + '\n\nPaste it, with the web app URL (ending in /exec), into the tracker: sidebar → Connect Google Sheet.',
    ui.ButtonSet.OK);
}

function resetKey() {
  PropertiesService.getScriptProperties().deleteProperty('TEAM_KEY');
  showKey();
}

/* ---------------- table helpers ---------------- */

/** Reads a tab into {s, head, recs, n, lastCol}. Adds any missing header columns. */
function load_(name) {
  const t = TABLES[name], ss = SpreadsheetApp.getActive();
  const s = ss.getSheetByName(t.sheet) || ss.insertSheet(t.sheet);
  let head = s.getLastColumn() ? s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); }) : [];
  if (head.every(function (h) { return !h; })) head = [];
  const missing = t.cols.filter(function (c) { return head.indexOf(c) < 0; });
  if (missing.length) {
    s.getRange(1, head.length + 1, 1, missing.length).setValues([missing]);
    head = head.concat(missing);
  }
  const lastCol = head.length;
  const n = Math.max(s.getLastRow() - 1, 0);
  const vals = n ? s.getRange(2, 1, n, lastCol).getValues() : [];
  const fmls = n ? s.getRange(2, 1, n, lastCol).getFormulas() : [];
  const tz = ss.getSpreadsheetTimeZone();
  const recs = [];
  vals.forEach(function (r, i) {
    if (!r.some(function (v) { return v !== '' && v !== null; })) return;
    const o = {_f: fmls[i]};
    head.forEach(function (h, j) { if (h) o[h] = t.cols.indexOf(h) >= 0 ? norm_(h, r[j], tz) : r[j]; });
    recs.push(o);
  });
  return {name: name, s: s, head: head, recs: recs, n: n, lastCol: lastCol};
}

function norm_(field, v, tz) {
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  if (NUM_FIELDS[field]) return v === '' ? '' : Number(v) || 0;
  if (field === 'sample') return v === true || String(v).toUpperCase() === 'TRUE';
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

/** Writes the records back. Our own columns are written as values; formulas in other columns are kept. */
function save_(T) {
  const own = TABLES[T.name].cols;
  const rows = T.recs.map(function (o) {
    return T.head.map(function (h, j) {
      if (own.indexOf(h) < 0 && o._f && o._f[j]) return o._f[j];
      return cell_(h, h ? o[h] : '');
    });
  });
  if (T.n) T.s.getRange(2, 1, T.n, T.lastCol).clearContent();
  if (rows.length) T.s.getRange(2, 1, rows.length, T.lastCol).setValues(rows);
}

function cell_(field, v) {
  if (v === null || v === undefined) return '';
  // Stop text such as "=SUM(...)" or "+91 ..." being treated as a formula or number.
  if (typeof v === 'string' && !DATE_FIELDS[field] && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}

function upsert_(T, rec) {
  const found = T.recs.filter(function (r) { return String(r.id) === String(rec.id); })[0];
  if (found) Object.assign(found, rec);
  else T.recs.push(Object.assign({_f: null}, rec));
}

function remove_(T, id) {
  T.recs = T.recs.filter(function (r) { return String(r.id) !== String(id); });
}

function newId_() {
  return Date.now().toString(36) + Utilities.getUuid().replace(/-/g, '').slice(0, 6);
}

function today_() {
  return Utilities.formatDate(new Date(), SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
}

/* ---------------- writes ---------------- */

function applyOps_(ops) {
  const T = {items: load_('items'), boards: load_('boards'), groups: load_('groups')};
  let team = null;
  const lc = function (s) { return String(s || '').trim().toLowerCase(); };
  ops.forEach(function (op) {
    if (op.table === 'team') {
      team = team || load_('team');
      const key = lc(op.op === 'put' ? (op.rec && (op.rec.id || op.rec.name)) : op.id);
      if (!key) return;
      const found = team.recs.filter(function (m) { return lc(m.name) === key; })[0];
      if (op.op === 'put') {
        const name = String(op.rec.name || '').trim().slice(0, 60), role = String(op.rec.role || '').trim().slice(0, 80);
        if (!name) return;
        if (found) { found.name = name; found.role = role; }
        else team.recs.push({name: name, role: role, email: ''});
      } else if (op.op === 'drop') {
        team.recs = team.recs.filter(function (m) { return lc(m.name) !== key; });
      }
    } else if (op.table === 'items') {
      if (op.op === 'put' && op.rec && op.rec.id) {
        const rec = {};
        ITEM_FIELDS.forEach(function (f) { rec[f] = op.rec[f] === undefined || op.rec[f] === null ? '' : op.rec[f]; });
        upsert_(T.items, rec);
      } else if (op.op === 'drop') {
        remove_(T.items, op.id);
      }
    } else if (op.table === 'boards') {
      if (op.op === 'put' && op.rec && op.rec.id) {
        const b = op.rec, keep = {};
        upsert_(T.boards, {id: b.id, name: b.name || '', order: Number(b.order) || 0, sample: !!b.sample});
        (b.groups || []).forEach(function (g, ix) {
          keep[g.id] = 1;
          upsert_(T.groups, {id: g.id, board: b.id, name: g.name || '', color: g.color || '#579bfc', position: ix + 1});
        });
        T.groups.recs = T.groups.recs.filter(function (g) { return g.board !== b.id || keep[g.id]; });
      } else if (op.op === 'drop') {
        remove_(T.boards, op.id);
        T.groups.recs = T.groups.recs.filter(function (g) { return g.board !== op.id; });
      }
    }
  });
  tidy_(T);
  save_(T.boards); save_(T.groups); save_(T.items);
  if (team) save_(team);
}

/** Fills the readable board_name / group_name columns and sorts rows the way the app shows them. */
function tidy_(T) {
  const bName = {}, bOrder = {}, gName = {}, gPos = {};
  T.boards.recs.forEach(function (b) { bName[b.id] = b.name; bOrder[b.id] = Number(b.order) || 0; });
  T.groups.recs.forEach(function (g) { gName[g.id] = g.name; gPos[g.id] = Number(g.position) || 0; g.board_name = bName[g.board] || ''; });
  T.items.recs.forEach(function (i) { i.board_name = bName[i.board] || ''; i.group_name = gName[i.group] || ''; });
  T.groups.recs.sort(function (a, c) { return (bOrder[a.board] - bOrder[c.board]) || (a.position - c.position); });
  T.items.recs.sort(function (a, c) {
    return ((bOrder[a.board] || 0) - (bOrder[c.board] || 0)) || ((gPos[a.group] || 0) - (gPos[c.group] || 0)) || ((Number(a.order) || 0) - (Number(c.order) || 0));
  });
}

/** Gives an id (and defaults) to rows someone typed straight into the sheet. Returns true if anything changed. */
function adopt_(T) {
  let changed = false;
  const lc = function (s) { return String(s || '').trim().toLowerCase(); };
  T.boards.recs.forEach(function (b, ix) {
    if (!b.id && b.name) { b.id = newId_(); b.order = b.order || ix + 1; changed = true; }
  });
  T.groups.recs.forEach(function (g) {
    if (g.id || !g.name) return;
    const b = T.boards.recs.filter(function (x) { return x.id === g.board || lc(x.name) === lc(g.board_name); })[0];
    if (!b) return;
    g.id = newId_(); g.board = b.id; g.color = g.color || '#579bfc';
    g.position = g.position || T.groups.recs.filter(function (x) { return x.board === b.id; }).length;
    changed = true;
  });
  T.items.recs.forEach(function (i) {
    if (i.id || !i.name) return;
    const b = T.boards.recs.filter(function (x) { return x.id && (x.id === i.board || lc(x.name) === lc(i.board_name)); })[0];
    if (!b) return;
    const groups = T.groups.recs.filter(function (g) { return g.board === b.id && g.id; });
    const g = groups.filter(function (x) { return x.id === i.group || lc(x.name) === lc(i.group_name); })[0] || groups[0];
    if (!g) return;
    const max = Math.max.apply(null, [0].concat(T.items.recs.filter(function (x) { return x.group === g.id; }).map(function (x) { return Number(x.order) || 0; })));
    i.id = newId_(); i.board = b.id; i.group = g.id;
    i.status = i.status || 'Not started';
    i.order = i.order || max + 1;
    i.created = i.created || today_();
    if (i.status === 'Done' && !i.doneAt) i.doneAt = today_();
    changed = true;
  });
  return changed;
}

/* ---------------- reads ---------------- */

function readAll_() {
  let T = null;
  const lock = LockService.getScriptLock();
  if (lock.tryLock(10000)) {
    try {
      T = {items: load_('items'), boards: load_('boards'), groups: load_('groups')};
      if (adopt_(T)) { tidy_(T); save_(T.boards); save_(T.groups); save_(T.items); SpreadsheetApp.flush(); }
    } finally { lock.releaseLock(); }
  } else {
    T = {items: load_('items'), boards: load_('boards'), groups: load_('groups')};
  }
  const team = load_('team').recs;

  const boards = T.boards.recs.filter(function (b) { return b.id; }).map(function (b) {
    return {
      id: String(b.id), name: String(b.name || ''), order: Number(b.order) || 0, sample: !!b.sample,
      groups: T.groups.recs
        .filter(function (g) { return g.id && g.board === b.id; })
        .sort(function (a, c) { return (Number(a.position) || 0) - (Number(c.position) || 0); })
        .map(function (g) { return {id: String(g.id), name: String(g.name || ''), color: String(g.color || '#579bfc')}; }),
    };
  });
  const items = T.items.recs.filter(function (i) { return i.id; }).map(function (i) {
    const o = {};
    ITEM_FIELDS.forEach(function (f) { o[f] = i[f] === undefined || i[f] === null ? '' : i[f]; });
    o.id = String(o.id);
    o.order = Number(o.order) || 0;
    o.status = o.status || 'Not started';
    o.doneAt = o.doneAt || null;
    return o;
  });
  return {
    boards: boards,
    items: items,
    team: team.filter(function (m) { return m.name; }).map(function (m) { return {name: String(m.name), role: String(m.role || '')}; }),
  };
}

/* =====================================================================
   Weekly email report
   ---------------------------------------------------------------------
   Every Monday at about 08:40 IST (Apps Script runs time triggers within
   ±15 minutes) the script emails a summary of all boards to REPORT_TO.
   Turn it on once: run setupWeeklyEmail (or sheet menu Work Tracker →
   Turn on weekly email). Preview: run sendTestReportToMe.
   The email is sent from the Google account that set up the trigger.
   ===================================================================== */

const REPORT_TO   = 'dhruv@frpmanholecover.com';  // add more with commas: 'a@x.com, b@x.com'
const TRACKER_URL = '';                            // optional: the Netlify link, shown as a button in the email

function setupWeeklyEmail() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'sendWeeklyReport'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('sendWeeklyReport').timeBased()
    .onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8).nearMinute(40).inTimezone('Asia/Kolkata')
    .create();
  const msg = 'Weekly email is on: every Monday around 08:40 IST to ' + REPORT_TO + '.';
  Logger.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { /* run from the editor */ }
}

function stopWeeklyEmail() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'sendWeeklyReport'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  const msg = 'Weekly email is off.';
  Logger.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) {}
}

function sendWeeklyReport() { sendReport_(REPORT_TO); }

function sendTestReportToMe() {
  const me = Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail();
  sendReport_(me, '[Test] ');
  const msg = 'Test report sent to ' + me + '.';
  Logger.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) {}
}

function sendReport_(to, prefix) {
  const r = buildWeeklyReport_(readAll_());
  let summary = '';
  try { summary = claudeKey_() ? claudeSummary_(r.text) : ''; }
  catch (err) { Logger.log('Claude summary skipped: ' + err.message); }
  if (summary) {
    r.html = r.html.replace('<!--SUMMARY-->',
      '<div style="margin:6px 24px 4px;padding:12px 14px;background:#fff8e1;border-left:4px solid #ffc72c;border-radius:6px;color:#1f2640;font-size:14px;line-height:1.5">' +
      '<div style="font-size:11px;font-weight:700;color:#13234b;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px">Summary by Claude</div>' +
      esc_(summary).replace(/\n+/g, '<br><br>') + '</div>');
    const lines = r.text.split('\n');
    lines.splice(2, 0, '', '📝 ' + summary);
    r.text = lines.join('\n');
  }
  MailApp.sendEmail({
    to: to,
    subject: (prefix || '') + 'Thermodrain digital marketing report · ' + r.range,
    htmlBody: r.html,
    body: r.text,
    name: 'Thermodrain Digital Marketing',
  });
}

/* ---- dates as 'yyyy-MM-dd' strings (compare as text) ---- */
function d_(s) { return new Date(s + 'T12:00:00Z'); }
function iso_(d) { return Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd'); }
function addDays_(s, n) { const d = d_(s); d.setUTCDate(d.getUTCDate() + n); return iso_(d); }
function fmt_(s, pattern) { return s ? Utilities.formatDate(d_(s), 'UTC', pattern || 'EEE d MMM') : ''; }
function esc_(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
  });
}

/**
 * Report for the week that starts on the Monday of today:
 * completed LAST week, due THIS week, overdue, blocked/waiting, NEXT week, and a table by owner.
 */
function buildWeeklyReport_(data) {
  const today = today_();
  const ws = addDays_(today, -((d_(today).getUTCDay() + 6) % 7));  // Monday this week
  const we = addDays_(ws, 6), pws = addDays_(ws, -7), pwe = addDays_(ws, -1);
  const nws = addDays_(ws, 7), nwe = addDays_(ws, 13);
  const board = {};
  data.boards.forEach(function (b) { board[b.id] = b.name; });
  const items = data.items.filter(function (i) { return board[i.board] !== undefined; });
  const open = function (i) { return i.status !== 'Done'; };
  const byDue = function (a, c) { return String(a.due || '9999').localeCompare(String(c.due || '9999')); };

  const S = {
    done:    items.filter(function (i) { return !open(i) && i.doneAt && i.doneAt >= pws && i.doneAt <= pwe; })
                  .sort(function (a, c) { return String(a.doneAt).localeCompare(String(c.doneAt)); }),
    due:     items.filter(function (i) { return open(i) && i.due && i.due >= ws && i.due <= we; }).sort(byDue),
    overdue: items.filter(function (i) { return open(i) && i.due && i.due < today; }).sort(byDue),
    blocked: items.filter(function (i) { return i.status === 'Stuck' || i.status === 'Waiting'; }).sort(byDue),
    next:    items.filter(function (i) { return open(i) && i.due && i.due >= nws && i.due <= nwe; }).sort(byDue),
  };
  const owners = {};
  items.forEach(function (i) { owners[i.owner || ''] = 1; });
  const ownerRows = Object.keys(owners).map(function (o) {
    const mine = function (i) { return (i.owner || '') === o; };
    return {o: o || 'Unassigned', done: S.done.filter(mine).length, due: S.due.filter(mine).length,
            overdue: S.overdue.filter(mine).length, open: items.filter(function (i) { return mine(i) && open(i); }).length};
  }).filter(function (r) { return r.done + r.due + r.overdue + r.open; })
    .sort(function (a, c) { return (c.open + c.done) - (a.open + a.done); });
  const chanRows = CHANNELS.concat(['']).map(function (c) {
    const mine = function (i) { return (i.channel || '') === c; };
    return {c: c, done: S.done.filter(mine).length, due: S.due.filter(mine).length, open: items.filter(function (i) { return mine(i) && open(i); }).length};
  }).filter(function (r) { return r.done + r.due + r.open; });

  const range = fmt_(ws, 'd MMM') + ' – ' + fmt_(we, 'd MMM yyyy');
  const STATUS_C = {'Not started': '#8d93a3', 'Working on it': '#fdab3d', 'Waiting': '#a25ddc', 'Stuck': '#e2445c', 'Done': '#00c875'};

  const sections = [
    {key: 'done',    icon: '✅', title: 'Completed last week', sub: fmt_(pws, 'd MMM') + ' – ' + fmt_(pwe, 'd MMM'), color: '#00c875', when: function (i) { return 'done ' + fmt_(i.doneAt); }},
    {key: 'due',     icon: '📌', title: 'Due this week',        color: '#fdab3d', when: function (i) { return 'due ' + fmt_(i.due); }},
    {key: 'overdue', icon: '⚠️', title: 'Overdue',              color: '#e2445c', when: function (i) { return 'was due ' + fmt_(i.due, 'd MMM'); }},
    {key: 'blocked', icon: '🚧', title: 'Blocked / waiting',    color: '#a25ddc', when: function (i) { return i.notes || (i.due ? 'due ' + fmt_(i.due) : ''); }},
    {key: 'next',    icon: '📅', title: 'Next week’s deadlines', color: '#579bfc', when: function (i) { return 'due ' + fmt_(i.due); }},
  ];

  /* ---- plain text (also good for WhatsApp) ---- */
  const text = ['*THERMODRAIN® — Digital marketing weekly report*', '_' + range + ' · All boards_', ''];
  sections.forEach(function (s) {
    text.push(s.icon + ' *' + s.title + ' (' + S[s.key].length + ')*');
    if (!S[s.key].length) text.push('• None');
    S[s.key].forEach(function (i) { text.push('• ' + (i.channel ? '[' + i.channel + '] ' : '') + i.name + ' — ' + (i.owner || 'Unassigned') + ' (' + board[i.board] + ') · ' + s.when(i)); });
    text.push('');
  });
  text.push('👥 *By owner* (done last week · due this week · overdue · open)');
  ownerRows.forEach(function (r) { text.push('• ' + (r.o || 'Unassigned') + ': ' + r.done + ' · ' + r.due + ' · ' + r.overdue + ' · ' + r.open); });
  text.push('', '📣 *By channel* (done last week · due this week · open)');
  chanRows.forEach(function (r) { text.push('• ' + (r.c || 'No channel') + ': ' + r.done + ' · ' + r.due + ' · ' + r.open); });
  if (TRACKER_URL) text.push('', 'Open the tracker: ' + TRACKER_URL);

  /* ---- HTML (inline styles for email clients) ---- */
  const F = "font-family:Figtree,Segoe UI,Roboto,Helvetica,Arial,sans-serif;";
  const tile = function (label, n, red) {
    return '<td style="padding:4px"><div style="border:1px solid #e3e6ec;border-radius:8px;padding:10px 12px;' + F + '">' +
      '<div style="font-size:11px;color:#6b7187;text-transform:uppercase;letter-spacing:.04em;font-weight:600">' + label + '</div>' +
      '<div style="font-size:26px;font-weight:800;color:' + (red && n ? '#e2445c' : '#13234b') + '">' + n + '</div></div></td>';
  };
  let html = '<div style="background:#f6f7fa;padding:24px 12px;' + F + '">' +
    '<div style="max-width:720px;margin:0 auto;background:#fff;border:1px solid #e3e6ec;border-radius:10px;overflow:hidden">' +
    '<div style="height:5px;background:linear-gradient(90deg,#d71920,#ffc72c)"></div>' +
    '<div style="padding:20px 24px 8px">' +
    '<div style="font-size:22px;font-weight:800;color:#13234b;letter-spacing:.02em">THERM<span style="color:#d71920">O</span>DRAIN<sup style="font-size:11px">®</sup></div>' +
    '<div style="font-size:18px;font-weight:700;color:#13234b;margin-top:10px">Digital marketing — weekly report</div>' +
    '<div style="color:#6b7187;font-size:13px;margin-top:2px">' + esc_(range) + ' · All boards</div></div><!--SUMMARY-->' +
    '<div style="padding:0 20px"><table role="presentation" style="width:100%;border-collapse:collapse"><tr>' +
    tile('Done last week', S.done.length) + tile('Due this week', S.due.length) + tile('Overdue', S.overdue.length, true) +
    tile('Blocked', S.blocked.length, true) + tile('Next week', S.next.length) + '</tr></table></div><div style="padding:8px 24px 20px">';

  sections.forEach(function (s) {
    const list = S[s.key];
    html += '<div style="border-left:4px solid ' + s.color + ';padding:2px 0 2px 12px;margin:18px 0 8px">' +
      '<span style="font-size:15px;font-weight:700;color:#13234b">' + s.icon + ' ' + esc_(s.title) + '</span> ' +
      '<span style="background:#f6f7fa;color:#13234b;border-radius:10px;padding:1px 8px;font-size:12px">' + list.length + '</span>' +
      (s.sub ? ' <span style="color:#6b7187;font-size:12px">' + esc_(s.sub) + '</span>' : '') + '</div>';
    if (!list.length) { html += '<div style="color:#6b7187;font-size:13px;padding:2px 0 4px 16px">None</div>'; return; }
    html += '<table style="width:100%;border-collapse:collapse;font-size:13px;' + F + '">';
    list.forEach(function (i) {
      html += '<tr style="border-bottom:1px solid #eef0f4">' +
        '<td style="padding:7px 6px;color:#1f2640">' + esc_(i.name) + '<div style="color:#6b7187;font-size:11px">' +
          (i.channel ? '<span style="color:' + (CHANNEL_C[i.channel] || '#8d93a3') + ';font-weight:700">' + esc_(i.channel) + '</span> · ' : '') + esc_(board[i.board]) + '</div></td>' +
        '<td style="padding:7px 6px;color:#1f2640;white-space:nowrap">' + esc_(i.owner || '—') + '</td>' +
        '<td style="padding:7px 6px"><span style="background:' + (STATUS_C[i.status] || '#8d93a3') + ';color:#fff;border-radius:4px;padding:2px 8px;font-size:11px;font-weight:600;white-space:nowrap">' + esc_(i.status) + '</span></td>' +
        '<td style="padding:7px 6px;color:' + (s.key === 'overdue' ? '#e2445c;font-weight:700' : '#6b7187') + ';white-space:nowrap">' + esc_(s.when(i)) + '</td></tr>';
    });
    html += '</table>';
  });

  html += '<div style="border-left:4px solid #13234b;padding:2px 0 2px 12px;margin:18px 0 8px"><span style="font-size:15px;font-weight:700;color:#13234b">👥 By owner</span></div>' +
    '<table style="width:100%;border-collapse:collapse;font-size:13px;' + F + '"><tr style="color:#6b7187;font-size:12px">' +
    '<th style="text-align:left;padding:6px">Owner</th><th style="padding:6px">Done last week</th><th style="padding:6px">Due this week</th><th style="padding:6px">Overdue</th><th style="padding:6px">Open</th></tr>';
  ownerRows.forEach(function (r) {
    const td = 'padding:7px 6px;text-align:center;border-top:1px solid #eef0f4;';
    html += '<tr><td style="padding:7px 6px;border-top:1px solid #eef0f4;color:#1f2640">' + esc_(r.o || 'Unassigned') + '</td><td style="' + td + '">' + r.done + '</td><td style="' + td + '">' + r.due +
      '</td><td style="' + td + (r.overdue ? 'color:#e2445c;font-weight:700' : '') + '">' + r.overdue + '</td><td style="' + td + '">' + r.open + '</td></tr>';
  });
  html += '</table>';
  html += '<div style="border-left:4px solid #13234b;padding:2px 0 2px 12px;margin:18px 0 8px"><span style="font-size:15px;font-weight:700;color:#13234b">📣 By channel</span></div>' +
    '<table style="width:100%;border-collapse:collapse;font-size:13px;' + F + '"><tr style="color:#6b7187;font-size:12px">' +
    '<th style="text-align:left;padding:6px">Channel</th><th style="padding:6px">Done last week</th><th style="padding:6px">Due this week</th><th style="padding:6px">Open</th></tr>';
  chanRows.forEach(function (r) {
    const td = 'padding:7px 6px;text-align:center;border-top:1px solid #eef0f4;';
    html += '<tr><td style="padding:7px 6px;border-top:1px solid #eef0f4">' + (r.c ? '<span style="background:' + (CHANNEL_C[r.c] || '#8d93a3') +
      ';color:#fff;border-radius:4px;padding:2px 8px;font-size:11px;font-weight:700">' + esc_(r.c) + '</span>' : '<span style="color:#6b7187">No channel</span>') +
      '</td><td style="' + td + '">' + r.done + '</td><td style="' + td + '">' + r.due + '</td><td style="' + td + '">' + r.open + '</td></tr>';
  });
  html += '</table>';
  if (TRACKER_URL) html += '<div style="margin-top:22px"><a href="' + esc_(TRACKER_URL) + '" style="background:#13234b;color:#fff;text-decoration:none;border-radius:6px;padding:10px 16px;font-weight:600;font-size:14px;display:inline-block">Open the tracker</a></div>';
  html += '</div><div style="background:#f6f7fa;color:#6b7187;font-size:11px;padding:12px 24px">Easy to hold, tough to beat · Sent automatically by the Thermodrain Digital Marketing tracker every Monday.</div></div></div>';

  return {range: range, html: html, text: text.join('\n'), counts: S};
}

/* =====================================================================
   Claude (Anthropic API)
   ---------------------------------------------------------------------
   Used for the "Ask Claude" panel in the tracker and the summary at the
   top of the weekly email. The API key is kept in Script Properties
   (sheet menu Work Tracker → Set Claude API key) and never leaves this
   script. Without a key, both features are simply off.
   ===================================================================== */

const CLAUDE_MODEL = 'claude-opus-5-5';
const STATUSES = ['Not started', 'Working on it', 'Waiting', 'Stuck', 'Done'];
const PRIORITIES = ['Critical', 'High', 'Medium', 'Low', ''];
const CHANNEL_C = {'Instagram': '#c13584', 'Facebook': '#4267b2', 'LinkedIn': '#0a66c2', 'YouTube': '#e62117', 'WhatsApp': '#1ea952', 'Google Ads': '#ea8600',
  'Meta Ads': '#6b4fd8', 'Website': '#13234b', 'SEO': '#037f4c', 'Email': '#ff642e', 'IndiaMART': '#8a5a44', 'Other': '#8d93a3'};
const CHANNELS = Object.keys(CHANNEL_C);

function claudeKey_() { return PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY'); }

function setClaudeKey() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Claude API key', 'Paste an Anthropic API key (starts with sk-ant-). Create one at console.anthropic.com → API keys.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const k = r.getResponseText().trim();
  if (!/^sk-ant-/.test(k)) { ui.alert('That does not look like an Anthropic API key (it should start with sk-ant-).'); return; }
  PropertiesService.getScriptProperties().setProperty('ANTHROPIC_API_KEY', k);
  ui.alert('Saved. "Ask Claude" in the tracker and the email summary are now on.');
}

function removeClaudeKey() {
  PropertiesService.getScriptProperties().deleteProperty('ANTHROPIC_API_KEY');
  SpreadsheetApp.getUi().alert('Claude API key removed. Ask Claude and the email summary are off.');
}

/** One Messages API call. Refusals are retried server-side on Anthropic's recommended fallback model. */
function claude_(body) {
  const key = claudeKey_();
  if (!key) throw new Error('Claude is not set up yet. In the Google Sheet, use Work Tracker → Set Claude API key.');
  const payload = JSON.stringify(Object.assign({
    model: CLAUDE_MODEL,
    max_tokens: 4000,
    output_config: {effort: 'low'},
    fallbacks: 'default',
  }, body));
  for (let attempt = 0; ; attempt++) {
    const res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
      },
      payload: payload,
      muteHttpExceptions: true,
    });
    const code = res.getResponseCode();
    let j = {};
    try { j = JSON.parse(res.getContentText() || '{}'); } catch (e) {}
    if (code < 300) return j;
    const retryable = code === 429 || code === 529 || code >= 500;
    if (retryable && attempt < 2) { Utilities.sleep(2000 * (attempt + 1)); continue; }
    const msg = (j.error && j.error.message) || ('HTTP ' + code);
    if (code === 401) throw new Error('The Claude API key was rejected. Set a new one: Work Tracker → Set Claude API key.');
    if (retryable) throw new Error('Claude is busy right now (' + msg + '). Try again in a minute.');
    throw new Error('Claude API error: ' + msg);
  }
}

function text_(res) {
  return (res.content || []).filter(function (b) { return b.type === 'text'; })
    .map(function (b) { return b.text; }).join('').trim();
}

/* ---------------- weekly email summary ---------------- */

function claudeSummary_(reportText) {
  const res = claude_({
    max_tokens: 2000,
    messages: [{role: 'user', content:
      'Below is this week\'s report from the THERMODRAIN digital marketing tracker (social media, ads and leads, website and SEO, ' +
      'shoots and design; all boards). Write a short summary to read first thing on Monday morning.\n\n' +
      '3 to 5 sentences of plain prose: no headings, bullet points, greeting or sign-off. Lead with what most needs attention ' +
      '(overdue or blocked work, and who owns it), then what went live or got done last week, then what goes live this week, naming channels. ' +
      'Use only facts from the report and people\'s first names.\n\n<report>\n' + reportText + '\n</report>'}],
  });
  if (res.stop_reason === 'refusal') return '';
  return text_(res);
}

/* ---------------- "Ask Claude" in the tracker ---------------- */

const ASSIST_TOOLS = [
  {
    name: 'add_item',
    description: 'Add a new task (item) to a board. Use only when the user asks to add or create a task.',
    input_schema: {
      type: 'object',
      properties: {
        board:    {type: 'string', description: 'Board name, exactly as listed.'},
        group:    {type: 'string', description: 'Group name on that board. Leave out to use the first group.'},
        name:     {type: 'string', description: 'Short task title.'},
        channel:  {type: 'string', enum: CHANNELS.concat(['']), description: 'Where it goes live. Empty if none.'},
        owner:    {type: 'string', description: 'First name of the person responsible.'},
        status:   {type: 'string', enum: STATUSES},
        priority: {type: 'string', enum: PRIORITIES},
        due:      {type: 'string', description: 'Due / go-live date as YYYY-MM-DD, or empty.'},
        link:     {type: 'string', description: 'Link to the live post, ad, page or asset (https://...), or empty.'},
        notes:    {type: 'string'},
      },
      required: ['board', 'name'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_item',
    description: 'Change fields of an existing task, found by its id. Include only the fields to change. To mark a task done, set status to "Done".',
    input_schema: {
      type: 'object',
      properties: {
        id:       {type: 'string', description: 'The task id from the item list.'},
        name:     {type: 'string'},
        channel:  {type: 'string', enum: CHANNELS.concat([''])},
        owner:    {type: 'string'},
        status:   {type: 'string', enum: STATUSES},
        priority: {type: 'string', enum: PRIORITIES},
        due:      {type: 'string', description: 'Due date as YYYY-MM-DD, or empty to clear it.'},
        link:     {type: 'string', description: 'Link to the live post, ad, page or asset, or empty to clear it.'},
        notes:    {type: 'string', description: 'Replaces the notes. To add to existing notes, include the old text.'},
        group:    {type: 'string', description: 'Move the task to this group (same board).'},
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
];

function assistantSystem_(data) {
  const today = today_();
  const bName = {}, gName = {};
  data.boards.forEach(function (b) { bName[b.id] = b.name; b.groups.forEach(function (g) { gName[g.id] = g.name; }); });
  const clean = function (s) { return String(s == null ? '' : s).replace(/[|\n\r]+/g, ' ').trim(); };
  return [
    'You are the assistant inside the THERMODRAIN Digital Marketing tracker of Thermoset Poly Products (I) Pvt. Ltd., ' +
    'a maker of FRP manhole covers. The digital marketing team uses it for social media, paid ads and leads, the website and SEO, ' +
    'and shoots and design. Team members ask you about their boards and tasks, and ask you to add or update tasks. ' +
    'Each task has a channel (where it goes live) and may have a link to the live post, ad or page.',
    'Today is ' + fmt_(today, 'EEEE d MMMM yyyy') + ' (' + today + '). Weeks run Monday to Sunday. "Overdue" means not Done with a due date before today.',
    'You reply in a narrow chat panel: keep answers short, with plain sentences or a short list. Write dates like "Fri 5 Dec". Use first names.',
    'Only change data when the user asks for a change. If a request could match more than one task, or a needed detail is missing, ask instead of guessing. ' +
    'You cannot delete tasks or create boards; say that this is done in the tracker itself. After a change, say in one line what you changed.',
    'Statuses: ' + STATUSES.join(', ') + '. Priorities: Critical, High, Medium, Low, or none. Channels: ' + CHANNELS.join(', ') + ', or none.',
    'Boards and their groups:\n' + data.boards.map(function (b) { return '- ' + b.name + ': ' + b.groups.map(function (g) { return g.name; }).join(', '); }).join('\n'),
    'Team: ' + (data.team.length ? data.team.map(function (m) { return m.name + (m.role ? ' (' + m.role + ')' : ''); }).join(', ') : 'not listed'),
    'Tasks (id | board | group | name | channel | owner | status | priority | due | link | notes | done on):\n' +
      (data.items.length ? data.items.map(function (i) {
        return [i.id, bName[i.board], gName[i.group], i.name, i.channel, i.owner, i.status, i.priority, i.due, i.link, i.notes, i.doneAt || ''].map(clean).join(' | ');
      }).join('\n') : '(none)'),
  ].join('\n\n');
}

/** Runs one tool call against the sheet. Returns a short description of the change. */
function runTool_(name, inp, data) {
  const lc = function (s) { return String(s || '').trim().toLowerCase(); };
  const str = function (v) { return v === undefined || v === null ? undefined : String(v).trim(); };
  const check = function (o) {
    if (o.status !== undefined && STATUSES.indexOf(o.status) < 0) throw new Error('Unknown status "' + o.status + '". Use one of: ' + STATUSES.join(', '));
    if (o.priority !== undefined && PRIORITIES.indexOf(o.priority) < 0) throw new Error('Unknown priority "' + o.priority + '"');
    if (o.due !== undefined && o.due !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(o.due)) throw new Error('Due date must be YYYY-MM-DD');
    if (o.name !== undefined && !o.name) throw new Error('The task name cannot be empty');
    if (o.channel !== undefined && o.channel !== '' && CHANNELS.indexOf(o.channel) < 0) throw new Error('Unknown channel "' + o.channel + '". Use one of: ' + CHANNELS.join(', '));
    if (o.link !== undefined && o.link !== '' && !/^https?:\/\/\S+$/i.test(o.link)) throw new Error('The link must start with http:// or https://');
  };
  const fields = {name: str(inp.name), channel: str(inp.channel), owner: str(inp.owner), status: str(inp.status), priority: str(inp.priority),
    due: str(inp.due), link: str(inp.link), notes: str(inp.notes)};
  Object.keys(fields).forEach(function (k) { if (fields[k] === undefined) delete fields[k]; });
  check(fields);

  if (name === 'add_item') {
    const b = data.boards.filter(function (x) { return lc(x.name) === lc(inp.board); })[0];
    if (!b) throw new Error('No board called "' + inp.board + '". Boards: ' + data.boards.map(function (x) { return x.name; }).join(', '));
    const g = inp.group ? b.groups.filter(function (x) { return lc(x.name) === lc(inp.group); })[0] : b.groups[0];
    if (!g) throw new Error('No group called "' + inp.group + '" on ' + b.name + '. Groups: ' + b.groups.map(function (x) { return x.name; }).join(', '));
    const max = Math.max.apply(null, [0].concat(data.items.filter(function (i) { return i.group === g.id; }).map(function (i) { return i.order; })));
    const rec = Object.assign({id: newId_(), board: b.id, group: g.id, name: '', channel: '', owner: '', status: 'Not started', priority: '', due: '', link: '', notes: '',
      order: max + 1, created: today_(), doneAt: ''}, fields);
    if (rec.status === 'Done') rec.doneAt = today_();
    withLock_(function () { applyOps_([{op: 'put', table: 'items', rec: rec}]); });
    return 'Added "' + rec.name + '" to ' + b.name + ' › ' + g.name + '.';
  }

  if (name === 'update_item') {
    const it = data.items.filter(function (i) { return i.id === inp.id; })[0];
    if (!it) throw new Error('No task with id ' + inp.id);
    const rec = Object.assign({}, it, fields);
    if (inp.group) {
      const b = data.boards.filter(function (x) { return x.id === it.board; })[0];
      const g = b && b.groups.filter(function (x) { return lc(x.name) === lc(inp.group); })[0];
      if (!g) throw new Error('No group called "' + inp.group + '" on that board');
      rec.group = g.id;
    }
    if (rec.status !== it.status) rec.doneAt = rec.status === 'Done' ? today_() : '';
    const changed = Object.keys(fields).filter(function (k) { return fields[k] !== it[k]; }).concat(inp.group ? ['group'] : []);
    if (!changed.length) return 'Nothing to change on "' + it.name + '".';
    withLock_(function () { applyOps_([{op: 'put', table: 'items', rec: rec}]); });
    return 'Updated "' + rec.name + '": ' + changed.map(function (k) { return k + ' → ' + (k === 'group' ? inp.group : (rec[k] || 'none')); }).join(', ') + '.';
  }
  throw new Error('Unknown tool ' + name);
}

/** The tool-use loop behind "Ask Claude". ask = {question, history:[{role, text}]} */
function askClaude_(ask) {
  const question = String(ask.question || '').trim().slice(0, 4000);
  if (!question) throw new Error('Type a question first.');
  // Earlier turns of the chat, as plain text, alternating user/assistant.
  const messages = [];
  (ask.history || []).slice(-12).forEach(function (m) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || !m.text) return;
    if (!messages.length && m.role !== 'user') return;
    if (messages.length && messages[messages.length - 1].role === m.role) return;
    messages.push({role: m.role, content: String(m.text).slice(0, 4000)});
  });
  if (messages.length && messages[messages.length - 1].role === 'user') messages.pop();
  messages.push({role: 'user', content: question});

  let data = readAll_();
  const changes = [];
  for (let step = 0; step < 8; step++) {
    const res = claude_({system: assistantSystem_(data), tools: ASSIST_TOOLS, messages: messages});
    if (res.stop_reason === 'refusal') return {answer: 'Sorry, Claude can’t help with that request.', changes: changes};
    const uses = (res.content || []).filter(function (b) { return b.type === 'tool_use'; });
    if (res.stop_reason !== 'tool_use' || !uses.length) return {answer: text_(res) || '(No answer.)', changes: changes};
    messages.push({role: 'assistant', content: res.content});   // echoed back unchanged, thinking blocks included
    const results = uses.map(function (u) {
      try {
        const msg = runTool_(u.name, u.input || {}, data);
        changes.push(msg);
        data = readAll_();
        return {type: 'tool_result', tool_use_id: u.id, content: msg};
      } catch (err) {
        return {type: 'tool_result', tool_use_id: u.id, content: String(err.message || err), is_error: true};
      }
    });
    messages.push({role: 'user', content: results});
  }
  return {answer: 'I stopped after several steps. Please check the tracker and ask again if something is missing.', changes: changes};
}
