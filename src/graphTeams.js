import { getTokenForScopes } from './auth.js';
import { profileFor, cleanJobCrewName, personLabel } from './profiles.js';
import { SITE } from './siteConfig.js';

// ============================================================
// Send schedule messages to Teams as the signed-in scheduler.
//
// Flow per job:
//   1. resolve each crew member's Teams email -> Entra user id
//   2. POST /chats            create a group chat (topic = job name)
//   3. POST /chats/{id}/messages   post the schedule text
//
// All delegated — the message appears as the scheduler, not a bot.
// Channel/chat posting has no application-permission path in Graph,
// so this is the only supported model. See TEAMS-SETUP.md.
// ============================================================

const GRAPH = 'https://graph.microsoft.com/v1.0';

// Teams renders plain text literally (asterisks show, newlines collapse).
// Convert our line-based message to safe HTML: escape, <br> for newlines,
// bold the "Label:" prefixes, and keep the tab indent on Trucks visible.
export function messageToHtml(text) {
  const esc = s => s
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = String(text || '').split('\n').map(line => {
    const tabbed = line.startsWith('\t');
    let s = esc(line.replace(/^\t/, ''));
    // Bold a leading "Label:" (word/# prefix).
    s = s.replace(/^([A-Za-z#][\w #/]*?:)/, '<b>$1</b>');
    if (tabbed) s = '&nbsp;&nbsp;&nbsp;&nbsp;' + s;
    return s;
  });
  return lines.join('<br>');
}

// Delegated scopes needed for group-chat messaging. Requested incrementally
// the first time a scheduler sends; consent is theirs, grant is IT's.
export const TEAMS_SCOPES = ['Chat.Create', 'ChatMessage.Send', 'User.Read.All'];

async function graph(method, path, token, body) {
  const res = await fetch(`${GRAPH}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json())?.error?.message || ''; } catch { /* ignore */ }
    const err = new Error(`Graph ${method} ${path} failed (${res.status})${detail ? `: ${detail}` : ''}`);
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return null;
  return res.json();
}

// Resolve a Teams email to an Entra user id. Returns null if not found.
async function resolveUserId(email, token, cache) {
  const key = email.trim().toLowerCase();
  if (cache.has(key)) return cache.get(key);
  try {
    // userPrincipalName or mail both work as the key for /users/{id|upn}.
    const user = await graph('GET', `/users/${encodeURIComponent(key)}?$select=id,displayName`, token);
    cache.set(key, user.id);
    return user.id;
  } catch (e) {
    if (e.status === 404) { cache.set(key, null); return null; }
    throw e;
  }
}

// The job's PM(s), from the "Called in" initials ("D", "JE", "D/R").
export function jobPms(job) {
  const codes = String(job.calledIn || '').toUpperCase().split(/[\s/,&+]+/).filter(Boolean);
  return [...new Set(codes)].map(code => {
    const pm = SITE.pms.find(p => p.initials === code);
    return { code, name: `${pm?.name || `PM ${code}`}${pm?.name ? ' (PM)' : ''}`, email: pm?.email?.trim() || '' };
  });
}

// Everyone a job's message goes to: the crew plus the job's PM.
export function jobSendList(job, profiles) {
  const { recipients, missing } = jobRecipients(job, profiles);
  const list = [...recipients];
  const noPmEmail = [];
  for (const pm of jobPms(job)) {
    if (!pm.email) noPmEmail.push(pm);
    else if (!list.some(r => r.email.toLowerCase() === pm.email.toLowerCase())) list.push({ email: pm.email, name: pm.name, isPm: true });
  }
  return { recipients: list, missing, noPmEmail };
}

// "Guys know" is about the crew only, so a PM never counts for or against it.
// Every crew member with an email must have been sent to and found in Teams.
// An edited send list (edited = true) may cover people who have no profile.
export function crewReached(job, profiles, sentTo, unresolved = [], edited = false) {
  const { recipients: crew, missing } = jobRecipients(job, profiles);
  const pmOnly = new Set(jobSendList(job, profiles).recipients.filter(r => r.isPm).map(r => r.email.toLowerCase()));
  const bad = new Set(unresolved.map(u => u.email.toLowerCase()));
  const got = new Set(sentTo.map(r => r.email.toLowerCase()).filter(e => !bad.has(e) && !pmOnly.has(e)));
  if (!got.size || (!edited && missing.length)) return false;
  return crew.every(c => got.has(c.email.toLowerCase()));
}

// From a job, gather { email, name } for each crew member that has a profile
// with a Teams email. Returns { recipients, missing } where missing lists
// names we couldn't resolve (no profile, or profile without an email).
export function jobRecipients(job, profiles) {
  const recipients = [];
  const missing = [];
  const seen = new Set();
  for (const raw of job.crew || []) {
    const name = cleanJobCrewName(raw);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const p = profileFor(profiles, name);
    const email = p?.teamsEmail?.trim();
    if (email) recipients.push({ email, name: personLabel(profiles, name) });
    else missing.push({ name, reason: p ? 'no Teams email on profile' : 'no profile' });
  }
  return { recipients, missing };
}

// Create a chat with the given people and post the message.
//
// Graph only lets a signed-in user create a chat they are part of ("The
// caller must be one of the members specified in request body"), so the
// sender is always added as a member — the sender does NOT need to be on
// the job's crew. One recipient -> a one-on-one chat (group chats need at
// least three people counting the sender); two or more -> a group chat.
// Returns { chatId, webUrl, memberCount, unresolved, missing }.
//
// opts.topic      - chat title (e.g. the job/customer name)
// opts.recipients - [{ email, name }] to use instead of the job's crew
//                   (the Send tab lets the scheduler add / remove people)
// opts.dryRun     - resolve + validate but don't create/post
export async function sendJobChat(job, message, profiles, opts = {}) {
  const { topic } = opts;
  const token = await getTokenForScopes(TEAMS_SCOPES);
  const cache = new Map();

  const fromCrew = jobSendList(job, profiles);
  const recipients = opts.recipients || fromCrew.recipients;
  const missing = opts.recipients ? [] : fromCrew.missing;
  if (recipients.length === 0) {
    throw new Error('No one to send to. Add a Teams email in People, or add someone in the send list.');
  }

  const me = await graph('GET', '/me?$select=id,displayName', token);

  // Resolve emails -> ids, dropping any that don't exist in the tenant
  // and the sender (they are added once, below).
  const ids = [];
  const unresolved = [];
  for (const r of recipients) {
    const id = await resolveUserId(r.email, token, cache);
    if (!id) { unresolved.push(r); continue; }
    if (id !== me.id && !ids.includes(id)) ids.push(id);
  }

  if (ids.length === 0) {
    throw new Error(unresolved.length
      ? `None of these emails matched a Teams account: ${unresolved.map(r => r.email).join(', ')}`
      : 'The only person on the list is you. Add someone else to send to.');
  }

  if (opts.dryRun) {
    return { dryRun: true, memberCount: ids.length, unresolved, missing };
  }

  const member = id => ({
    '@odata.type': '#microsoft.graph.aadUserConversationMember',
    roles: ['owner'],
    'user@odata.bind': `${GRAPH}/users('${id}')`,
  });
  const members = [member(me.id), ...ids.map(member)];
  const oneOnOne = ids.length === 1;
  // A one-on-one chat with the same person is reused by Teams; topics
  // only apply to group chats.
  const chat = await graph('POST', '/chats', token, oneOnOne
    ? { chatType: 'oneOnOne', members }
    : { chatType: 'group', topic: topic || job.customer || 'Job schedule', members });

  await graph('POST', `/chats/${chat.id}/messages`, token, {
    body: { contentType: 'html', content: messageToHtml(message) },
  });

  return { chatId: chat.id, webUrl: chat.webUrl || null, unresolved, missing, memberCount: ids.length, oneOnOne };
}

// Post to an existing chat by id (e.g. re-send to a chat the scheduler picked).
export async function postToChat(chatId, message) {
  const token = await getTokenForScopes(TEAMS_SCOPES);
  await graph('POST', `/chats/${encodeURIComponent(chatId)}/messages`, token, {
    body: { contentType: 'html', content: messageToHtml(message) },
  });
  return true;
}
