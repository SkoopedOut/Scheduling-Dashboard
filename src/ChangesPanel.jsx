// ── Changes panel ────────────────────────────────────────────
// Opened from the Changes button in the header.
//   Saved edits: the shared history of every save made from the website
//     (2027 weeks on), with who made it and a Revert button.
//   This device: what this browser noticed changing between refreshes,
//     which is the only record for the Excel log book weeks.
import { useEffect, useMemo, useState } from 'react';
import { A, Icon, Sheet, Segmented, Group, SectionHeader, SectionFooter, EmptyState, CircleButton, PlainButton, FilledButton, GrayButton, Capsule, Spinner, tint } from './ui/apple.jsx';
import { SYS, satKeyToLabel, prevWeekSatKey } from './scheduleUtils.js';
import { isStoreWeek } from './weekStore.js';
import { changedSince } from './historyDiff.js';
import ChangesTab, { dayHeading, Detail } from './tabs/ChangesTab.jsx';

const KIND = {
  added: { label: 'Added', color: SYS.green, icon: 'plus' },
  removed: { label: 'Removed', color: SYS.red, icon: 'minus' },
  changed: { label: 'Changed', color: SYS.orange, icon: 'pencil' },
  out: { label: 'Who’s out', color: SYS.purple, icon: 'person' },
  notes: { label: 'Day notes', color: SYS.gray, icon: 'doc' },
};
const nextSat = k => { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() + 7); return d.toISOString().slice(0, 10); };
const shortDate = ds => ds ? new Date(ds + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
const timeOf = at => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export default function ChangesPanel({ open, onClose, isMobile, satKey, history, loadHistory, onRevert, canRevert, weeksCache, changeLog, onClearDevice }) {
  const [sat, setSat] = useState(satKey);
  const [tab, setTab] = useState('saved');
  useEffect(() => { if (open) { setSat(satKey); setTab(isStoreWeek(satKey) ? 'saved' : 'device'); } }, [open]); // eslint-disable-line
  const store = isStoreWeek(sat);
  useEffect(() => { if (open && tab === 'saved' && store) loadHistory(sat); }, [open, tab, sat]); // eslint-disable-line

  return (
    <Sheet open={open} onClose={onClose} isMobile={isMobile} title="Changes" subtitle={tab === 'saved' ? 'Every edit saved from the website, with who made it' : 'What this device saw change in the log book'} width={660}>
      <div style={{ marginBottom: 16 }}>
        <Segmented ariaLabel="Which history" value={tab} onChange={setTab}
          options={[{ id: 'saved', label: 'Saved edits', tip: 'Shared with everyone. Edits can be reverted.' }, { id: 'device', label: 'This device', tip: 'Only this browser, including the Excel log book weeks' }]} />
      </div>
      {tab === 'device'
        ? <div style={{ paddingBottom: 8 }}><ChangesTab changeLog={changeLog} onClear={onClearDevice} isMobile={isMobile} /></div>
        : <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <CircleButton icon="chevronLeft" onClick={() => setSat(prevWeekSatKey(sat))} ariaLabel="Previous week" size={30} />
              <div className="tnum" style={{ fontSize: 15, fontWeight: 600, minWidth: 170, textAlign: 'center' }}>{satKeyToLabel(sat)}</div>
              <CircleButton icon="chevronRight" onClick={() => setSat(nextSat(sat))} ariaLabel="Next week" size={30} />
              {history[sat]?.state === 'loading' && <Spinner size={14} />}
              {store && <PlainButton onClick={() => loadHistory(sat)} style={{ marginLeft: 'auto', fontSize: 13 }}><Icon name="refresh" size={15} weight={2.2} />Reload</PlainButton>}
            </div>
            {store
              ? <SavedHistory sat={sat} h={history[sat]} week={weeksCache[sat]} onRevert={onRevert} canRevert={canRevert} isMobile={isMobile} />
              : <Group><EmptyState icon="doc" title="This week comes from the Excel log book">
                  Weeks before 2027 are edited in Excel, so the website has no saved edits to undo. Use <b>This device</b> to see what changed, and SharePoint’s version history on the log book to restore an older copy.
                </EmptyState></Group>}
          </>}
    </Sheet>
  );
}

function SavedHistory({ sat, h, week, onRevert, canRevert, isMobile }) {
  const entries = h?.entries || [];
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => { setConfirm(null); setErr(null); }, [sat]);
  // Which entries have been undone, and by whom
  const revertedBy = useMemo(() => {
    const m = new Map();
    for (const e of entries) if (e.revertOf && !m.has(e.revertOf)) m.set(e.revertOf, e);
    return m;
  }, [entries]);
  const groups = useMemo(() => {
    const out = [];
    const seen = new Set();
    for (const e of entries) {
      // A revert that touched several things is saved as several entries: show it once
      if (e.revertOf) { if (seen.has(e.revertOf)) continue; seen.add(e.revertOf); }
      const hd = dayHeading(e.at);
      if (!out.length || out[out.length - 1].h !== hd) out.push({ h: hd, items: [] });
      out[out.length - 1].items.push(e);
    }
    return out;
  }, [entries]);

  async function doRevert(e) {
    setBusy(e.id); setErr(null);
    const r = await onRevert(sat, e);
    setBusy(null);
    if (r === true) setConfirm(null); else setErr({ id: e.id, msg: r });
  }

  if (h?.state === 'error' && !entries.length) return <Group><EmptyState icon="warning" title="Couldn’t load the history">{h.error}</EmptyState></Group>;
  if (!entries.length) return (
    <Group><EmptyState icon="clock" title={h?.state === 'loading' ? 'Loading…' : 'No saved edits this week'}>
      Every job, crew, who’s-out and notes change saved from the website shows up here, with who made it and a way to put it back.
    </EmptyState></Group>
  );
  return (
    <div>
      {h?.state === 'error' && <div style={{ fontSize: 13, color: SYS.red, marginBottom: 12 }}>{h.error}</div>}
      {groups.map(g => (
        <section key={g.h} style={{ marginBottom: 20 }}>
          <SectionHeader right={<span className="tnum">{g.items.length} {g.items.length === 1 ? 'edit' : 'edits'}</span>}>{g.h}</SectionHeader>
          <Group>
            {g.items.map((e, i) => {
              const isRevert = !!e.revertOf;
              const k = isRevert ? { label: 'Reverted', color: SYS.blue, icon: 'arrowTurn' } : (KIND[e.kind] || KIND.changed);
              const undone = revertedBy.get(e.id);
              const title = e.customer || (e.kind === 'out' ? 'Who’s out' : 'Day notes');
              const asking = confirm === e.id;
              const stale = asking && week && changedSince(week, e);
              return (
                <div key={e.id} style={{ display: 'flex', gap: 12, padding: '0 16px', opacity: undone ? 0.6 : 1 }}>
                  <span style={{ marginTop: 12, width: 28, height: 28, borderRadius: '50%', background: k.color, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Icon name={k.icon} size={15} weight={2.6} />
                  </span>
                  <div style={{ flex: 1, minWidth: 0, padding: '11px 0', borderTop: i ? `0.5px solid ${A.sep}` : 'none' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 600 }}>{isRevert ? e.revertNote || `Reverted ${title}` : title}</div>
                        <div className="tnum" style={{ fontSize: 13, color: A.label2, marginTop: 1 }}>
                          {isRevert ? '' : `${k.label} · `}{e.day} {shortDate(e.date)}{e.num && !isRevert ? ` · #${e.num}` : ''}
                        </div>
                        <div style={{ fontSize: 12.5, color: A.label3, marginTop: 1 }}>{e.by || 'Someone'} · {timeOf(e.at)}</div>
                      </div>
                      {undone
                        ? <Capsule color={SYS.blue} size={11} title={`Reverted by ${undone.by || 'someone'} at ${timeOf(undone.at)}`}>Reverted</Capsule>
                        : canRevert && !isRevert && !asking && (
                          <GrayButton onClick={() => { setConfirm(e.id); setErr(null); }} title="Put this back the way it was before this edit" style={{ height: 30, fontSize: 13, padding: '0 12px' }}>
                            <Icon name="arrowTurn" size={14} weight={2.2} style={{ transform: 'scaleX(-1)' }} />Revert
                          </GrayButton>
                        )}
                    </div>
                    {!isRevert && e.details?.length > 0 && (
                      <div style={{ fontSize: 13, color: A.label, marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
                        {e.details.map((d, j) => <Detail key={j} text={d} />)}
                      </div>
                    )}
                    {asking && (
                      <div className="ap-fade" style={{ marginTop: 10, padding: 12, borderRadius: 12, background: stale ? tint(SYS.orange, 0.12) : A.fill3 }}>
                        <div style={{ fontSize: 13.5, lineHeight: 1.45 }}>
                          {stale
                            ? <><b style={{ color: SYS.orange }}>This was changed again after this edit.</b> Reverting puts it back to how it was before this edit, which also undoes the later changes to it.</>
                            : e.kind === 'added' ? 'Remove this job from the schedule?'
                            : e.kind === 'removed' ? 'Put this job back on the schedule?'
                            : 'Put this back the way it was before this edit?'}
                          <span style={{ color: A.label2 }}> A backup copy of the week is saved first.</span>
                        </div>
                        {err?.id === e.id && <div style={{ fontSize: 13, color: SYS.red, marginTop: 6 }}>{err.msg}</div>}
                        <div style={{ display: 'flex', gap: 8, marginTop: 10, justifyContent: isMobile ? 'stretch' : 'flex-end' }}>
                          <GrayButton onClick={() => setConfirm(null)} disabled={busy === e.id} style={{ height: 32, flex: isMobile ? 1 : 'none' }}>Cancel</GrayButton>
                          <FilledButton onClick={() => doRevert(e)} disabled={busy === e.id} color={stale ? SYS.orange : A.tint} style={{ height: 32, flex: isMobile ? 1 : 'none' }}>
                            {busy === e.id ? <><Spinner size={13} color="#fff" />Reverting…</> : 'Revert'}
                          </FilledButton>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </Group>
        </section>
      ))}
      <SectionFooter>Kept in SharePoint for everyone (Schedule/Site Data/History), latest {500} edits per week.</SectionFooter>
    </div>
  );
}
