import { useState, useMemo } from 'react';
import { buildDayMessage, buildWeekMessage, buildCrewMessage, copyToClipboard } from './teamsMessage.js';
import { sendJobChat, jobSendList, crewReached } from './graphTeams.js';
import { isConfigured } from './auth.js';
import { SYS } from './scheduleUtils.js';
import { A, tint, Icon, Group, SectionHeader, SectionFooter, Segmented, SelectField, Switch, FilledButton, GrayButton, PlainButton, TextInput, Spinner } from './ui/apple.jsx';

function Toggle({ checked, onChange, children, first }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '0 16px' }}>
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '8px 0', minHeight: 44, borderTop: first ? 'none' : `0.5px solid ${A.sep}` }}>
        <span style={{ fontSize: 15 }}>{children}</span>
        <Switch checked={checked} onChange={onChange} ariaLabel={typeof children === 'string' ? children : undefined} />
      </div>
    </div>
  );
}

export default function TeamsMessagePanel({ weekData, selectedDay, profiles, weekLabel, onClose, onSent }) {
  const [scope, setScope] = useState('day');
  const [day, setDay] = useState(selectedDay || 'Monday');
  const [foreman, setForeman] = useState('');
  const [copied, setCopied] = useState(false);
  const [opts, setOpts] = useState({
    useRealNames: true,
    includeLocation: true,
    includePO: true,
    includeCalledIn: true,
    includeStartTime: true,
    includeTrucks: true,
    markOvertime: true,
    skipCancelled: true,
    driversOnly: false,
  });

  // Hand edits to the preview. Kept until the scheduler changes what is
  // being sent (scope, day, crew, options) — not wiped by the auto-refresh.
  const [edited, setEdited] = useState(null);
  const setOpt = (k, v) => { setOpts(o => ({ ...o, [k]: v })); setCopied(false); setEdited(null); };

  // Per-job Teams send state: jobKey -> { status, note }
  const [sendState, setSendState] = useState({});
  const jobKey = (j) => `${day}:${j.num}:${j.customer}`;

  // Per-job drafts: key -> { text, recipients: [{ email, name }] }. A job
  // with a draft open sends the edited message to the edited list.
  const [drafts, setDrafts] = useState({});
  const jobMessage = job => buildDayMessage({ ...dayData, jobs: [job] }, profiles, opts, weekData);
  const openDraft = job => {
    const key = jobKey(job);
    setDrafts(d => d[key] ? (({ [key]: _, ...rest }) => rest)(d) : { ...d, [key]: { text: jobMessage(job), recipients: jobSendList(job, profiles).recipients, add: '' } });
  };
  const patchDraft = (key, patch) => setDrafts(d => ({ ...d, [key]: { ...d[key], ...patch } }));
  const peopleWithEmail = useMemo(() => (profiles?.people || []).filter(p => p.teamsEmail?.trim()), [profiles]);
  const addRecipient = key => {
    const d = drafts[key];
    const v = (d?.add || '').trim();
    if (!v) return;
    const prof = peopleWithEmail.find(p => p.teamsEmail.trim().toLowerCase() === v.toLowerCase() || p.rosterName.toLowerCase() === v.toLowerCase() || (p.displayName || '').toLowerCase() === v.toLowerCase());
    const email = prof ? prof.teamsEmail.trim() : v;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { patchDraft(key, { addErr: 'Type an email, or a name from People that has one.' }); return; }
    if (d.recipients.some(r => r.email.toLowerCase() === email.toLowerCase())) { patchDraft(key, { add: '', addErr: null }); return; }
    patchDraft(key, { recipients: [...d.recipients, { email, name: prof ? (prof.displayName || prof.rosterName) : email }], add: '', addErr: null });
  };

  const sendOneJob = async (job) => {
    const key = jobKey(job);
    const draft = drafts[key];
    setSendState(s => ({ ...s, [key]: { status: 'sending' } }));
    try {
      const msg = draft ? draft.text : jobMessage(job);
      const res = await sendJobChat(job, msg, profiles, { topic: `${job.customer} (${day})`, recipients: draft ? draft.recipients : undefined });
      const noteParts = [`Sent to ${res.memberCount} ${res.memberCount === 1 ? 'person' : 'people'}${res.oneOnOne ? ' (one-on-one chat)' : ''}`];
      if (res.unresolved?.length) noteParts.push(`couldn't reach: ${res.unresolved.map(u => u.name).join(', ')}`);
      if (res.missing?.length) noteParts.push(`no email: ${res.missing.map(m => m.name).join(', ')}`);
      // Tick "Guys know" only when the whole crew got it (the PM doesn't count)
      const sentTo = draft ? draft.recipients : jobSendList(job, profiles).recipients;
      const reachedAll = crewReached(job, profiles, sentTo, res.unresolved, !!draft);
      const sent = note => setSendState(s => ({ ...s, [key]: { status: 'sent', note: [...noteParts, note].filter(Boolean).join(' · '), url: res.webUrl } }));
      sent();
      if (onSent && job.id) {
        if (!reachedAll) sent('“Guys know” not ticked, since not all of the crew got it');
        else sent(await onSent(day, job.id) ? '“Guys know” ticked' : '“Guys know” couldn’t be saved, tick it on the job');
      }
    } catch (e) {
      setSendState(s => ({ ...s, [key]: { status: 'error', note: e.message } }));
    }
  };

  const dayData = weekData?.[day];
  const foremen = useMemo(() => Object.keys(dayData?.crews || {}).sort(), [dayData]);

  const message = useMemo(() => {
    if (scope === 'week') return buildWeekMessage(weekData, profiles, { ...opts, weekLabel });
    if (scope === 'crew' && foreman) return buildCrewMessage(dayData, foreman, profiles, opts, weekData);
    return buildDayMessage(dayData, profiles, opts, weekData);
  }, [scope, day, foreman, opts, weekData, dayData, profiles, weekLabel]);

  const shown = edited ?? message;
  const doCopy = async () => {
    const ok = await copyToClipboard(shown);
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(false), 2500);
  };

  const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
    .filter(d => weekData?.[d]);

  const isNarrow = typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches;
  const toggles = [
    ['useRealNames', 'Use real names'], ['includeLocation', 'Include address'], ['includePO', 'Include job #'], ['includeCalledIn', 'Include who called it in'],
    ['includeStartTime', 'Include start time'], ['includeTrucks', 'Include trucks'], ['markOvertime', 'Flag overtime'],
    ['driversOnly', 'Drivers only (hide crew line)'], ['skipCancelled', 'Hide cancelled jobs'],
  ];

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <span style={{ width: 40, height: 40, borderRadius: 10, background: '#5B5FC7', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="paperplane" size={22} weight={2} /></span>
        <div>
          <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.01em' }}>Send to Teams</div>
          <div style={{ fontSize: 13, color: A.label2 }}>Copy a formatted schedule, or start a group chat for each job.</div>
        </div>
        <div style={{ flex: 1 }} />
        {onClose && <GrayButton onClick={onClose}>Close</GrayButton>}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? '1fr' : '360px minmax(0,1fr)', gap: 24, alignItems: 'start' }}>
        <div>
          <SectionHeader>What to send</SectionHeader>
          <Segmented ariaLabel="What to send" value={scope} onChange={v => { setScope(v); setCopied(false); setEdited(null); }}
            options={[{ id: 'day', label: 'One day' }, { id: 'week', label: 'Whole week' }, { id: 'crew', label: 'One crew' }]} style={{ marginBottom: 14 }} />
          {scope !== 'week' && (
            <Group style={{ marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 16px', minHeight: 44 }}>
                <span style={{ flex: 1, fontSize: 15 }}>Day</span>
                <SelectField value={day} onChange={v => { setDay(v); setCopied(false); setEdited(null); setDrafts({}); }} ariaLabel="Day" style={{ width: 170 }}>
                  {days.map(d => <option key={d} value={d}>{d}</option>)}
                </SelectField>
              </div>
              {scope === 'crew' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 16px', minHeight: 44, borderTop: `0.5px solid ${A.sep}`, marginLeft: 16, paddingLeft: 0 }}>
                  <span style={{ flex: 1, fontSize: 15 }}>Crew</span>
                  <SelectField value={foreman} onChange={v => { setForeman(v); setCopied(false); setEdited(null); }} ariaLabel="Crew" style={{ width: 170 }}>
                    <option value="">Pick a foreman</option>
                    {foremen.map(f => <option key={f} value={f}>{f}</option>)}
                  </SelectField>
                </div>
              )}
            </Group>
          )}
          <SectionHeader>Options</SectionHeader>
          <Group>
            {toggles.map(([k, l], i) => <Toggle key={k} first={i === 0} checked={opts[k]} onChange={v => setOpt(k, v)}>{l}</Toggle>)}
          </Group>
          {opts.useRealNames && !profiles?.people?.length && (
            <SectionFooter style={{ color: SYS.orange }}>No profiles are saved yet, so the log book’s own spellings will be used. Add profiles in People to show real names.</SectionFooter>
          )}
        </div>

        <div>
          <SectionHeader right={<span className="tnum">{edited != null && <><PlainButton onClick={() => setEdited(null)} style={{ fontSize: 13, padding: 0, display: 'inline' }}>Undo my edits</PlainButton> · </>}{shown.length} characters</span>}>Preview — tap to edit</SectionHeader>
          <Group>
            <textarea value={shown} onChange={e => { setEdited(e.target.value); setCopied(false); }} aria-label="Message preview (editable)" style={{
              display: 'block', width: '100%', minHeight: 380, background: 'transparent', border: 'none', outline: 'none', color: A.label,
              padding: 16, fontSize: 13, fontFamily: 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace', lineHeight: 1.6, resize: 'vertical' }} />
          </Group>
          <div style={{ display: 'flex', gap: 12, marginTop: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <FilledButton onClick={doCopy}>{copied ? <><Icon name="checkmark" size={16} weight={2.6} />Copied</> : 'Copy message'}</FilledButton>
            {copied && <span style={{ fontSize: 13, color: SYS.green }}>Paste it into Teams.</span>}
            <span style={{ fontSize: 12, color: A.label3, marginLeft: 'auto' }}>Teams keeps bold and line breaks; tables aren’t supported.</span>
          </div>

          {scope === 'day' && dayData && (
            <div style={{ marginTop: 26 }}>
              <SectionHeader right="Posts as you, to the crew and the job’s PM">Group chat per job</SectionHeader>
              {!isConfigured() && <SectionFooter style={{ color: SYS.orange, paddingTop: 0, paddingBottom: 8 }}>Sign-in isn’t configured, so sending is unavailable. Copying still works.</SectionFooter>}
              <Group>
                {(dayData.jobs || []).filter(j => !(opts.skipCancelled && j.cancelled)).map((job, i) => {
                  const { recipients, missing, noPmEmail } = jobSendList(job, profiles);
                  const key = jobKey(job);
                  const st = sendState[key] || {};
                  const canSend = isConfigured() && (drafts[key] ? drafts[key].recipients.length > 0 && drafts[key].text.trim() : recipients.length > 0);
                  return (
                    <div key={key} style={{ padding: '0 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 0', borderTop: i ? `0.5px solid ${A.sep}` : 'none' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 15, fontWeight: 600 }}><span className="tnum" style={{ color: A.label3, fontWeight: 400 }}>#{job.num}</span> {job.customer}</div>
                          <div style={{ fontSize: 13, color: recipients.length ? A.label2 : A.label3, marginTop: 2 }}>
                            {recipients.length ? `To ${recipients.map(r => r.name).join(', ')}` : 'No one on this job has a Teams email saved.'}
                          </div>
                          {missing.length > 0 && <div style={{ fontSize: 13, color: SYS.orange, marginTop: 2 }}>No email for {missing.map(m => m.name).join(', ')}</div>}
                          {noPmEmail.length > 0 && <div style={{ fontSize: 13, color: SYS.orange, marginTop: 2 }}>No Teams email for {noPmEmail.map(p => p.name).join(', ')}. Add it in Company settings.</div>}
                          {drafts[key] && (
                            <div style={{ marginTop: 10 }}>
                              <div style={{ fontSize: 13, color: A.label2, marginBottom: 6 }}>Send to</div>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                {drafts[key].recipients.map(r => (
                                  <span key={r.email} title={r.email} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, background: tint(SYS.indigo, 0.18), borderRadius: 999, padding: '3px 4px 3px 10px', fontSize: 13 }}>
                                    {r.name}
                                    <button type="button" aria-label={`Don’t send to ${r.name}`} onClick={() => patchDraft(key, { recipients: drafts[key].recipients.filter(x => x.email !== r.email) })} className="ap-btn ap-press"
                                      style={{ border: 'none', background: 'transparent', color: A.label2, padding: '2px 5px', cursor: 'pointer', display: 'inline-flex' }}><Icon name="xmark" size={12} weight={2.4} /></button>
                                  </span>
                                ))}
                                {drafts[key].recipients.length === 0 && <span style={{ fontSize: 13, color: SYS.orange }}>No one yet — add someone below.</span>}
                              </div>
                              <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                                <TextInput value={drafts[key].add || ''} onChange={v => patchDraft(key, { add: v, addErr: null })} placeholder="Add a name from People or an email"
                                  list="teams-people" ariaLabel="Add someone to send to" style={{ height: 34, fontSize: 14 }}
                                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addRecipient(key); } }} />
                                <GrayButton onClick={() => addRecipient(key)} style={{ padding: '6px 12px', fontSize: 14 }}>Add</GrayButton>
                              </div>
                              {drafts[key].addErr && <div style={{ fontSize: 12, color: SYS.red, marginTop: 4 }}>{drafts[key].addErr}</div>}
                              <div style={{ fontSize: 13, color: A.label2, margin: '10px 0 6px' }}>Message</div>
                              <textarea value={drafts[key].text} onChange={e => patchDraft(key, { text: e.target.value })} rows={10} aria-label={`Message for #${job.num}`} style={{
                                display: 'block', width: '100%', boxSizing: 'border-box', background: A.fill4, border: 'none', borderRadius: 10, outline: 'none', color: A.label,
                                padding: 12, fontSize: 13, fontFamily: 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace', lineHeight: 1.55, resize: 'vertical' }} />
                              <PlainButton onClick={() => patchDraft(key, { text: jobMessage(job) })} style={{ fontSize: 13, paddingLeft: 0 }}>Reset message</PlainButton>
                            </div>
                          )}
                          {st.note && (
                            <div style={{ fontSize: 13, color: st.status === 'error' ? SYS.red : SYS.green, marginTop: 3 }}>
                              {st.note}{st.url && <> · <a href={st.url} target="_blank" rel="noreferrer" style={{ color: A.tint }}>Open chat</a></>}
                            </div>
                          )}
                        </div>
                        <PlainButton onClick={() => openDraft(job)} style={{ fontSize: 14 }}>{drafts[key] ? 'Close' : 'Edit'}</PlainButton>
                        <GrayButton disabled={!canSend || st.status === 'sending'} onClick={() => sendOneJob(job)} color={A.tint} style={{ fontSize: 14 }}>
                          {st.status === 'sending' ? <><Spinner size={13} />Sending…</> : st.status === 'sent' ? 'Send again' : 'Send'}
                        </GrayButton>
                      </div>
                    </div>
                  );
                })}
              </Group>
              <datalist id="teams-people">{peopleWithEmail.map(p => <option key={p.rosterName} value={p.displayName || p.rosterName}>{p.teamsEmail}</option>)}</datalist>
              <SectionFooter>You don’t need to be on the crew to send — Teams adds you to the chat as the sender. Edit changes who gets it and the message itself. One person gets a one-on-one chat; two or more get a new group chat. The first send asks you to approve Teams messaging permissions.</SectionFooter>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
