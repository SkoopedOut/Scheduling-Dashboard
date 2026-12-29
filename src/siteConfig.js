// ============================================================
// Company settings
//
// Two layers, so the same code can serve any company:
//
// 1. BOOT — what the app needs BEFORE anyone signs in: the Microsoft
//    sign-in IDs and where the SharePoint site is. Read from
//    public/config.json, which ships next to the website (edit that one
//    file, no code change). Missing values fall back to the defaults below.
//
// 2. SITE — everything else that is company-specific: wording, foremen,
//    PMs, who makes job folders, overtime hours. Read after sign-in from
//      Documents/Schedule/Site Data/settings.json
//    and edited in the app (Help → Company settings). A missing file or
//    field keeps the default, so nothing breaks while it's set up.
//
// This module has no imports so any other module can use it.
// ============================================================

export const BOOT_DEFAULTS = {
  clientId: '033521cc-16fc-4e1d-92d6-48cd61b46c00',
  tenantId: '1318af2f-0125-4b9b-91ee-ffa4262434db',
  // Graph site address: hostname, a colon, then the site path
  siteUrl: 'hubofficeinc.sharepoint.com:/sites/SchedulingTeam',
  // Document library name as Graph reports it (not always the name shown in SharePoint)
  driveName: 'Documents',
};
export const BOOT = { ...BOOT_DEFAULTS };

export async function loadBootConfig(baseUrl = '/') {
  try {
    const res = await fetch(`${baseUrl}config.json?_cb=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return BOOT;
    const cfg = await res.json();
    for (const k of Object.keys(BOOT_DEFAULTS)) {
      if (typeof cfg[k] === 'string' && cfg[k].trim()) BOOT[k] = cfg[k].trim();
    }
  } catch { /* no config.json: keep the defaults */ }
  return BOOT;
}

// Color names a setting may use (mapped to theme colors in scheduleUtils)
// Blue = journeyman and green = apprentice on the schedule, so foremen can't use them
export const ROLE_COLORS = ['blue', 'green'];
export const COLOR_NAMES = ['blue', 'orange', 'green', 'pink', 'purple', 'cyan', 'brown', 'mint', 'indigo', 'teal', 'red', 'yellow', 'gray'];

export const SITE_DEFAULTS = {
  company: 'Hub Office',
  team: 'Scheduling Team',
  emailDomain: 'hubofficeinc.com',
  // Who makes job folders (the "SM" marks in the log book's folder column)
  folderOwner: { initials: 'SM', name: 'Stephanie MacFarland', short: 'Stephanie' },
  // Initials used in the log book's "Called in" column. Names are optional.
  // A PM with a Teams email gets the Teams send for the jobs they called in.
  pms: [
    { initials: 'D', name: '', email: '', color: 'blue' },
    { initials: 'R', name: '', email: '', color: 'orange' },
    { initials: 'G', name: '', email: '', color: 'green' },
    { initials: 'J', name: '', email: '', color: 'purple' },
    { initials: 'JE', name: '', email: '', color: 'pink' },
  ],
  // Foremen in the order crews are listed, each with a color
  foremen: [
    { name: 'Jeremy', color: 'indigo' }, { name: 'Phil', color: 'orange' }, { name: 'Matt', color: 'teal' },
    { name: 'Kritter', color: 'pink' }, { name: 'Eddie', color: 'purple' }, { name: 'Craig', color: 'cyan' },
    { name: 'Ayotte', color: 'brown' }, { name: 'Brian', color: 'mint' },
  ],
  // Overtime: a start before `beforeHour`, or at/after `fromHour` (24-hour clock)
  overtime: { beforeHour: 6, fromHour: 14 },
  // Holidays edited in the app, by year: { '2027': [{ date, name, union, observed }] }.
  // A year listed here replaces the built-in holidays for that year (see holidays.js).
  holidays: {},
};

export const FOREMAN_COLOR_NAMES = COLOR_NAMES.filter(c => !ROLE_COLORS.includes(c));

const clone = o => JSON.parse(JSON.stringify(o));
export const SITE = clone(SITE_DEFAULTS);
// The last settings seen are kept in the browser so the sign-in screen and
// first paint already use the right names; the file in SharePoint wins.
const CACHE_KEY = 'hub-site-settings';

function hourLabel(h) {
  const n = Number(h);
  if (!Number.isFinite(n)) return '';
  const hr = Math.floor(n), min = Math.round((n - hr) * 60);
  const ap = hr < 12 || hr === 24 ? 'AM' : 'PM';
  const h12 = hr % 12 === 0 ? 12 : hr % 12;
  return `${h12}${min ? `:${String(min).padStart(2, '0')}` : ''} ${ap}`;
}
export const overtimeText = () => ({ before: hourLabel(SITE.overtime.beforeHour), from: hourLabel(SITE.overtime.fromHour) });

// Keep only well-formed values; anything missing or wrong keeps the default
export function cleanSettings(raw) {
  const d = SITE_DEFAULTS, r = raw && typeof raw === 'object' ? raw : {};
  const str = (v, def) => (typeof v === 'string' && v.trim() ? v.trim() : def);
  const color = (v, i) => (COLOR_NAMES.includes(v) ? v : COLOR_NAMES[i % COLOR_NAMES.length]);
  const pms = Array.isArray(r.pms)
    ? r.pms.filter(p => p && str(p.initials, '')).map((p, i) => ({ initials: str(p.initials, '').toUpperCase(), name: str(p.name, ''), email: str(p.email, ''), color: color(p.color, i) }))
    : clone(d.pms);
  const foremen = Array.isArray(r.foremen)
    ? r.foremen.filter(f => f && str(f.name, '')).map((f, i) => ({ name: str(f.name, ''), color: color(f.color, i) }))
    : clone(d.foremen);
  // Older settings may still give a foreman blue or green: move them to a free color
  const taken = new Set(foremen.map(f => f.color));
  for (const f of foremen) if (ROLE_COLORS.includes(f.color)) {
    f.color = FOREMAN_COLOR_NAMES.find(c => !taken.has(c)) || FOREMAN_COLOR_NAMES[0];
    taken.add(f.color);
  }
  const fo = r.folderOwner || {};
  const hour = (v, def) => (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 24 ? Number(v) : def);
  const holidays = {};
  if (r.holidays && typeof r.holidays === 'object' && !Array.isArray(r.holidays)) {
    for (const [y, list] of Object.entries(r.holidays)) {
      if (!/^\d{4}$/.test(y) || !Array.isArray(list)) continue;
      const seen = new Set(), out = [];
      for (const h of list) {
        if (!h || typeof h.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(h.date) || h.date.slice(0, 4) !== y || seen.has(h.date)) continue;
        seen.add(h.date);
        out.push({ date: h.date, name: str(h.name, 'Holiday'), union: h.union !== false, observed: !!h.observed });
      }
      holidays[y] = out.sort((a, b) => a.date.localeCompare(b.date));
    }
  }
  return {
    holidays,
    company: str(r.company, d.company),
    team: str(r.team, d.team),
    emailDomain: str(r.emailDomain, d.emailDomain).replace(/^@/, ''),
    folderOwner: { initials: str(fo.initials, d.folderOwner.initials).toUpperCase(), name: str(fo.name, d.folderOwner.name), short: str(fo.short, str(fo.name, d.folderOwner.short).split(' ')[0]) },
    pms, foremen,
    overtime: { beforeHour: hour(r.overtime?.beforeHour, d.overtime.beforeHour), fromHour: hour(r.overtime?.fromHour, d.overtime.fromHour) },
  };
}

const listeners = new Set();
export function onSettingsChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// Replace SITE in place (every module holds the same object) and tell listeners
export function applySettings(raw) {
  const next = cleanSettings(raw);
  for (const k of Object.keys(SITE)) delete SITE[k];
  Object.assign(SITE, next);
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch { /* storage off */ }
  listeners.forEach(fn => { try { fn(SITE); } catch (e) { console.warn('settings listener failed', e); } });
  return SITE;
}

export function pmLabel(initials) {
  const k = String(initials || '').toUpperCase();
  const pm = SITE.pms.find(p => p.initials === k);
  return pm?.name ? `Called in by ${pm.name} (${k})` : `Called in by project manager “${k}”`;
}

// Start from the cached copy, if any
try { const c = localStorage.getItem(CACHE_KEY); if (c) Object.assign(SITE, cleanSettings(JSON.parse(c))); } catch { /* none */ }
