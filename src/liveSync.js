// ============================================================
// Near-instant updates.
//
// The site has no server to push changes, so each open screen asks
// SharePoint every few seconds "which version is each file on?". Only the
// version tags come back (no file contents), bundled into one request.
// App.jsx downloads a file only when its tag has changed.
//
// Cost per check is about 5 SharePoint resource units, so ten open screens
// at 4s use ~750 of the 1,250 per minute a small tenant gets. Don't lower
// LIVE_CHECK_MS without redoing that sum.
// ============================================================
import { BOOT } from './siteConfig.js';
import { getTokenSilent } from './auth.js';
import { resolveDrive, DATA_FOLDER } from './weekStore.js';
import { PROFILE_PATH } from './profiles.js';

export const LIVE_CHECK_MS = 4000;
export const LIVE_MAX_WAIT_MS = 60000;

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
const encodePath = p => encodeURIComponent(p).replace(/%2F/g, '/');

// { 'Schedule/Site Data/2027/2027-01-09.json': eTag, … } for every week file
// of `years`, roster.json, settings.json and installers.json. A file that
// isn't there is left out. Throws unless every part was answered.
export async function fetchVersions(years) {
  const token = await getTokenSilent();
  if (!token) throw new Error('Sign in again to keep getting updates.');
  const driveId = await resolveDrive(token);
  const cb = `_cb=${Date.now()}`;
  const folders = [DATA_FOLDER, ...years.map(y => `${DATA_FOLDER}/${y}`)];
  const requests = folders.map((f, i) => ({
    id: String(i), method: 'GET',
    url: `/drives/${driveId}/root:/${encodePath(f)}:/children?$select=name,eTag&$top=500&${cb}`,
  }));
  requests.push({ id: 'profiles', method: 'GET', url: `/drives/${driveId}/root:/${encodePath(PROFILE_PATH)}?$select=name,eTag&${cb}` });

  const res = await fetch(`${GRAPH_BASE}/$batch`, {
    method: 'POST', cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests }),
  });
  if (!res.ok) throw failed(res.status, res.headers.get('Retry-After'));

  const out = {};
  for (const r of (await res.json()).responses || []) {
    if (r.status === 404) continue;
    if (r.status !== 200) throw failed(r.status, r.headers?.['Retry-After']);
    if (r.id === 'profiles') out[PROFILE_PATH] = r.body.eTag;
    else for (const item of r.body.value || []) out[`${folders[+r.id]}/${item.name}`] = item.eTag;
  }
  return out;
}

function failed(status, retryAfter) {
  const e = new Error(`Couldn't check for changes (${status}).`);
  e.retryAfter = (Number(retryAfter) || 0) * 1000;
  return e;
}
