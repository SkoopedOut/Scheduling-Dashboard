// ============================================================
// Site-owned week data (2027 season onward)
//
// From the week ending Saturday Jan 2, 2027, the website is the source
// of truth. Each week is one JSON file in the SchedulingTeam library:
//
//   Documents/Schedule/Site Data/2027/2027-01-09.json
//
// Every save also writes a backup Excel log book that looks like the
// old hand-kept one (day tabs, two-row job blocks, roster on the right
// with bold foremen), so the week can be read without the website:
//
//   Documents/Schedule/Backup Log Books/2027/01 January 27/1-9-2027 Log Book.xlsx
//
// The roster is one global file every week reads, so a roster change
// applies everywhere; each day only stores who is out that day:
//
//   Documents/Schedule/Site Data/roster.json
//
// Weeks ending in 2026 or earlier keep reading the Excel log books.
// ============================================================
import ExcelJS from 'exceljs';
import { BOOT } from './siteConfig.js';
import { getToken, getTokenForScopes } from './auth.js';
import { getWeekFileInfo } from './sharepoint.js';
import { updateOpenWorkbook } from './liveExcel.js';
import { repeatFolderIds } from './jobSeries.js';
import { prevWeekSatKey } from './scheduleUtils.js';

export const STORE_START_SAT = '2027-01-02';
export const DATA_FOLDER = 'Schedule/Site Data';
export const BACKUP_FOLDER = 'Schedule/Backup Log Books';
export const STORE_VERSION = 1;
const WRITE_SCOPES = ['Files.ReadWrite.All'];
export const ROSTER_PATH = `${DATA_FOLDER}/roster.json`;

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function isStoreWeek(satKey) { return !!satKey && satKey >= STORE_START_SAT; }

export function dataPath(satKey) { return `${DATA_FOLDER}/${satKey.slice(0, 4)}/${satKey}.json`; }

export function backupPath(satKey) {
  const info = getWeekFileInfo(new Date(satKey + 'T12:00:00'));
  const folder = info.folderPath.replace(/^Schedule\//, '');
  return `${BACKUP_FOLDER}/${satKey.slice(0, 4)}/${folder}/${info.fileName}`;
}

// ── Dates ────────────────────────────────────────────────────
export function weekDates(satKey) {
  const sat = new Date(satKey + 'T12:00:00');
  return DAYS.map((_, i) => {
    const d = new Date(sat);
    d.setDate(sat.getDate() - (6 - i));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
}

// ── Shape helpers ────────────────────────────────────────────
export function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

function cleanJob(j) {
  return {
    id: j.id || newId(),
    num: Number.isFinite(+j.num) && +j.num > 0 ? +j.num : null,
    customer: j.customer ?? '',
    poJob: j.poJob ?? null,
    location: j.location ?? null,
    onsiteTime: j.onsiteTime ?? null,
    trucks: j.trucks ?? null,
    numMen: j.numMen == null || j.numMen === '' ? null : /^\s*\d+\s*$/.test(String(j.numMen)) ? parseInt(j.numMen, 10) : j.numMen,
    crew: Array.isArray(j.crew) ? j.crew.filter(Boolean) : [],
    calledIn: j.calledIn ?? null,
    jobFolder: j.jobFolder ?? null,
    costed: !!j.costed,
    crewTold: !!j.crewTold,
    cancelled: !!j.cancelled,
    trash: j.trash ?? null,
    driverReturn: j.driverReturn ?? null,
    notes: j.notes ?? '',
    internalNotes: j.internalNotes ?? '',
  };
}

export function emptyRoster() {
  return { crews: [], pools: { laborers: [], drivers: [], extra: [] }, unassigned: [] };
}

const norm = s => String(s || '').trim().toLowerCase();

// What each day stores: its jobs, who's out that day, and notes. The
// roster itself is one global file (roster.json) shared by every week.
export function dayRecord(d = {}) {
  const out = Array.isArray(d.out) ? d.out
    : (d.unavailable || []).map(u => ({ name: u.name, reason: u.reason === 'crossed out' ? 'crossed out' : 'out' }));
  return {
    jobs: (d.jobs || []).map(cleanJob).sort((a, b) => (a.num ?? 999) - (b.num ?? 999)),
    out: out.filter(o => o && String(o.name || '').trim()).map(o => ({ name: String(o.name).trim(), reason: o.reason === 'crossed out' ? 'crossed out' : 'out' })),
    notes: d.notes || '',
  };
}

// Global roster + one day's record -> the parser-shaped day the rest of
// the app uses (crews minus anyone out, unavailable list, pools…).
export function composeDay(roster, day, date, d = {}) {
  const rec = dayRecord(d);
  const outBy = new Map(rec.out.map(o => [norm(o.name), o]));
  const used = new Set();
  const unavailable = [];
  const take = (name, extra, outReason) => {
    const o = outBy.get(norm(name));
    if (!o) return false;
    used.add(norm(name));
    unavailable.push({ name, ...extra, reason: o.reason === 'crossed out' ? 'crossed out' : outReason });
    return true;
  };
  const crews = {};
  for (const c of roster?.crews || []) {
    const f = String(c.foreman || '').trim();
    if (!f) continue;
    take(f, { foreman: f, qual: c.qual || null }, 'listed above crew');
    const members = [];
    for (const m of c.members || []) {
      if (!take(m.name, { foreman: f, qual: m.qual || null }, 'listed above crew')) members.push({ name: m.name, qual: m.qual || null });
    }
    crews[f] = { members, qual: c.qual || null };
  }
  const pools = { laborers: [], drivers: [], extra: [] };
  for (const p of Object.keys(pools)) {
    for (const m of roster?.pools?.[p] || []) if (!take(m.name, { foreman: null, pool: p }, 'out')) pools[p].push({ name: m.name });
  }
  const unassigned = [];
  for (const m of roster?.unassigned || []) if (!take(m.name, { foreman: null }, 'out')) unassigned.push({ name: m.name });
  for (const o of rec.out) if (!used.has(norm(o.name))) unavailable.push({ name: o.name, foreman: null, reason: o.reason === 'crossed out' ? 'crossed out' : 'out' });
  return { day, date, ...rec, crews, pools, unavailable, unassigned };
}

export function composeWeek(satKey, roster, days = {}) {
  const dates = weekDates(satKey);
  const out = {};
  DAYS.forEach((d, i) => { out[d] = composeDay(roster, d, dates[i], days[d]); });
  return out;
}

export function emptyDay(day, date) { return composeDay(emptyRoster(), day, date, {}); }

export function cloneWeek(week) {
  const out = {};
  for (const d of DAYS) if (week[d]) out[d] = JSON.parse(JSON.stringify(week[d]));
  return out;
}

// Turn a parsed (Excel) day into a global roster. People out that day go
// back onto their crew or pool — being out is per day, not a roster change.
export function rosterFromDay(day) {
  const roster = emptyRoster();
  if (!day) return roster;
  const crewMap = new Map();
  for (const [foreman, c] of Object.entries(day.crews || {})) {
    const entry = { foreman, qual: c.qual || null, members: (c.members || []).map(m => ({ name: m.name, qual: m.qual || null })) };
    roster.crews.push(entry);
    crewMap.set(foreman, entry);
  }
  for (const p of Object.keys(roster.pools)) roster.pools[p] = (day.pools?.[p] || []).map(m => ({ name: m.name }));
  roster.unassigned = (day.unassigned || []).map(m => ({ name: m.name }));
  for (const u of day.unavailable || []) {
    if (u.foreman && crewMap.has(u.foreman)) { if (norm(u.name) !== norm(u.foreman)) crewMap.get(u.foreman).members.push({ name: u.name, qual: u.qual || null }); }
    else if (u.pool && roster.pools[u.pool]) roster.pools[u.pool].push({ name: u.name });
    else roster.pools.extra.push({ name: u.name });
  }
  return roster;
}

// Latest day in a parsed week that has a roster
export function rosterFromWeek(week) {
  for (const d of [...DAYS].reverse()) {
    if (week?.[d] && Object.keys(week[d].crews || {}).length) return rosterFromDay(week[d]);
  }
  return null;
}

function cleanRoster(r) {
  const out = emptyRoster();
  for (const c of r?.crews || []) {
    const foreman = String(c.foreman || '').trim();
    if (!foreman) continue;
    out.crews.push({ foreman, qual: c.qual || null, members: (c.members || []).filter(m => String(m.name || '').trim()).map(m => ({ name: String(m.name).trim(), qual: m.qual || null })) });
  }
  for (const p of Object.keys(out.pools)) out.pools[p] = (r?.pools?.[p] || []).filter(m => String(m.name || '').trim()).map(m => ({ name: String(m.name).trim() }));
  out.unassigned = (r?.unassigned || []).filter(m => String(m.name || '').trim()).map(m => ({ name: String(m.name).trim() }));
  return out;
}

// ── Graph plumbing ───────────────────────────────────────────
let _driveId = null;
function encodePath(p) { return encodeURIComponent(p).replace(/%2F/g, '/'); }
const noCache = { 'Cache-Control': 'no-cache, no-store', Pragma: 'no-cache' };

export async function resolveDrive(token) {
  if (_driveId) return _driveId;
  const cb = `_cb=${Date.now()}`;
  const site = await fetch(`${GRAPH_BASE}/sites/${BOOT.siteUrl}?${cb}`, { headers: { Authorization: `Bearer ${token}`, ...noCache } });
  if (!site.ok) throw new Error(`Couldn't reach the SharePoint site (${site.status}).`);
  const siteId = (await site.json()).id;
  const res = await fetch(`${GRAPH_BASE}/sites/${siteId}/drives?${cb}`, { headers: { Authorization: `Bearer ${token}`, ...noCache } });
  if (!res.ok) throw new Error(`Couldn't list document libraries (${res.status}).`);
  const drive = ((await res.json()).value || []).find(d => d.name === BOOT.driveName);
  if (!drive) throw new Error(`Library "${BOOT.driveName}" not found.`);
  _driveId = drive.id;
  return _driveId;
}

// Display name of the signed-in person, read from the access token
function nameFromToken(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(decodeURIComponent(escape(atob(part.padEnd(part.length + (4 - part.length % 4) % 4, '=')))));
    return claims.name || claims.upn || claims.unique_name || '';
  } catch { return ''; }
}

async function writeToken() {
  try { return await getTokenForScopes(WRITE_SCOPES); }
  catch (e) { throw new Error(`Couldn't get permission to save (${e.message || e}). IT needs to grant Files.ReadWrite.All — see SITE-DATA-SETUP.md.`); }
}

async function readJson(path) {
  const token = await getToken();
  if (!token) throw new Error('Not signed in.');
  const driveId = await resolveDrive(token);
  const cb = `_cb=${Date.now()}`;
  const metaRes = await fetch(`${GRAPH_BASE}/drives/${driveId}/root:/${encodePath(path)}?select=id,name,eTag,lastModifiedDateTime,lastModifiedBy&${cb}`,
    { headers: { Authorization: `Bearer ${token}`, ...noCache } });
  if (metaRes.status === 404) return null;
  if (!metaRes.ok) throw new Error(`Couldn't read ${path.split('/').pop()} (${metaRes.status}).`);
  const meta = await metaRes.json();
  const body = await fetch(`${GRAPH_BASE}/drives/${driveId}/items/${meta.id}/content?${cb}`,
    { headers: { Authorization: `Bearer ${token}`, ...noCache, 'If-None-Match': '' } });
  if (!body.ok) throw new Error(`Couldn't download ${meta.name} (${body.status}).`);
  try { return { meta, data: JSON.parse(await body.text()) }; }
  catch { throw new Error(`${meta.name} isn't valid JSON. Restore an earlier version from SharePoint version history.`); }
}

// PUT a file. exists+eTag -> If-Match; !exists -> fail if someone created it first.
async function putFile(token, driveId, path, body, contentType, { eTag = null, exists = false, guard = true } = {}) {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': contentType, ...noCache };
  let q = '';
  if (guard && exists && eTag) headers['If-Match'] = eTag;
  else if (guard && !exists) q = '?@microsoft.graph.conflictBehavior=fail';
  const res = await fetch(`${GRAPH_BASE}/drives/${driveId}/root:/${encodePath(path)}:/content${q}`, { method: 'PUT', headers, body });
  if (res.status === 412 || res.status === 409) { const e = new Error('Someone else saved this a moment ago.'); e.conflict = true; throw e; }
  if (res.status === 423) { const e = new Error('the file is open in Excel — close it and save again'); e.locked = true; throw e; }
  if (res.status === 403) throw new Error('SharePoint refused the save (403). You need Edit rights on the Schedule folder.');
  if (!res.ok) throw new Error(`save failed (${res.status})`);
  return res.json();
}

// ── Safety copies ────────────────────────────────────────────
// Before a change that rewrites schedule data in bulk (copying a job
// across a month, a roster change, removing profiles), the current file
// is copied as-is to
//   Documents/Schedule/Site Data/Snapshots/2027-01-09/14-05-33 2027-01-09.json
// so it can be put back even if SharePoint version history is off.
export const SNAPSHOT_FOLDER = `${DATA_FOLDER}/Snapshots`;
export function snapshotPath(path, at = new Date()) {
  const p = n => String(n).padStart(2, '0');
  const day = `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}`;
  const time = `${p(at.getHours())}-${p(at.getMinutes())}-${p(at.getSeconds())}`;
  return `${SNAPSHOT_FOLDER}/${day}/${time} ${path.split('/').pop()}`;
}
// Copies `path` (when it exists) and returns the copy's path, or null when
// there was nothing to copy. Throws if the copy can't be written — callers
// stop before changing anything.
export async function snapshotFile(path) {
  const token = await getToken();
  if (!token) throw new Error('Not signed in.');
  const driveId = await resolveDrive(token);
  const cb = `_cb=${Date.now()}`;
  const meta = await fetch(`${GRAPH_BASE}/drives/${driveId}/root:/${encodePath(path)}?select=id&${cb}`, { headers: { Authorization: `Bearer ${token}`, ...noCache } });
  if (meta.status === 404) return null;
  if (!meta.ok) throw new Error(`Couldn't read ${path.split('/').pop()} to back it up (${meta.status}).`);
  const { id } = await meta.json();
  const body = await fetch(`${GRAPH_BASE}/drives/${driveId}/items/${id}/content?${cb}`, { headers: { Authorization: `Bearer ${token}`, ...noCache, 'If-None-Match': '' } });
  if (!body.ok) throw new Error(`Couldn't download ${path.split('/').pop()} to back it up (${body.status}).`);
  const wTok = await writeToken();
  const dest = snapshotPath(path);
  try { await putFile(wTok, driveId, dest, await body.arrayBuffer(), 'application/octet-stream', { guard: false }); }
  catch (e) { throw new Error(`Backup copy of ${path.split('/').pop()} failed, nothing was changed (${e.message}).`); }
  return dest;
}

// ── Global roster ────────────────────────────────────────────
export async function loadRoster() {
  const r = await readJson(ROSTER_PATH);
  if (!r) return { roster: null, eTag: null, exists: false };
  return { roster: cleanRoster(r.data), eTag: r.meta.eTag || null, exists: true, savedBy: r.data.savedBy || '', savedAt: r.data.savedAt || null };
}

export async function saveRoster(roster, { eTag = null, exists = false } = {}) {
  const token = await writeToken();
  const driveId = await resolveDrive(token);
  const clean = cleanRoster(roster);
  const payload = { version: STORE_VERSION, savedAt: new Date().toISOString(), savedBy: nameFromToken(token), ...clean };
  const saved = await putFile(token, driveId, ROSTER_PATH, JSON.stringify(payload, null, 2), 'application/json', { eTag, exists });
  return { roster: clean, eTag: saved.eTag || null, exists: true, savedBy: payload.savedBy, savedAt: payload.savedAt };
}

// ── Weeks ────────────────────────────────────────────────────
// Returns the week in parser shape plus _meta. A week with no file yet
// comes back empty (dates + roster) with exists:false — the first save
// creates it.
export async function loadStoreWeek(satKey, roster) {
  const path = dataPath(satKey);
  const r = await readJson(path);
  if (!r) {
    const week = composeWeek(satKey, roster);
    week._meta = { source: 'site', exists: false, path, satKey, fileName: 'Site data · not saved yet' };
    return week;
  }
  const week = composeWeek(satKey, roster, r.data.days || {});
  week._meta = {
    source: 'site', exists: true, path, satKey,
    eTag: r.meta.eTag || null,
    fileName: `Site data · ${r.meta.name}`,
    lastModified: r.meta.lastModifiedDateTime,
    savedBy: r.data.savedBy || r.meta.lastModifiedBy?.user?.displayName || '',
  };
  return week;
}

function weekPayload(satKey, week, savedAt, savedBy) {
  const days = {};
  for (const d of DAYS) days[d] = { date: weekDates(satKey)[DAYS.indexOf(d)], ...dayRecord(week?.[d]) };
  return { version: STORE_VERSION, weekEnding: satKey, savedAt, savedBy, backup: backupPath(satKey), days };
}

// Backup log books follow the same rule as the screen: "Needed" only on the
// first day of a run and on restarts after a break. Saved data is untouched.
// The week before is read so a run that crosses Saturday is seen; if it can't
// be read, the days at the start of the week keep their flag.
async function withoutRepeatFolders(satKey, composed, token) {
  let prev = null;
  try {
    const prevSat = prevWeekSatKey(satKey);
    if (isStoreWeek(prevSat)) {
      const r = await readJson(dataPath(prevSat));
      if (r) prev = composeWeek(prevSat, emptyRoster(), r.data.days || {});
    }
  } catch { /* leave the first days of the week as they are */ }
  const ids = repeatFolderIds({ ...(prev ? { prev } : {}), cur: composed });
  if (!ids.size) return composed;
  const out = { ...composed };
  for (const d of DAYS) if (composed[d]?.jobs) out[d] = { ...composed[d], jobs: composed[d].jobs.map(j => (ids.has(j.id) ? { ...j, jobFolder: null } : j)) };
  return out;
}

async function writeBackup(token, driveId, satKey, composed, savedAt, savedBy) {
  const bPath = backupPath(satKey);
  try {
    const buf = await buildBackupWorkbook(satKey, await withoutRepeatFolders(satKey, composed, token), { savedAt, savedBy });
    try {
      await putFile(token, driveId, bPath, buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', { guard: false });
    } catch (e) {
      if (!e.locked) throw e;
      // Someone has it open: edit the cells in place instead
      const res = await fetch(`${GRAPH_BASE}/drives/${driveId}/root:/${encodePath(bPath)}?select=id&_cb=${Date.now()}`, { headers: { Authorization: `Bearer ${token}`, ...noCache } });
      if (!res.ok) throw e;
      await updateOpenWorkbook(token, driveId, (await res.json()).id, buf);
    }
    return { ok: true, path: bPath };
  } catch (e) {
    return { ok: false, path: bPath, error: e.message || String(e) };
  }
}

// One backup write per week at a time, so an older copy can't land last
const backupQueue = new Map();
const latestSave = new Map();
function inTurn(satKey, fn) {
  const next = (backupQueue.get(satKey) || Promise.resolve()).catch(() => {}).then(fn);
  backupQueue.set(satKey, next);
  return next;
}

// Rewrite a week's backup log book from what is saved now
export async function refreshBackup(satKey, roster) {
  const token = await writeToken();
  const driveId = await resolveDrive(token);
  return inTurn(satKey, async () => {
    const r = await readJson(dataPath(satKey));
    if (!r) return { ok: true };
    const composed = composeWeek(satKey, roster, r.data.days || {});
    return writeBackup(token, driveId, satKey, composed, r.data.savedAt || new Date().toISOString(), r.data.savedBy || '');
  });
}

// Backup log books written before this moment are rewritten when their week is
// opened (folder rule above, then internal notes getting their own column)
const BACKUP_RULES_DATE = Date.parse('2026-12-29T21:00:00Z');

// True when the week was saved after its backup log book was last written
export async function backupIsBehind(satKey) {
  const token = await getToken();
  if (!token) return false;
  const driveId = await resolveDrive(token);
  const modified = async path => {
    const res = await fetch(`${GRAPH_BASE}/drives/${driveId}/root:/${encodePath(path)}?select=lastModifiedDateTime&_cb=${Date.now()}`,
      { headers: { Authorization: `Bearer ${token}`, ...noCache } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Couldn't check ${path.split('/').pop()} (${res.status}).`);
    return Date.parse((await res.json()).lastModifiedDateTime);
  };
  const [data, backup] = await Promise.all([modified(dataPath(satKey)), modified(backupPath(satKey))]);
  return data != null && (backup == null || backup < data || backup < BACKUP_RULES_DATE);
}

// Writes the week's JSON (guarded against overwriting someone else's
// save). The backup log book is written afterwards: `backup` is a promise,
// so saving never waits on Excel. A failed backup does not undo the save.
export async function saveStoreWeek(satKey, week, { eTag = null, exists = false, savedBy = '', roster } = {}) {
  const token = await writeToken();
  const driveId = await resolveDrive(token);
  if (!savedBy) savedBy = nameFromToken(token);
  const savedAt = new Date().toISOString();
  const payload = weekPayload(satKey, week, savedAt, savedBy);
  const saved = await putFile(token, driveId, dataPath(satKey), JSON.stringify(payload, null, 2), 'application/json', { eTag, exists });
  const composed = composeWeek(satKey, roster, payload.days);
  // Only the newest save of a week needs writing
  latestSave.set(satKey, savedAt);
  const backup = inTurn(satKey, () => latestSave.get(satKey) !== savedAt
    ? { ok: true, superseded: true }
    : writeBackup(token, driveId, satKey, composed, savedAt, savedBy));
  composed._meta = {
    source: 'site', exists: true, path: dataPath(satKey), satKey,
    eTag: saved.eTag || null, fileName: `Site data · ${saved.name || satKey + '.json'}`,
    lastModified: saved.lastModifiedDateTime || savedAt, savedBy,
  };
  return { week: composed, backup };
}

// ── Company settings (Site Data/settings.json) ───────────────
// Foremen, PMs, folder person, wording, overtime hours. See siteConfig.js.
export const SETTINGS_PATH = `${DATA_FOLDER}/settings.json`;
export async function loadSettingsFile() {
  const r = await readJson(SETTINGS_PATH);
  if (!r) return { settings: null, eTag: null, exists: false };
  return { settings: r.data, eTag: r.meta.eTag || null, exists: true, savedBy: r.data.savedBy || '', savedAt: r.data.savedAt || null };
}
// Backs up the current file to Snapshots first, then saves (guarded against
// overwriting someone else's save).
export async function saveSettingsFile(settings, { eTag = null, exists = false } = {}) {
  if (exists) await snapshotFile(SETTINGS_PATH);
  const token = await writeToken();
  const driveId = await resolveDrive(token);
  const payload = { version: STORE_VERSION, savedAt: new Date().toISOString(), savedBy: nameFromToken(token), ...settings };
  const saved = await putFile(token, driveId, SETTINGS_PATH, JSON.stringify(payload, null, 2), 'application/json', { eTag, exists });
  return { settings: payload, eTag: saved.eTag || null, exists: true, savedBy: payload.savedBy, savedAt: payload.savedAt };
}

// ── Shared change history ────────────────────────────────────
// Every save made from the website appends what changed to one file per
// week, so everyone sees the same history and any edit can be put back:
//   Documents/Schedule/Site Data/History/2027/2027-01-09.json
// Entries are newest first; the file keeps the latest HISTORY_MAX.
export const HISTORY_FOLDER = `${DATA_FOLDER}/History`;
export const HISTORY_MAX = 500;
export function historyPath(satKey) { return `${HISTORY_FOLDER}/${satKey.slice(0, 4)}/${satKey}.json`; }

export async function loadHistory(satKey) {
  const r = await readJson(historyPath(satKey));
  if (!r) return { entries: [], eTag: null, exists: false };
  return { entries: Array.isArray(r.data.entries) ? r.data.entries : [], eTag: r.meta.eTag || null, exists: true };
}

// Adds entries (stamped with who and when) and returns the full list.
// Retries if two people save at the same moment.
export async function appendHistory(satKey, entries) {
  if (!entries?.length) return null;
  const token = await writeToken();
  const driveId = await resolveDrive(token);
  const by = nameFromToken(token);
  const at = new Date().toISOString();
  const stamped = entries.map(e => ({ id: newId(), at, by, ...e }));
  for (let attempt = 0; attempt < 4; attempt++) {
    const cur = await loadHistory(satKey);
    const all = [...stamped, ...cur.entries].slice(0, HISTORY_MAX);
    const payload = { version: STORE_VERSION, weekEnding: satKey, entries: all };
    try {
      await putFile(token, driveId, historyPath(satKey), JSON.stringify(payload, null, 2), 'application/json', { eTag: cur.eTag, exists: cur.exists });
      return all;
    } catch (e) {
      if (!e.conflict || attempt === 3) throw e;
    }
  }
  return null;
}

// ── Season (all weeks of a year) ─────────────────────────────
// Saturdays of every week that has a day in `year`: from the first
// Saturday on/after Jan 1 through the first Saturday on/after Dec 31.
export function seasonSaturdays(year) {
  const first = new Date(year, 0, 1, 12);
  first.setDate(first.getDate() + ((6 - first.getDay() + 7) % 7));
  const last = new Date(year, 11, 31, 12);
  last.setDate(last.getDate() + ((6 - last.getDay() + 7) % 7));
  const out = [];
  for (const d = new Date(first); d <= last; d.setDate(d.getDate() + 7)) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  return out.filter(isStoreWeek);
}

// satKeys of week files that already exist in Site Data
export async function listStoreWeeks(years) {
  const token = await getToken();
  if (!token) throw new Error('Not signed in.');
  const driveId = await resolveDrive(token);
  const found = new Set();
  for (const y of years) {
    const res = await fetch(`${GRAPH_BASE}/drives/${driveId}/root:/${encodePath(`${DATA_FOLDER}/${y}`)}:/children?$select=name&$top=500&_cb=${Date.now()}`,
      { headers: { Authorization: `Bearer ${token}`, ...noCache } });
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`Couldn't list ${DATA_FOLDER}/${y} (${res.status}).`);
    for (const f of (await res.json()).value || []) {
      const m = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(f.name);
      if (m) found.add(m[1]);
    }
  }
  return found;
}

async function inBatches(items, size, fn) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

// Create every missing week of a season (JSON + backup log book).
// Weeks that already exist are left alone.
export async function createSeason(year, roster, { onProgress = () => {} } = {}) {
  const sats = seasonSaturdays(year);
  const existing = await listStoreWeeks([...new Set(sats.map(s => s.slice(0, 4)))]);
  const todo = sats.filter(s => !existing.has(s));
  let done = 0, failed = [];
  const behind = [];
  onProgress({ done, total: todo.length });
  await inBatches(todo, 3, async sat => {
    try {
      const saved = await saveStoreWeek(sat, composeWeek(sat, roster), { exists: false, roster });
      const backup = await saved.backup;
      if (!backup.ok) behind.push({ satKey: sat, error: backup.error });
    }
    catch (e) { if (!e.conflict) failed.push(`${sat}: ${e.message}`); }
    onProgress({ done: ++done, total: todo.length });
  });
  return { created: todo.length - failed.length, skipped: existing.size, failed, behind };
}

// After a roster change: rewrite the backup log books of existing weeks
// (from `fromSat` on) so they show the new roster. Week data is untouched.
export async function rebuildBackups(fromSat, roster, { onProgress = () => {} } = {}) {
  const years = [fromSat.slice(0, 4), String(+fromSat.slice(0, 4) + 1)];
  const sats = [...await listStoreWeeks(years)].filter(s => s >= fromSat).sort();
  let done = 0; const failed = [], behind = [];
  onProgress({ done, total: sats.length });
  await inBatches(sats, 3, async sat => {
    let error = null;
    try { const b = await refreshBackup(sat, roster); if (!b.ok) error = b.error; }
    catch (e) { error = e.message; }
    if (error) { failed.push(`${sat}: ${error}`); behind.push({ satKey: sat, error }); }
    onProgress({ done: ++done, total: sats.length });
  });
  return { total: sats.length, failed, behind };
}

// ============================================================
// Backup Excel log book
// Mirrors the hand-kept layout closely enough that the existing Excel
// parser reads it back the same way (verified in tests):
//   Row 1  title · Row 2 day + date (K2) · Row 4 column headers
//   Jobs   two-row blocks from row 6 (A num, B customer, C PO, D location,
//          E onsite, F trucks, G men, H–L crew, M called in,
//          N folder — y on the job row, SM / SM Half on the row below,
//          O trash, P driver / W-H arrival, Q internal notes).
//          Struck through = cancelled.
//   Roster T/V/X/Z name columns with U/W/Y/AA qual. Bold = foreman or
//          pool header. Names directly above a foreman = out that day;
//          struck names = crossed out. Loose names in R = unassigned.
//          (Log books without the internal notes column have the roster
//          one column to the left.)
// ============================================================
const BLUE = 'FF0070C0';
const GREEN = 'FF00B050';
const thin = { style: 'thin', color: { argb: 'FF808080' } };
const border = { top: thin, left: thin, bottom: thin, right: thin };
const NAME_COLS = [20, 22, 24, 26]; // T V X Z
const JOB_SLOTS = 15;
const MAX_CREW_PER_ROW = 5;

function folderCells(v) {
  if (v === 'y') return ['y', null];
  if (v === 'n') return ['n', null];
  if (v === 'sm') return ['y', 'SM'];
  if (v === 'sm-half') return ['y', 'SM Half'];
  return [null, null];
}

export async function buildBackupWorkbook(satKey, week, { savedAt = new Date().toISOString(), savedBy = '' } = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Daily Jobs site';
  wb.created = new Date(savedAt);
  for (const dayName of DAYS) writeDaySheet(wb.addWorksheet(dayName), week[dayName] || emptyDay(dayName, null));

  // Job notes, one row per job that has scope notes or is costed. Internal
  // notes have their own column on each day tab.
  const notesRows = [];
  for (const dayName of DAYS) for (const [num, j] of jobSlots(week[dayName]?.jobs)) {
    if (j.notes || j.costed) notesRows.push([dayName, week[dayName].date, num, j.customer, j.costed ? 'Job costed' : j.cancelled ? 'Cancelled' : '', j.notes || '']);
  }
  const ns = wb.addWorksheet('Job Notes');
  ns.columns = [{ header: 'Day', width: 12 }, { header: 'Date', width: 12 }, { header: '#', width: 5 }, { header: 'Customer / job', width: 30 }, { header: 'Status', width: 12 }, { header: 'Scope / job notes', width: 70 }];
  ns.getRow(1).font = { name: 'Calibri', size: 11, bold: true };
  if (notesRows.length) notesRows.forEach(r => { const row = ns.addRow(r); row.alignment = { wrapText: true, vertical: 'top' }; });
  else ns.addRow(['', '', '', 'No job notes this week', '', '']);

  const about = wb.addWorksheet('About this file');
  about.getColumn(1).width = 100;
  [
    ['Backup copy of the Daily Jobs schedule', { bold: true, size: 14 }],
    [`Week ending ${new Date(satKey + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`, {}],
    [`Written by the website on ${new Date(savedAt).toLocaleString('en-US')}${savedBy ? ` by ${savedBy}` : ''}.`, {}],
    ['The website is the source of truth. Changes made in this file are overwritten on the next save — make edits on the website.', {}],
    [`Website data file: Documents/${dataPath(satKey)}`, { color: { argb: 'FF666666' } }],
  ].forEach(([t, f], i) => { const c = about.getCell(i + 1, 1); c.value = t; c.font = { name: 'Calibri', size: 11, ...f }; });
  return wb.xlsx.writeBuffer();
}

// Which numbered slot each job lands in on a day tab. Jobs without a number,
// or sharing one, go after the last slot.
function jobSlots(jobs = []) {
  const byNum = new Map();
  const extra = [];
  for (const j of jobs) { if (j.num && !byNum.has(j.num)) byNum.set(j.num, j); else extra.push(j); }
  let maxNum = Math.max(JOB_SLOTS, ...byNum.keys(), 0);
  for (const j of extra) byNum.set(++maxNum, { ...j, num: maxNum });
  return byNum;
}

// Rows of wrapped text a value needs in a column this wide
function wrappedLines(text, width) {
  const perLine = Math.max(1, Math.floor(width * 1.05));
  return String(text ?? '').split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
}

function writeDaySheet(ws, d) {
  const widths = { A: 4.5, B: 24, C: 15.8, D: 26, E: 9, F: 9, G: 7, H: 10, I: 10, J: 10, K: 10, L: 10, M: 10, N: 9, O: 12, P: 16, Q: 32, R: 10, S: 3, T: 11, U: 4, V: 11, W: 4, X: 11, Y: 9, Z: 11, AA: 4 };
  for (const [k, w] of Object.entries(widths)) ws.getColumn(k).width = w;
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1 };
  const base = { name: 'Calibri', size: 11 };
  const set = (ref, value, font = {}, extra = {}) => {
    const c = ws.getCell(ref);
    c.value = value;
    c.font = { ...base, ...font };
    Object.assign(c, extra);
    return c;
  };

  // Header
  ws.getRow(1).height = 24;
  set('E1', 'DAILY JOBS SCHEDULE', { bold: true, size: 20 });
  ws.getRow(2).height = 32;
  set('E2', 'DAY:', { bold: true });
  set('H2', d.day, { bold: true });
  set('I2', 'DATE:', { bold: true });
  if (d.date) {
    const [y, m, dd] = d.date.split('-').map(Number);
    set('K2', new Date(Date.UTC(y, m - 1, dd)), { bold: true }, { numFmt: 'm/d/yyyy', alignment: { horizontal: 'center' } });
  }
  ws.getRow(3).height = 6;
  ws.getRow(4).height = 48;
  const heads = { A: '#', B: 'CUSTOMER / JOB NAME', C: 'CUST. PO# / JOB#', D: 'JOB LOCATION / ADDRESS', E: 'ONSITE TIME', F: 'Trucks', G: '# OF MEN', H: 'CREW', M: 'Called in & Guys know', N: 'Job folder', O: 'How much trash is coming back', P: 'Truck driver emptying truck & est. W/H arrival time', Q: 'INTERNAL NOTES (office only)' };
  for (const [col, t] of Object.entries(heads)) {
    set(`${col}4`, t, { bold: true, size: 10 }, { alignment: { horizontal: 'center', vertical: 'middle', wrapText: true }, border: { bottom: { style: 'double' } } });
  }
  ws.mergeCells('H4:L4');
  ws.getRow(5).height = 6;

  // Jobs — slots keep their numbers; empty slots stay as blank numbered rows
  const byNum = jobSlots(d.jobs);
  let maxNum = Math.max(JOB_SLOTS, ...byNum.keys());
  // The parser ends the last job after two rows, so a big last crew gets a
  // trailing empty slot to close its block.
  if ((byNum.get(maxNum)?.crew || []).length > MAX_CREW_PER_ROW * 2) maxNum++;
  let row = 6;
  for (let n = 1; n <= maxNum; n++) {
    const j = byNum.get(n);
    const crew = j?.crew || [];
    const height = Math.max(2, Math.ceil(crew.length / MAX_CREW_PER_ROW));
    const end = row + height - 1;
    // Make the block tall enough that long text isn't cut off
    const lines = Math.max(...[['customer', 'B'], ['location', 'D'], ['trucks', 'F'], ['trash', 'O'], ['driverReturn', 'P'], ['internalNotes', 'Q']]
      .map(([k, col]) => wrappedLines(j?.[k], widths[col])));
    const rowHeight = Math.max(23.15, Math.ceil((lines * 15) / height));
    for (let r = row; r <= end; r++) ws.getRow(r).height = rowHeight;
    const strike = !!j?.cancelled;
    const c = set(`A${row}`, n, { bold: true, color: { argb: 'FFFFFFFF' } }, { alignment: { horizontal: 'center', vertical: 'middle' } });
    // Job costed: green slot number (the parser only reads the value)
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: j?.costed ? GREEN : BLUE } };
    if (j) {
      const po = j.poJob && /^\d+$/.test(String(j.poJob)) ? Number(j.poJob) : j.poJob;
      const men = j.numMen != null && /^\d+$/.test(String(j.numMen)) ? Number(j.numMen) : j.numMen;
      const wrapMid = { alignment: { horizontal: 'center', vertical: 'middle', wrapText: true } };
      set(`B${row}`, j.customer || null, { bold: true, size: 10, strike }, wrapMid);
      if (j.notes) ws.getCell(`B${row}`).note = { texts: [{ text: String(j.notes) }] };
      set(`C${row}`, po ?? null, { strike }, wrapMid);
      set(`D${row}`, j.location || null, { bold: true, size: 10, strike }, wrapMid);
      set(`E${row}`, j.onsiteTime || null, { strike }, wrapMid);
      set(`F${row}`, j.trucks || null, { strike }, wrapMid);
      set(`G${row}`, men ?? null, { strike }, wrapMid);
      crew.forEach((name, i) => {
        const r = row + Math.floor(i / MAX_CREW_PER_ROW);
        const col = 8 + (i % MAX_CREW_PER_ROW); // H..L
        const cell = ws.getCell(r, col);
        cell.value = name;
        cell.font = { ...base, strike };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });
      if (j.calledIn) set(`M${row}`, j.calledIn, {}, { alignment: { horizontal: 'center', vertical: 'middle' } });
      const [top, below] = folderCells(j.jobFolder);
      if (top) set(`N${row}`, top, {}, { alignment: { horizontal: 'center' } });
      if (below) set(`N${row + 1}`, below, { bold: true }, { alignment: { horizontal: 'center' } });
      if (j.crewTold) set(`M${row + 1}`, 'x', {}, { alignment: { horizontal: 'center', vertical: 'middle' } });
      if (j.trash) set(`O${row}`, j.trash, {}, wrapMid);
      if (j.driverReturn) set(`P${row}`, j.driverReturn, {}, wrapMid);
      if (j.internalNotes) set(`Q${row}`, String(j.internalNotes), { size: 10, strike }, { alignment: { horizontal: 'left', vertical: 'middle', wrapText: true } });
    }
    for (const col of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'O', 'P', 'Q']) {
      if (end > row) ws.mergeCells(`${col}${row}:${col}${end}`);
      ws.getCell(`${col}${row}`).border = border;
    }
    for (let r = row; r <= end; r++) for (let col = 8; col <= 14; col++) ws.getCell(r, col).border = border;
    row = end + 1;
  }

  // Scheduler notes
  row += 1;
  set(`A${row}`, 'SCHEDULER NOTES:', { bold: true, size: 12 });
  ws.mergeCells(`A${row}:D${row}`);
  if (d.notes) {
    const lines = String(d.notes).split('\n').length;
    set(`A${row + 1}`, d.notes, {}, { alignment: { wrapText: true, vertical: 'top' } });
    ws.mergeCells(`A${row + 1}:N${row + 1}`);
    ws.getRow(row + 1).height = Math.max(30, 15 * lines);
  }

  writeRoster(ws, d, base);
}

function writeRoster(ws, d, base) {
  const put = (col, r, text, font = {}) => {
    if (text == null || text === '') return;
    const c = ws.getCell(r, col);
    c.value = text;
    c.font = { ...base, ...font };
  };
  const crews = Object.entries(d.crews || {});
  const outAbove = {}, crossed = {};
  const poolStruck = [];
  for (const u of d.unavailable || []) {
    if (u.foreman && d.crews?.[u.foreman]) {
      if (u.reason === 'crossed out') (crossed[u.foreman] = crossed[u.foreman] || []).push(u);
      else (outAbove[u.foreman] = outAbove[u.foreman] || []).push(u);
    } else poolStruck.push(u);
  }

  // Foreman bands of four (S, U, W, Y)
  let cursor = 5;
  for (let b = 0; b < crews.length; b += NAME_COLS.length) {
    const band = crews.slice(b, b + NAME_COLS.length);
    const above = Math.max(0, ...band.map(([f]) => (outAbove[f] || []).length));
    const header = cursor + above;
    let lastRow = header;
    band.forEach(([foreman, crew], i) => {
      const col = NAME_COLS[i];
      (outAbove[foreman] || []).forEach((u, k, arr) => put(col, header - arr.length + k, u.name));
      put(col, header, foreman, { bold: true });
      if (crew.qual) put(col + 1, header, crew.qual);
      let r = header + 1;
      for (const m of crew.members || []) { put(col, r, m.name); if (m.qual) put(col + 1, r, m.qual); r++; }
      for (const u of crossed[foreman] || []) { put(col, r, u.name, { strike: true }); if (u.qual) put(col + 1, r, u.qual); r++; }
      lastRow = Math.max(lastRow, r - 1);
    });
    cursor = lastRow + 2; // blank row keeps the next band's "out" names separate
  }

  // Pools
  const poolRow = Math.max(cursor, 21);
  const pools = d.pools || {};
  put(20, poolRow, 'Laborers', { bold: true });
  put(22, poolRow, 'DRIVERS', { bold: true });
  put(24, poolRow, 'EXTRA', { bold: true });
  const struckIn = key => poolStruck.filter(u => u.pool === key);
  const lab = [...(pools.laborers || []).map(p => ({ name: p.name })), ...struckIn('laborers').map(u => ({ name: u.name, strike: true }))];
  const drv = [...(pools.drivers || []).map(p => ({ name: p.name })), ...struckIn('drivers').map(u => ({ name: u.name, strike: true }))];
  const ext = [...(pools.extra || []).map(p => ({ name: p.name })), ...struckIn('extra').map(u => ({ name: u.name, strike: true }))];
  lab.forEach((p, i) => put(20, poolRow + 1 + i, p.name, { strike: !!p.strike }));
  drv.forEach((p, i) => put(22, poolRow + 1 + i, p.name, { strike: !!p.strike }));
  ext.forEach((p, i) => put(24 + (i % 3), poolRow + 1 + Math.floor(i / 3), p.name, { strike: !!p.strike }));

  // Unassigned (and crossed-out people with no crew or pool) — loose in R
  const loose = [...(d.unassigned || []).map(u => ({ name: u.name })), ...poolStruck.filter(u => !u.pool).map(u => ({ name: u.name, strike: true }))];
  loose.forEach((u, i) => put(18, poolRow + 1 + i, u.name, { strike: !!u.strike }));
}
