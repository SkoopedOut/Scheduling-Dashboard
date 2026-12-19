// ── Whole-job editor: shift dates and mass edit ──────────────
// Finds every day of the same job (same customer / PO, possibly across
// weeks), lets you move them to a new start date as a group and/or change the
// start time, crew and other details on all of them at once.
import { useState, useMemo, useEffect } from 'react';
import {
  A, tint, Icon, Capsule, Group, SectionHeader, SectionFooter, Sheet, Segmented, PlainButton, FilledButton,
  Switch, TextInput, SelectField, Spinner, fieldStyle,
} from '../ui/apple.jsx';
import { SYS, PM_COLORS, getSaturdayKey, canonicalName, isNonPerson, hasDriverTag } from '../scheduleUtils.js';
import { holidayOn } from '../holidays.js';
import { CrewPicker } from './WeekEditing.jsx';
import {
  findSeries, planShift, buildItems, applyPatch, problemsFor, hasPatch, GROUP_LABEL, dayNameOf, isWorkday, addDays, nextWorkday,
} from '../jobSeries.js';

const WEEKS_AHEAD = 12;
const fmt = (iso, o = { weekday: 'short', month: 'numeric', day: 'numeric' }) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', o);
const GROUP_COLOR = { regular: SYS.blue, ot: SYS.yellow, weekend: SYS.purple };

function weekKeys(satKey, n) {
  const out = [];
  for (let i = 0; i <= n; i++) out.push(addDays(satKey, i * 7));
  return out;
}

// Module level on purpose: a component defined inside the sheet would remount (and lose focus) on every keystroke.
function SeriesRow({ row, checked, onToggle, date, onDate, notes, changed, canWrite, isMobile }) {
  const color = GROUP_COLOR[row.group];
  const crew = (row.job.crew || []).filter(n => !isNonPerson(n) && !hasDriverTag(n)).length;
  return (
    <div style={{ padding: '9px 12px', borderTop: `0.5px solid ${A.sep}`, opacity: checked ? 1 : 0.55 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: isMobile ? 'wrap' : 'nowrap' }}>
        <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`Include ${fmt(row.date)}`} style={{ width: 20, height: 20, accentColor: SYS.blue, flexShrink: 0 }} />
        <div style={{ minWidth: isMobile ? 0 : 150, flex: isMobile ? 1 : undefined }}>
          <div className="tnum" style={{ fontSize: 15, fontWeight: 600 }}>{fmt(row.date)}</div>
          <div style={{ fontSize: 12, color: A.label2 }}>
            #{row.job.num} · {row.job.onsiteTime || 'no start time'} · {crew} {crew === 1 ? 'person' : 'people'}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, ...(isMobile ? { flexBasis: '100%', paddingLeft: 30 } : {}) }}>
          <Icon name="chevronRight" size={14} weight={2.4} color={changed ? SYS.blue : A.label4} />
          <input type="date" value={date} onChange={e => onDate(e.target.value)} disabled={!checked} className="ap-search ap-focus" aria-label={`New date for ${fmt(row.date)}`}
            style={{ ...fieldStyle, width: 150, height: 34, boxShadow: !canWrite ? `inset 0 0 0 1.5px ${A.red}` : undefined }} />
          <div className="tnum" style={{ fontSize: 13, fontWeight: changed ? 600 : 400, color: changed ? SYS.blue : A.label3, minWidth: 54 }}>{date ? fmt(date, { weekday: 'short' }) : ''}</div>
        </div>
        {!isMobile && <Capsule color={color} size={10} style={{ marginLeft: 'auto' }}>{row.group === 'ot' ? 'Overtime' : row.group === 'weekend' ? 'Weekend' : 'Regular'}</Capsule>}
      </div>
      {checked && (notes.length > 0 || row.addressDiffers || !canWrite) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '6px 0 0 30px' }}>
          {row.addressDiffers && <Capsule color={SYS.orange} size={11}>Different address</Capsule>}
          {!canWrite && <Capsule color={SYS.red} size={11}>Before the site schedule starts</Capsule>}
          {notes.filter(n => !(row.group === 'weekend' && /: weekend$/.test(n.text))).map((n, i) => <Capsule key={i} color={n.level === 'warn' ? SYS.red : A.gray} size={11}>{n.text}</Capsule>)}
        </div>
      )}
    </div>
  );
}

const FIELD_DEFS = [
  { key: 'onsiteTime', label: 'Start time', placeholder: 'e.g. 7:00 AM' },
  { key: 'location', label: 'Location / address', placeholder: 'Street address, city' },
  { key: 'trucks', label: 'Trucks', placeholder: 'Truck # or na' },
  { key: 'numMen', label: '# of men', placeholder: 'Number' },
  { key: 'calledIn', label: 'Called in by', select: true },
  { key: 'notes', label: 'Scope of work', area: true, placeholder: 'Replaces the scope of work on every selected day' },
  { key: 'internalNotes', label: 'Internal notes', area: true, placeholder: 'Replaces the internal notes on every selected day' },
];

export function JobSeriesSheet({ open, onClose, isMobile, week, dayName, job, weeksCache, weekStatus, requestWeek, canWriteDate, onApply }) {
  const source = week?.[dayName];
  const sourceSat = source?.date ? getSaturdayKey(new Date(source.date + 'T12:00:00')) : null;
  const sats = useMemo(() => (sourceSat ? weekKeys(sourceSat, WEEKS_AHEAD) : []), [sourceSat]);

  const [selected, setSelected] = useState(() => new Set());
  const [newStart, setNewStart] = useState('');
  const [overrides, setOverrides] = useState({});
  const [on, setOn] = useState({});          // which mass-edit fields are switched on
  const [vals, setVals] = useState({});
  const [crewOn, setCrewOn] = useState(false);
  const [crewMode, setCrewMode] = useState('add');
  const [crewNames, setCrewNames] = useState([]);
  const [scope, setScope] = useState('all'); // all | regular | extra
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  // Load the weeks ahead
  useEffect(() => { if (open) sats.forEach(s => requestWeek?.(s, { once: true })); }, [open, sourceSat]);
  const ready = sats.every(s => weeksCache?.[s] || ['loaded', 'failed'].includes(weekStatus?.[s]));

  const weeks = useMemo(() => Object.fromEntries(sats.filter(s => weeksCache?.[s]).map(s => [s, weeksCache[s]])), [sats, weeksCache]);
  const rows = useMemo(() => (open && source?.date && job ? findSeries(weeks, { date: source.date, job }) : []), [open, weeks, source?.date, job?.id]);
  const rowsKey = rows.map(r => r.key).join('|');

  useEffect(() => {
    if (!open) return;
    setSelected(new Set(rows.filter(r => !r.addressDiffers).map(r => r.key)));
  }, [open, rowsKey]);
  useEffect(() => {
    if (!open) return;
    setNewStart(''); setOverrides({}); setOn({}); setVals({}); setCrewOn(false); setCrewMode('add'); setCrewNames([]); setScope('all'); setErr(null); setBusy(false);
  }, [open, job?.id]);

  const picked = rows.filter(r => selected.has(r.key));
  const planned = useMemo(() => planShift(picked, newStart), [rowsKey, selected, newStart]);
  const dateOf = r => overrides[r.key] || planned[r.key] || r.date;

  const patch = useMemo(() => {
    const fields = {};
    for (const f of FIELD_DEFS) if (on[f.key]) fields[f.key] = vals[f.key] ?? '';
    return { fields, crew: crewOn && crewNames.length ? { mode: crewMode, names: crewNames } : null };
  }, [on, vals, crewOn, crewMode, crewNames]);
  const patchApplies = r => scope === 'all' || (scope === 'regular' ? r.group === 'regular' : r.group !== 'regular');
  const rowPatch = r => (patchApplies(r) && hasPatch(patch) ? patch : null);

  const moving = useMemo(() => new Set(picked.map(r => r.job.id)), [rowsKey, selected]);
  const dates = Object.fromEntries(picked.map(r => [r.key, dateOf(r)]));
  const items = picked.flatMap(r => buildItems([r], dates, rowPatch(r)));
  const moved = picked.filter(r => dateOf(r) !== r.date).length;
  const edited = picked.filter(r => rowPatch(r)).length;
  const badDates = picked.filter(r => canWriteDate && !canWriteDate(dateOf(r)));
  const dupes = (() => { const seen = new Set(); let d = 0; for (const r of picked) { const k = dateOf(r); if (seen.has(k)) d++; seen.add(k); } return d; })();

  const pmOpts = ['', ...Object.keys(PM_COLORS)];
  const toggle = key => setSelected(s => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });
  const grouped = ['regular', 'ot', 'weekend'].map(g => [g, rows.filter(r => r.group === g)]).filter(([, l]) => l.length);
  const startHoliday = holidayOn(newStart);
  const rolled = newStart && !isWorkday(newStart) ? nextWorkday(newStart) : null;

  async function apply() {
    if (!items.length) { setErr('Nothing to change yet. Pick a new start date or switch on something to edit.'); return; }
    if (badDates.length) { setErr('Some days would land before the site schedule starts.'); return; }
    if (dupes) { setErr('Two days of this job would land on the same date.'); return; }
    setBusy(true); setErr(null);
    const ok = await onApply(items);
    setBusy(false);
    if (ok) onClose();
  }

  const label = (t, hint) => (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 15 }}>{t}</div>
      {hint && <div style={{ fontSize: 12, color: A.label3, marginTop: 1 }}>{hint}</div>}
    </div>
  );

  return (
    <Sheet open={open} onClose={onClose} isMobile={isMobile} width={1180}
      title="Shift or edit all days of this job"
      subtitle={job ? `${job.customer}${job.poJob ? ` · ${job.poJob}` : ''}${job.location ? ` · ${job.location}` : ''}` : undefined}>
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'minmax(0,1.1fr) minmax(0,0.9fr)', gap: 24, alignItems: 'start' }}>
        <div>
          <SectionHeader>New start date</SectionHeader>
          <Group style={{ background: A.cell2, padding: '12px 14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <label htmlFor="series-start" style={{ fontSize: 14, color: A.label2 }}>First weekday starts on</label>
              <input id="series-start" type="date" value={newStart} onChange={e => { setNewStart(e.target.value); setOverrides({}); }} className="ap-search ap-focus"
                style={{ ...fieldStyle, width: 160, height: 34 }} />
              {newStart && <PlainButton onClick={() => { setNewStart(''); setOverrides({}); }} style={{ fontSize: 13, padding: '0 6px', display: 'inline' }}>Clear</PlainButton>}
            </div>
            {newStart && (startHoliday || rolled) && (
              <div style={{ fontSize: 13, color: SYS.red, marginTop: 8 }}>
                {startHoliday ? `${startHoliday.label}. ` : 'That is a weekend. '}{rolled ? `The job starts ${fmt(rolled, { weekday: 'long', month: 'long', day: 'numeric' })} instead.` : ''}
              </div>
            )}
            <div style={{ fontSize: 12, color: A.label3, marginTop: 8 }}>
              Every selected weekday moves together and keeps its order. Weekends and union holidays are skipped, so a job that crosses one gets longer by that day. Weekend days move by the same number of calendar days and stay on their weekday. You can still change any single date above.
            </div>
          </Group>

          <SectionHeader style={{ marginTop: 18 }} right={ready ? `${picked.length} of ${rows.length} selected` : undefined}>Days of this job</SectionHeader>
          {!ready && <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: A.label2, padding: '4px 4px 10px' }}><Spinner size={14} />Looking through the next {WEEKS_AHEAD} weeks…</div>}
          <Group style={{ background: A.cell2 }}>
            {rows.length === 0 && <div style={{ padding: 14, fontSize: 14, color: A.label2 }}>No days found yet.</div>}
            {grouped.map(([g, list]) => (
              <div key={g}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: tint(GROUP_COLOR[g], 0.1), borderTop: `0.5px solid ${A.sep}` }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: GROUP_COLOR[g] }} />
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{GROUP_LABEL[g]}</span>
                  <span className="tnum" style={{ fontSize: 12, color: A.label3 }}>{list.length} {list.length === 1 ? 'day' : 'days'}</span>
                  <PlainButton onClick={() => setSelected(s => { const n = new Set(s); const all = list.every(r => n.has(r.key)); list.forEach(r => (all ? n.delete(r.key) : n.add(r.key))); return n; })}
                    style={{ marginLeft: 'auto', fontSize: 13, padding: '0 2px' }}>{list.every(r => selected.has(r.key)) ? 'Clear' : 'Select all'}</PlainButton>
                </div>
                {list.map(r => {
                  const d = dateOf(r);
                  const chk = selected.has(r.key);
                  const p = chk ? applyPatch(r.job, rowPatch(r)) : r.job;
                  return <SeriesRow key={r.key} row={r} checked={chk} onToggle={() => toggle(r.key)} date={chk ? d : r.date}
                    onDate={v => setOverrides(o => ({ ...o, [r.key]: v }))} changed={chk && d !== r.date} isMobile={isMobile}
                    canWrite={!chk || !canWriteDate || canWriteDate(d)}
                    notes={chk && (d !== r.date || rowPatch(r)) ? problemsFor({ date: d, job: p, weeks, moving }) : holidayOn(r.date) ? problemsFor({ date: r.date, job: { crew: [] }, weeks: {}, moving }) : []} />;
                })}
              </div>
            ))}
          </Group>
          <SectionFooter>
            Days are matched by customer and PO / job #. Untick any that belong to a different job. Overtime start times and weekends are kept in their own groups.
          </SectionFooter>

        </div>

        <div>
          <SectionHeader>Change on every selected day</SectionHeader>
          <Group style={{ background: A.cell2 }}>
            <div style={{ padding: '10px 16px' }}>
              <div style={{ fontSize: 13, color: A.label2, marginBottom: 6 }}>Apply to</div>
              <Segmented ariaLabel="Apply edits to" value={scope} onChange={setScope}
                options={[{ id: 'all', label: 'All days' }, { id: 'regular', label: 'Regular only' }, { id: 'extra', label: 'OT & weekend' }]} />
            </div>
            {FIELD_DEFS.map(f => (
              <div key={f.key} style={{ padding: '10px 16px', borderTop: `0.5px solid ${A.sep}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ flex: 1 }}>{label(f.label, on[f.key] ? undefined : 'Leave as is')}</div>
                  <Switch checked={!!on[f.key]} onChange={v => setOn(o => ({ ...o, [f.key]: v }))} ariaLabel={`Change ${f.label} on every day`} />
                </div>
                {on[f.key] && (
                  <div style={{ marginTop: 8 }}>
                    {f.select ? (
                      <SelectField value={vals[f.key] ?? ''} onChange={v => setVals(s => ({ ...s, [f.key]: v }))} style={{ width: 120 }} ariaLabel={f.label}>
                        {pmOpts.map(p => <option key={p} value={p}>{p || '—'}</option>)}
                      </SelectField>
                    ) : f.area ? (
                      <textarea value={vals[f.key] ?? ''} onChange={e => setVals(s => ({ ...s, [f.key]: e.target.value }))} rows={4} aria-label={f.label} placeholder={f.placeholder}
                        className="ap-search ap-focus" style={{ ...fieldStyle, height: 'auto', padding: 10, lineHeight: 1.4, resize: 'vertical' }} />
                    ) : (
                      <TextInput value={vals[f.key] ?? ''} onChange={v => setVals(s => ({ ...s, [f.key]: v }))} placeholder={f.placeholder} ariaLabel={f.label} />
                    )}
                  </div>
                )}
              </div>
            ))}
            <div style={{ padding: '10px 16px', borderTop: `0.5px solid ${A.sep}` }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ flex: 1 }}>{label('Crew', crewOn ? undefined : 'Leave as is')}</div>
                <Switch checked={crewOn} onChange={setCrewOn} ariaLabel="Change the crew on every day" />
              </div>
            </div>
          </Group>
          {crewOn && (
            <div style={{ marginTop: 12 }}>
              <Segmented ariaLabel="How to change the crew" value={crewMode} onChange={setCrewMode} style={{ marginBottom: 10 }}
                options={[{ id: 'add', label: 'Add people' }, { id: 'remove', label: 'Remove people' }, { id: 'replace', label: 'Replace crew' }]} />
              <div style={{ fontSize: 12, color: A.label3, marginBottom: 8 }}>
                {crewMode === 'add' ? 'These people are added to each day’s crew (nobody is taken off).'
                  : crewMode === 'remove' ? 'These people are taken off each day’s crew wherever they appear.'
                  : 'Each day’s crew becomes exactly this list.'} Availability shown is for {fmt(source?.date || '2000-01-01', { weekday: 'long', month: 'short', day: 'numeric' })}; days where someone is out or double-booked are flagged on the left.
              </div>
              <CrewPicker dayData={source} crew={crewNames} setCrew={setCrewNames} jobId={job?.id} onsiteTime={vals.onsiteTime ?? job?.onsiteTime} poJob={job?.poJob} />
            </div>
          )}
        </div>
      </div>

      <div className="glass-bar" style={{ position: 'sticky', bottom: 0, margin: '18px -16px 0', padding: '12px 16px', borderTop: `0.5px solid ${A.sep}`, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div className="tnum" style={{ fontSize: 14, fontWeight: 600 }}>
            {items.length ? `${moved} ${moved === 1 ? 'day moves' : 'days move'}${edited ? ` · ${edited} edited` : ''}` : 'No changes yet'}
          </div>
          <div style={{ fontSize: 12, color: err ? SYS.red : A.label3 }}>{err || 'Every week that changes is backed up first, and each change can be reverted from the Changes tab.'}</div>
        </div>
        <PlainButton onClick={onClose} disabled={busy}>Cancel</PlainButton>
        <FilledButton onClick={apply} disabled={busy || !ready || !items.length}>{busy ? <><Spinner size={14} color="#fff" />Saving…</> : 'Apply to selected days'}</FilledButton>
      </div>
    </Sheet>
  );
}
