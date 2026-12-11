// Pure helpers for the Schedule search (see ForwardSearch.jsx)
import { DAY_ORDER, getSaturdayKey, prevWeekSatKey, jobMatchesQuery, isOvertimeStart } from './scheduleUtils.js';

const nextSat = k => { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() + 7); return getSaturdayKey(d); };

// Saturday keys: `back` weeks before the start week, the start week, and `ahead - 1` after it
export function searchWeeks(fromDate, ahead, back) {
  const start = getSaturdayKey(new Date(fromDate + 'T12:00:00'));
  const keys = [start];
  for (let i = 1, k = start; i < ahead; i++) { k = nextSat(k); keys.push(k); }
  for (let i = 0, k = start; i < back; i++) { k = prevWeekSatKey(k); keys.unshift(k); }
  return keys;
}

// Matching jobs grouped by date, oldest first, from `fromDate` on (or from
// the first loaded past week when past search is on)
export function forwardMatches(weeksCache, weeks, fromDate, q, includePast) {
  const groups = [];
  const seen = new Set();
  for (const k of weeks) {
    const wd = weeksCache?.[k];
    if (!wd) continue;
    for (const dn of DAY_ORDER) {
      const dd = wd[dn];
      if (!dd?.date || seen.has(dd.date)) continue;
      seen.add(dd.date);
      if (!includePast && dd.date < fromDate) continue;
      const hits = (dd.jobs || []).filter(j => jobMatchesQuery(j, q))
        .sort((a, b) => (!!a.cancelled - !!b.cancelled) || (isOvertimeStart(a.onsiteTime) - isOvertimeStart(b.onsiteTime)));
      if (hits.length) groups.push({ date: dd.date, day: dn, past: dd.date < fromDate, entries: hits.map(job => ({ date: dd.date, day: dn, job })) });
    }
  }
  return groups.sort((a, b) => a.date.localeCompare(b.date));
}

