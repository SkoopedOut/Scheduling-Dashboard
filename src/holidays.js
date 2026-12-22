// ── Holidays ─────────────────────────────────────────────────
// Union holidays are days the crews are normally off, so shifting a job
// skips them. Other federal holidays are only flagged (installers often
// still work Columbus Day or Veterans Day). A holiday that falls on a
// weekend is also observed on the nearest weekday (Saturday -> Friday,
// Sunday -> Monday). No imports, so any module can use it.
//
// Holidays can also be edited in the app (Help → Company settings → Holidays)
// and are saved in SharePoint. A year edited there replaces the built-in
// list for that year; years never edited there use the lists below.
//
// To change the built-in list in code instead: add or remove a union holiday for a year, edit UNION_CALENDARS below:
// one line per day, [date, name] (add true as a third item for "observed").
// A year listed there uses ONLY that list (copied from the Local's printed
// calendar). Years not listed fall back to the standard rules in definitions().

import { SITE, onSettingsChange } from './siteConfig.js';

const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

// nth weekday of a month (n = 1..4), weekday 0 = Sunday
function nthWeekday(y, m, weekday, n) {
  const first = new Date(y, m - 1, 1, 12).getDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
}
function lastWeekday(y, m, weekday) {
  const last = new Date(y, m, 0, 12);
  return last.getDate() - ((last.getDay() - weekday + 7) % 7);
}

function definitions(y) {
  const thanks = nthWeekday(y, 11, 4, 4);
  return [
    { date: iso(y, 1, 1), name: 'New Year’s Day', union: true },
    { date: iso(y, 1, nthWeekday(y, 1, 1, 3)), name: 'Martin Luther King Jr. Day', union: false },
    { date: iso(y, 2, nthWeekday(y, 2, 1, 3)), name: 'Presidents’ Day', union: false },
    { date: iso(y, 5, lastWeekday(y, 5, 1)), name: 'Memorial Day', union: true },
    { date: iso(y, 6, 19), name: 'Juneteenth', union: false },
    { date: iso(y, 7, 4), name: 'Independence Day', union: true },
    { date: iso(y, 9, nthWeekday(y, 9, 1, 1)), name: 'Labor Day', union: true },
    { date: iso(y, 10, nthWeekday(y, 10, 1, 2)), name: 'Columbus Day', union: false },
    { date: iso(y, 11, 11), name: 'Veterans Day', union: false },
    { date: iso(y, 11, thanks), name: 'Thanksgiving', union: true },
    { date: iso(y, 11, thanks + 1), name: 'Day after Thanksgiving', union: true },
    { date: iso(y, 12, 25), name: 'Christmas Day', union: true },
  ];
}

const UNION_CALENDARS = {
  // Local 339 calendar 2027
  2027: [
    ['2027-01-01', 'New Year’s Day'],
    ['2027-01-18', 'Martin Luther King Jr. Day'],
    ['2027-02-15', 'Presidents’ Day'],
    ['2027-04-19', 'Patriots’ Day'],
    ['2027-05-31', 'Memorial Day'],
    ['2027-07-05', 'Independence Day', true],
    ['2027-09-06', 'Labor Day'],
    ['2027-10-11', 'Columbus Day'],
    ['2027-11-11', 'Veterans Day'],
    ['2027-11-25', 'Thanksgiving'],
    ['2027-12-25', 'Christmas Day'],
  ],
};

const cache = new Map();
// { 'YYYY-MM-DD': { name, union, observed } } for dates in year y (including
// weekday observances of holidays from the neighbouring years)
function yearMap(y) {
  if (cache.has(y)) return cache.get(y);
  const saved = SITE.holidays && SITE.holidays[String(y)];
  if (Array.isArray(saved)) {
    const m = {};
    for (const h of saved) m[h.date] = { name: h.name, union: !!h.union, observed: !!h.observed };
    cache.set(y, m);
    return m;
  }
  const map = builtinMap(y);
  cache.set(y, map);
  return map;
}

function builtinMap(y) {
  const map = {};
  if (UNION_CALENDARS[y]) {
    for (const [date, name, observed] of UNION_CALENDARS[y]) map[date] = { name, union: true, observed: !!observed };
    return map;
  }
  for (const yy of [y - 1, y, y + 1]) {
    for (const h of definitions(yy)) {
      const dow = new Date(h.date + 'T12:00:00').getDay();
      let date = h.date, observed = false;
      if (dow === 6) { date = shift(h.date, -1); observed = true; }
      else if (dow === 0) { date = shift(h.date, 1); observed = true; }
      if (date.slice(0, 4) !== String(y)) continue;
      // A union holiday wins over a federal one landing on the same date
      if (!map[date] || (h.union && !map[date].union)) map[date] = { name: h.name, union: h.union, observed };
    }
  }
  return map;
}

onSettingsChange(() => cache.clear());

// The built-in holidays for a year as a sorted list, used to start editing a year
export function builtinHolidays(y) {
  return Object.entries(builtinMap(Number(y)))
    .map(([date, h]) => ({ date, name: h.name, union: h.union, observed: h.observed }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function shift(isoDate, days) {
  const d = new Date(isoDate + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

// The holiday on a date, or null. { name, union, observed, label }
export function holidayOn(date) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const h = yearMap(Number(date.slice(0, 4)))[date];
  if (!h) return null;
  return { ...h, label: `${h.union ? 'Union holiday' : 'Holiday'}: ${h.name}${h.observed ? ' (observed)' : ''}` };
}

export const isUnionHoliday = date => !!holidayOn(date)?.union;
