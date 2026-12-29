// ── Job series ───────────────────────────────────────────────
// A multi-day job is the same customer / PO on several days (often across
// weeks). These pure helpers find those days, work out where they land when
// the start date moves, apply a mass edit, and flag problems. Nothing here
// touches SharePoint; App.jsx does the saving.
import { DAY_ORDER, isOvertimeStart, canonicalName, isNonPerson, hasDriverTag, getSaturdayKey } from './scheduleUtils.js';
import { holidayOn, isUnionHoliday } from './holidays.js';

const norm = s => String(s ?? '').trim().toLowerCase();
const lc = s => canonicalName(s).toLowerCase();

// ── Dates ────────────────────────────────────────────────────
const toIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return toIso(d); };
export const dowOf = iso => new Date(iso + 'T12:00:00').getDay();
export const dayNameOf = iso => DAY_ORDER[dowOf(iso)];
export const isWeekend = iso => { const w = dowOf(iso); return w === 0 || w === 6; };
// A day a crew normally works: Monday to Friday and not a union holiday
export const isWorkday = iso => !isWeekend(iso) && !isUnionHoliday(iso);
export const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);

// Which dates of a multi-day job need the job folder: the first day, and any day
// that restarts after a break (a normal workday with nobody scheduled). Weekends
// and union holidays are not breaks. Returns the dates that should NOT get it.
export function datesWithoutFolder(dates) {
  const sorted = [...new Set(dates)].sort();
  const none = [];
  for (let i = 1; i < sorted.length; i++) {
    let broke = false;
    for (let d = addDays(sorted[i - 1], 1); d < sorted[i]; d = addDays(d, 1)) if (isWorkday(d)) { broke = true; break; }
    if (!broke) none.push(sorted[i]);
  }
  return none;
}

export function nextWorkday(iso) { let d = iso; while (!isWorkday(d)) d = addDays(d, 1); return d; }
// k workdays after a workday
export function addWorkdays(iso, k) {
  let d = iso;
  for (let i = 0; i < k; i++) { d = addDays(d, 1); while (!isWorkday(d)) d = addDays(d, 1); }
  return d;
}
const weekdaysBetween = (a, b) => { // Mon-Fri days in (a, b]
  let n = 0;
  for (let d = addDays(a, 1); d <= b; d = addDays(d, 1)) if (!isWeekend(d)) n++;
  return n;
};

// ── Finding the days of one job ──────────────────────────────
// 'regular' = weekday, normal hours · 'ot' = weekday with an overtime start
// time · 'weekend' = Saturday or Sunday. They are handled as separate groups.
export function groupOf(date, job) {
  if (isWeekend(date)) return 'weekend';
  return isOvertimeStart(job?.onsiteTime) ? 'ot' : 'regular';
}
export const GROUP_LABEL = { regular: 'Regular hours', ot: 'Overtime start times', weekend: 'Weekends' };

// Same customer, and the same PO / job # when both have one
function matches(src, j) {
  if (norm(src.customer) !== norm(j.customer) || !norm(src.customer)) return null;
  const a = norm(src.poJob), b = norm(j.poJob);
  if (a && b && a !== b) return null;
  const sa = norm(src.location), sb = norm(j.location);
  return { addressDiffers: !!(sa && sb && sa !== sb) };
}

// weeks: { satKey: week }. Returns every day of this job from the source day
// on, in date order. Stops at a gap of more than `maxGap` days.
export function findSeries(weeks, source, { maxGap = 10 } = {}) {
  const all = [];
  for (const [sat, week] of Object.entries(weeks || {})) {
    for (const day of DAY_ORDER) {
      const dd = week?.[day];
      if (!dd?.date || dd.date < source.date) continue;
      for (const job of dd.jobs || []) {
        if (job.cancelled && job.id !== source.job.id) continue;
        const isSource = job.id === source.job.id;
        const m = isSource ? { addressDiffers: false } : matches(source.job, job);
        if (m) all.push({ key: `${sat}:${day}:${job.id}`, sat, day, date: dd.date, job, group: groupOf(dd.date, job), addressDiffers: m.addressDiffers, isSource });
      }
    }
  }
  all.sort((a, b) => a.date.localeCompare(b.date) || (a.job.num ?? 0) - (b.job.num ?? 0));
  const out = [];
  let last = source.date;
  for (const r of all) {
    if (daysBetween(last, r.date) > maxGap) break;
    out.push(r); last = r.date;
  }
  return out;
}

// ── Where each day lands ─────────────────────────────────────
// rows: the selected days. newStart: the date the first weekday should land
// on (a weekend or union holiday rolls to the next workday). Weekdays keep
// their order and gaps and skip weekends and union holidays. Weekend days
// move by the same number of calendar days and stay on their weekday.
// Returns { key: isoDate }.
export function planShift(rows, newStart) {
  const out = {};
  if (!rows.length) return out;
  if (!newStart) { for (const r of rows) out[r.key] = r.date; return out; }
  const weekdayRows = rows.filter(r => r.group !== 'weekend');
  const dates = new Set(rows.map(r => r.date));
  const anchor = (weekdayRows.length ? weekdayRows : rows).reduce((m, r) => (r.date < m ? r.date : m), '9999-12-31');
  const start = weekdayRows.length ? nextWorkday(newStart) : newStart;
  // Union holidays between the first day and a later day that nobody was scheduled on
  // are not counted, so a job that skipped a holiday stays contiguous after the move
  const offsetOf = date => {
    let n = weekdaysBetween(anchor, date);
    for (let d = addDays(anchor, 1); d <= date; d = addDays(d, 1)) if (!isWeekend(d) && isUnionHoliday(d) && !dates.has(d)) n--;
    return Math.max(0, n);
  };
  const delta = daysBetween(anchor, start);
  for (const r of rows) {
    if (r.group === 'weekend') {
      const moved = addDays(r.date, delta);
      out[r.key] = addDays(moved, (dowOf(r.date) - dowOf(moved) + 7) % 7);
    } else out[r.key] = addWorkdays(start, offsetOf(r.date));
  }
  return out;
}

// ── Mass edit ────────────────────────────────────────────────
// patch: { fields: { onsiteTime?, trucks?, numMen?, calledIn?, location?, notes?, internalNotes? },
//          crew: null | { mode: 'replace' | 'add' | 'remove', names: [...] } }
export const PATCH_FIELDS = ['onsiteTime', 'trucks', 'numMen', 'calledIn', 'location', 'notes', 'internalNotes'];
const personCount = crew => (crew || []).filter(n => !isNonPerson(n) && !hasDriverTag(n)).length;

export function patchCrew(crew, { mode, names }) {
  const list = [...(crew || [])];
  const want = new Set((names || []).map(lc));
  if (mode === 'replace') return [...names];
  if (mode === 'remove') return list.filter(n => !want.has(lc(n)));
  const have = new Set(list.map(lc));
  return [...list, ...names.filter(n => !have.has(lc(n)))];
}

export function applyPatch(job, patch) {
  if (!patch) return { ...job };
  const out = { ...job };
  const f = patch.fields || {};
  for (const k of Object.keys(f)) {
    const v = String(f[k] ?? '').trim();
    if (k === 'notes' || k === 'internalNotes') out[k] = v;
    else if (k === 'numMen') out.numMen = /^\d+$/.test(v) ? parseInt(v, 10) : (v || out.numMen);
    else out[k] = v || null;
  }
  if (patch.crew && patch.crew.names?.length) {
    const before = personCount(job.crew);
    out.crew = patchCrew(job.crew, patch.crew);
    // Keep "# of men" in step when it was just the crew count
    if (!('numMen' in f) && Number(job.numMen) === before) out.numMen = personCount(out.crew);
  }
  return out;
}

export function hasPatch(patch) {
  return !!patch && (Object.keys(patch.fields || {}).length > 0 || !!patch.crew?.names?.length);
}

// ── Problems on the new dates ────────────────────────────────
// Returns strings for: holiday, weekend, crew who are out, crew already on
// another job in the same slot (regular / overtime). `moving` is the set of
// job ids being moved, so a job never conflicts with itself or its own series.
export function problemsFor({ date, job, weeks, moving }) {
  const notes = [];
  const h = holidayOn(date);
  if (h) notes.push({ level: h.union ? 'warn' : 'info', text: h.label });
  if (isWeekend(date) && !h) notes.push({ level: 'info', text: `${dayNameOf(date)}: weekend` });
  const dd = weeks?.[getSaturdayKey(new Date(date + 'T12:00:00'))]?.[dayNameOf(date)];
  if (!dd) return notes;
  const slot = isOvertimeStart(job.onsiteTime) ? 'ot' : 'am';
  const out = new Map((dd.unavailable || []).map(u => [lc(u.name), u]));
  const po = norm(job.poJob);
  const seen = new Set();
  for (const raw of job.crew || []) {
    if (isNonPerson(raw)) continue;
    const k = lc(raw);
    if (seen.has(k)) continue;
    seen.add(k);
    if (out.has(k)) notes.push({ level: 'warn', text: `${canonicalName(raw)} is out` });
    for (const o of dd.jobs || []) {
      if (o.cancelled || moving.has(o.id)) continue;
      if ((isOvertimeStart(o.onsiteTime) ? 'ot' : 'am') !== slot) continue;
      if (po && norm(o.poJob) === po) continue;
      if ((o.crew || []).some(n => !isNonPerson(n) && lc(n) === k)) notes.push({ level: 'warn', text: `${canonicalName(raw)} is on #${o.num} ${o.customer}` });
    }
  }
  return notes;
}

// ── The write plan ───────────────────────────────────────────
// dates: { key: isoDate }. Returns one item per day that changes
// (a new date, or a mass edit): { fromSat, fromDay, id, toSat, toDay, toDate, job }
export function buildItems(rows, dates, patch) {
  const items = [];
  for (const r of rows) {
    const toDate = dates[r.key] || r.date;
    const job = applyPatch(r.job, patch);
    const same = toDate === r.date;
    if (same && !hasPatch(patch)) continue;
    if (!same) job.crewTold = false; // new date, so the guys need telling again
    items.push({ fromSat: r.sat, fromDay: r.day, id: r.job.id, toSat: getSaturdayKey(new Date(toDate + 'T12:00:00')), toDay: dayNameOf(toDate), toDate, job });
  }
  return items;
}

// ── Repeat folder flags ──────────────────────────────────────
// Ids of jobs whose stored folder status "Needed" is only a repeat: the same
// job (customer, and PO when both have one) was also on the day before, where
// the day before means the previous normal workday, or a weekend day between.
// Weeks that are not loaded are unknown, so those days keep showing Needed.
// Display only: nothing stored changes.
export function repeatFolderIds(weeks) {
  const byDate = new Map();
  for (const week of Object.values(weeks || {})) {
    for (const day of DAY_ORDER) {
      const dd = week?.[day];
      if (!dd?.date) continue;
      byDate.set(dd.date, (dd.jobs || []).filter(j => !j.cancelled));
    }
  }
  const out = new Set();
  for (const [date, jobs] of byDate) {
    for (const job of jobs) {
      if (job.jobFolder !== 'y') continue;
      let p = addDays(date, -1);
      const span = [p];
      while (!isWorkday(p) && span.length < 14) { p = addDays(p, -1); span.push(p); }
      if (span.some(d => (byDate.get(d) || []).some(o => o.id !== job.id && matches(job, o)))) out.add(job.id);
    }
  }
  return out;
}
