// What changed between two copies of a site-owned week, as history
// entries, and how to put one entry back. Pure functions: no React, no
// SharePoint, so they can be tested on their own.
//
// Entry shapes (who/when are stamped when the entry is saved):
//   { kind:'added',   day, date, jobId, num, customer, details, after }
//   { kind:'removed', day, date, jobId, num, customer, details, before }
//   { kind:'changed', day, date, jobId, num, customer, details, before, after, fromDay? }
//   { kind:'out',     day, date, details, before:[…], after:[…] }
//   { kind:'notes',   day, date, details, before:'…', after:'…' }
// A revert is saved as a normal entry with `revertOf` = the id it undid.
import { dayRecord } from './weekStore.js';
import { upsertJob, deleteJob, setOut, setNotes } from './weekEdits.js';
import { diffJobFields } from './changeLog.js';
import { DAY_ORDER } from './scheduleUtils.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function jobsById(week) {
  const m = new Map();
  for (const day of DAY_ORDER) {
    for (const j of dayRecord(week?.[day]).jobs) m.set(j.id, { day, job: j });
  }
  return m;
}

const outText = list => list.map(o => o.reason === 'crossed out' ? `${o.name} (crossed out)` : o.name);

export function diffWeeks(before, after) {
  const entries = [];
  const A = jobsById(before), B = jobsById(after);
  const dateOf = day => after?.[day]?.date || before?.[day]?.date || null;
  for (const [id, b] of B) {
    const a = A.get(id);
    const base = { day: b.day, date: dateOf(b.day), jobId: id, num: b.job.num, customer: b.job.customer };
    if (!a) {
      entries.push({ ...base, kind: 'added', details: [`${b.job.onsiteTime || 'TBD'}${b.job.location ? ` · ${b.job.location}` : ''}`], after: b.job });
    } else if (a.day !== b.day || !same(a.job, b.job)) {
      const details = diffJobFields(a.job, b.job);
      if (a.day !== b.day) details.unshift(`Moved ${a.day} → ${b.day}`);
      entries.push({ ...base, kind: 'changed', details, before: a.job, after: b.job, ...(a.day !== b.day ? { fromDay: a.day } : {}) });
    }
  }
  for (const [id, a] of A) {
    if (!B.has(id)) entries.push({ kind: 'removed', day: a.day, date: dateOf(a.day), jobId: id, num: a.job.num, customer: a.job.customer, details: [], before: a.job });
  }
  for (const day of DAY_ORDER) {
    const ra = dayRecord(before?.[day]), rb = dayRecord(after?.[day]);
    if (!same(ra.out, rb.out)) {
      const was = new Set(outText(ra.out)), now = new Set(outText(rb.out));
      const details = [...[...now].filter(n => !was.has(n)).map(n => `+ ${n}`), ...[...was].filter(n => !now.has(n)).map(n => `− ${n}`)];
      entries.push({ kind: 'out', day, date: dateOf(day), details: details.length ? details : ['Reasons changed'], before: ra.out, after: rb.out });
    }
    if ((ra.notes || '') !== (rb.notes || '')) {
      entries.push({ kind: 'notes', day, date: dateOf(day), details: [rb.notes ? 'Day notes edited' : 'Day notes cleared'], before: ra.notes || '', after: rb.notes || '' });
    }
  }
  return entries;
}

// Has the thing this entry changed been changed again since?
export function changedSince(week, entry) {
  if (entry.kind === 'out') return !same(dayRecord(week?.[entry.day]).out, entry.after);
  if (entry.kind === 'notes') return (dayRecord(week?.[entry.day]).notes || '') !== (entry.after || '');
  const cur = jobsById(week).get(entry.jobId);
  if (entry.kind === 'removed') return !!cur;
  if (!cur) return true;
  return cur.day !== entry.day || !same(cur.job, dayRecord({ jobs: [entry.after] }).jobs[0]);
}

// Put the week back the way it was before `entry` (mutates and returns it)
export function revertEntry(week, entry) {
  const cur = entry.jobId ? jobsById(week).get(entry.jobId) : null;
  switch (entry.kind) {
    case 'added':
      if (cur) deleteJob(week, cur.day, entry.jobId);
      return week;
    case 'removed':
      if (cur) deleteJob(week, cur.day, entry.jobId);
      return upsertJob(week, entry.day, entry.before);
    case 'changed': {
      const target = entry.fromDay || entry.day;
      if (cur && cur.day !== target) deleteJob(week, cur.day, entry.jobId);
      return upsertJob(week, target, entry.before);
    }
    case 'out': return setOut(week, entry.day, entry.before || []);
    case 'notes': return setNotes(week, entry.day, entry.before || '');
    default: return week;
  }
}

// Short summary for a revert entry's own details line
export function revertLabel(entry) {
  const what = entry.customer ? `${entry.customer}${entry.num ? ` #${entry.num}` : ''}` : entry.kind === 'out' ? 'who’s out' : 'day notes';
  const verb = { added: 'Removed the added job', removed: 'Put back the removed job', changed: 'Undid the change to', out: 'Undid the change to', notes: 'Undid the change to' }[entry.kind] || 'Undid';
  return entry.kind === 'added' || entry.kind === 'removed' ? `${verb} (${what})` : `${verb} ${what}`;
}
