import { menCount } from '../scheduleUtils.js';
// ── Editing for site-owned weeks (2027 onward) ───────────────
// Toolbar, week setup, the job editor (with the crew picker that shows
// who's free), the roster editor, and day notes.
import { useState, useMemo, useEffect, useRef } from 'react';
import {
  A, tint, Icon, Capsule, Group, SectionHeader, SectionFooter, Sheet, Segmented, TintedButton, PlainButton, FilledButton, GrayButton,
  Switch, TextInput, SelectField, FormRow, Spinner, fieldStyle,
} from '../ui/apple.jsx';
import {
  DAY_ORDER, SYS, PM_COLORS, foremanColor, canonicalName, isNonPerson, isOvertimeStart, hasDriverTag, DRIVER_SUFFIX,
} from '../scheduleUtils.js';
import { nextFreeNum, numTakenBy, rosterToModel, modelToRoster, rosterPeople } from '../weekEdits.js';
import { newId } from '../weekStore.js';
import { holidayOn } from '../holidays.js';
import { datesWithoutFolder } from '../jobSeries.js';

const lc = s => canonicalName(s).toLowerCase();
const short = d => d.slice(0, 3);

// ── Toolbar ──────────────────────────────────────────────────
export function EditBar({ dayName, onAddJob, onEditRoster, onEditOut, onEditNotes, saveState, notes, isMobile, showAddJob = true, outCount = 0 }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        {showAddJob && <TintedButton onClick={onAddJob}><Icon name="plus" size={15} weight={2.4} />Add job</TintedButton>}
        <TintedButton onClick={onEditOut} color={SYS.red}><Icon name="person" size={15} weight={2.1} />Who’s out{isMobile ? '' : ` ${dayName}`}{outCount ? ` (${outCount})` : ''}</TintedButton>
        <TintedButton onClick={onEditRoster} color={SYS.indigo}><Icon name="person2" size={15} weight={2.1} />Edit roster</TintedButton>
        <TintedButton onClick={onEditNotes} color={A.gray}><Icon name="doc" size={15} weight={2.1} />{notes ? 'Edit notes' : 'Add notes'}</TintedButton>
        <SaveStatus state={saveState} />
      </div>
      {notes && (
        <div className="glass" style={{ marginTop: 12, padding: '10px 14px', fontSize: 14, color: A.label2, whiteSpace: 'pre-wrap', lineHeight: 1.45 }}>
          <span style={{ color: A.label, fontWeight: 600 }}>Scheduler notes </span>{notes}
        </div>
      )}
    </div>
  );
}

// Stays up until every backup Excel matches what's on the site
export function BackupBanner({ stale, onRetry, busy, labelOf }) {
  const keys = Object.keys(stale).sort();
  if (!keys.length) return null;
  const why = stale[keys[0]];
  return (
    <div role="alert" className="glass" style={{ marginBottom: 16, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', boxShadow: `inset 0 0 0 1px ${SYS.orange}` }}>
      <Icon name="warning" size={20} color={SYS.orange} />
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>The backup Excel is missing changes</div>
        <div style={{ fontSize: 13, color: A.label2, marginTop: 2, lineHeight: 1.45 }}>
          {keys.map(labelOf).join(', ')}: {why}. Your changes are saved on the site.
        </div>
      </div>
      <FilledButton onClick={onRetry} disabled={busy}>{busy ? <><Spinner size={14} color="#fff" />Updating…</> : 'Update Excel now'}</FilledButton>
    </div>
  );
}

export function SaveStatus({ state }) {
  if (!state) return null;
  const time = state.at ? new Date(state.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  if (state.status === 'rebuilding') return <span role="status" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: A.label2 }}><Spinner size={13} />{state.manual ? 'Updating' : 'Roster saved · updating'} backup sheets {state.done}/{state.total}…</span>;
  if (state.status === 'rebuilt') return <span role="status" style={{ fontSize: 13, color: state.failed?.length ? SYS.orange : A.label2 }}>{state.manual ? 'Backup Excel files' : 'Roster saved for every week'}{state.total ? ` · ${state.total - (state.failed?.length || 0)} backup sheets updated` : ''}{state.failed?.length ? ` · ${state.failed.length} couldn’t be written (${state.failed[0]})` : ''}</span>;
  if (state.status === 'copying') return <span role="status" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: A.label2 }}><Spinner size={13} />Saved · backing up and copying to other weeks {state.done}/{state.total}…</span>;
  if (state.status === 'copied') return <span role="status" style={{ fontSize: 13, color: state.failed?.length ? SYS.orange : A.label2 }}>Saved {time} · copied to {state.total - (state.failed?.length || 0)} other {state.total === 1 ? 'week' : 'weeks'}{state.failed?.length ? ` · ${state.failed.length} not copied (${state.failed[0]})` : ''}</span>;
  if (state.status === 'series') return <span role="status" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: A.label2 }}><Spinner size={13} />Backing up and updating weeks {state.done}/{state.total}…</span>;
  if (state.status === 'seriesDone') return <span role="status" style={{ fontSize: 13, color: state.failed?.length ? SYS.orange : A.label2 }}>{state.failed?.length ? `Stopped after ${state.done} of ${state.total} weeks · ${state.failed[0]}. Each week was backed up first; use Changes to revert.` : `Saved ${time} · updated ${state.total} ${state.total === 1 ? 'week' : 'weeks'}, each backed up first`}</span>;
  if (state.status === 'saving') return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: A.label2 }}><Spinner size={13} />Saving…</span>;
  if (state.status === 'error') return <span role="alert" style={{ fontSize: 13, color: SYS.red }}>Not saved: {state.message}</span>;
  if (state.backup && !state.backup.ok) return <span role="status" style={{ fontSize: 13, color: SYS.orange }}>Saved {time}. Backup sheet not updated: {state.backup.error}</span>;
  return <span role="status" style={{ fontSize: 13, color: A.label2, display: 'inline-flex', alignItems: 'center', gap: 5 }}><Icon name="checkmark" size={13} weight={2.6} color={SYS.green} />Saved {time} · {state.backup ? 'backup sheet updated' : 'updating backup sheet…'}</span>;
}

// ── Season panel (Month tab): create every week of a year ────
export function SeasonPanel({ year, status, onCreate, onCheck, onRewrite, rewriting }) {
  useEffect(() => { onCheck?.(); }, [year]);
  const st = status || {};
  const busy = st.state === 'creating';
  const complete = st.total != null && st.existing >= st.total;
  return (
    <div className="glass" style={{ padding: '12px 16px', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <Icon name="calendar" size={20} color={SYS.blue} />
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{year} season</div>
        <div className="tnum" style={{ fontSize: 13, color: A.label2, marginTop: 2 }}>
          {st.state === 'checking' ? 'Checking SharePoint…'
            : busy ? `Creating weeks ${st.done}/${st.todo}…`
            : st.state === 'error' ? <span style={{ color: SYS.red }}>{st.message}</span>
            : st.total != null ? (complete
                ? `All ${st.total} weeks are created, each with a backup log book in SharePoint.`
                : `${st.existing} of ${st.total} weeks saved in SharePoint. Every week can be scheduled now; creating them all writes the backup log books ahead of time.`)
            : 'Every week of the year is open for scheduling.'}
          {st.failed?.length ? <span style={{ color: SYS.orange }}> {st.failed.length} couldn’t be created ({st.failed[0]}).</span> : null}
        </div>
      </div>
      {st.existing > 0 && (
        <GrayButton onClick={onRewrite} disabled={busy || rewriting}>Update backup Excel files</GrayButton>
      )}
      {!complete && st.total != null && (
        <FilledButton onClick={onCreate} disabled={busy}>{busy ? <><Spinner size={14} color="#fff" />Creating…</> : `Create all ${year} weeks`}</FilledButton>
      )}
    </div>
  );
}

// ── Job editor ───────────────────────────────────────────────
const FOLDER_OPTS = [
  { id: '', label: 'None' }, { id: 'y', label: 'Needed' }, { id: 'sm', label: 'Done' }, { id: 'sm-half', label: 'Half' }, { id: 'n', label: 'Not needed' },
];

function blankForm(dayData) {
  return { id: null, num: String(nextFreeNum(dayData)), customer: '', poJob: '', location: '', onsiteTime: '', trucks: '', numMen: '', crew: [], calledIn: '', jobFolder: '', costed: false, crewTold: false, cancelled: false, trash: '', driverReturn: '', notes: '', internalNotes: '' };
}
function formFromJob(job) {
  const s = v => (v == null ? '' : String(v));
  return { id: job.id, num: s(job.num), customer: s(job.customer), poJob: s(job.poJob), location: s(job.location), onsiteTime: s(job.onsiteTime),
    trucks: s(job.trucks), numMen: s(job.numMen), crew: [...(job.crew || [])], calledIn: s(job.calledIn), jobFolder: s(job.jobFolder),
    costed: !!job.costed, crewTold: !!job.crewTold, cancelled: !!job.cancelled, trash: s(job.trash), driverReturn: s(job.driverReturn), notes: s(job.notes), internalNotes: s(job.internalNotes) };
}

// Defined at module level on purpose: a component created inside the editor
// would be a new type on every render and remount (and unfocus) each field
// after a single keystroke.
function R({ isMobile, ...props }) {
  return <FormRow {...props} stacked={isMobile ? props.stacked : false} labelWidth={isMobile ? undefined : 150} />;
}

export function JobEditorSheet({ open, onClose, week, dayName, job, onSave, onDelete, isMobile, initialTab = 'job', weeksCache, requestWeek, canWriteDate, onOpenSeries }) {
  const [form, setForm] = useState(() => (job ? formFromJob(job) : blankForm(week?.[dayName])));
  const [targetDay, setTargetDay] = useState(dayName);
  const [alsoDays, setAlsoDays] = useState([]);
  const [alsoDates, setAlsoDates] = useState([]); // ISO dates picked on the month calendar
  const [monthOpen, setMonthOpen] = useState(false);
  const [moveDate, setMoveDate] = useState(''); // ISO date to move the job to (any week)
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tab, setTab] = useState(initialTab);
  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setForm(job ? formFromJob(job) : blankForm(week?.[dayName]));
    setTargetDay(dayName); setAlsoDays([]); setAlsoDates([]); setMoveDate(''); setMonthOpen(false); setErr(null); setConfirmDelete(false); setBusy(false);
  }, [open, job?.id, dayName, initialTab]);

  const set = patch => setForm(f => ({ ...f, ...patch }));
  // On computers every field sits in the same two-column grid: label on the
  // left (fixed width), input filling the rest. Phones keep stacked rows.
  const dayData = week?.[targetDay];
  // Drivers are counted on their own, apart from the crew count
  const persons = form.crew.filter(n => !isNonPerson(n) && !hasDriverTag(n)).length;
  const driverCount = form.crew.filter(n => !isNonPerson(n) && hasDriverTag(n)).length;
  const numVal = parseInt(form.num, 10);
  const taken = Number.isFinite(numVal) ? numTakenBy(dayData, numVal, form.id) : null;

  // Someone else saved this job while it was open here
  const liveJob = job ? week?.[dayName]?.jobs?.find(j => j.id === job.id) : null;
  const changedElsewhere = open && !busy && !!job && !!week?.[dayName]
    && JSON.stringify(liveJob ? formFromJob(liveJob) : null) !== JSON.stringify(formFromJob(job));

  async function save() {
    if (!form.customer.trim()) { setErr('Add a customer or job name.'); return; }
    if (!Number.isFinite(numVal) || numVal < 1) { setErr('Job # must be a number, 1 or higher.'); return; }
    if (moveDate && canWriteDate && !canWriteDate(moveDate)) { setErr('That date is before the site schedule starts.'); return; }
    if (taken) { setErr(`#${numVal} on ${targetDay} is already ${taken.customer}. Pick another number.`); return; }
    const t = v => (String(v).trim() || null);
    const out = {
      id: form.id || undefined,
      num: numVal,
      customer: form.customer.trim(),
      poJob: t(form.poJob), location: t(form.location), onsiteTime: t(form.onsiteTime), trucks: t(form.trucks),
      numMen: form.numMen.trim() === '' ? persons : (/^\d+$/.test(form.numMen.trim()) ? parseInt(form.numMen, 10) : form.numMen.trim()),
      crew: form.crew, calledIn: t(form.calledIn), jobFolder: form.jobFolder || null, costed: form.costed, crewTold: form.crewTold, cancelled: form.cancelled,
      trash: t(form.trash), driverReturn: t(form.driverReturn), notes: form.notes.trim(), internalNotes: form.internalNotes.trim(),
    };
    setBusy(true); setErr(null);
    // Month picks inside this week become ordinary "also copy to" days
    const weekDays = new Map(DAY_ORDER.map(d => [week?.[d]?.date, d]));
    const inWeek = alsoDates.filter(ds => weekDays.has(ds)).map(ds => weekDays.get(ds));
    const otherDates = alsoDates.filter(ds => !weekDays.has(ds));
    // A date typed in "Move to a date": same week → just move the day; another week → copy there, then remove here
    let saveDay = targetDay, moveAway = false;
    if (job && moveDate && moveDate !== week?.[dayName]?.date) {
      if (weekDays.has(moveDate)) saveDay = weekDays.get(moveDate);
      else { otherDates.push(moveDate); moveAway = true; }
    }
    const days = [...new Set([...alsoDays, ...inWeek])].filter(d => d !== saveDay);
    // A folder marked Needed goes on the first day and on days that restart after a break, not every copy
    let noFolderDates = [];
    if (out.jobFolder === 'y') {
      const dates = [week?.[saveDay]?.date, ...days.map(d => week?.[d]?.date), ...otherDates].filter(Boolean);
      noFolderDates = datesWithoutFolder(dates);
    }
    const ok = await onSave(saveDay, out, { fromDay: job ? dayName : null, alsoDays: days, alsoDates: otherDates.sort(), moveAway, noFolderDates });
    setBusy(false);
    if (ok) onClose();
  }
  async function remove() {
    setBusy(true);
    const ok = await onDelete(dayName, job.id);
    setBusy(false);
    if (ok) onClose();
  }

  const pmOpts = ['', ...Object.keys(PM_COLORS)];
  if (form.calledIn && !pmOpts.includes(form.calledIn)) pmOpts.push(form.calledIn);
  const dateOf = d => week?.[d]?.date ? new Date(week[d].date + 'T12:00:00').toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' }) : '';

  return (
    <Sheet open={open} onClose={onClose} isMobile={isMobile} width={1180}
      title={job ? `Edit #${job.num} ${job.customer}` : `New job · ${targetDay}`}
      subtitle={dayData?.date ? new Date(dayData.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) : undefined}>
      {changedElsewhere && <div role="alert" style={{ position: 'sticky', top: 0, zIndex: 5, marginBottom: 12, fontSize: 14, padding: '10px 12px', borderRadius: 10, background: A.cell2, boxShadow: `inset 0 0 0 100px ${tint(SYS.orange, 0.2)}` }}>
        {liveJob ? 'Someone else just changed this job. Saving will replace their changes with what’s on this screen. Cancel and reopen it to see theirs.'
          : 'Someone else just removed or moved this job. Saving will put it back here.'}
      </div>}
      <Segmented ariaLabel="Job sections" value={tab} onChange={setTab} style={{ marginBottom: 16, maxWidth: 360 }}
        options={[{ id: 'job', label: 'Job & crew' }, { id: 'notes', label: form.notes.trim() || form.internalNotes.trim() ? 'Notes •' : 'Notes' }]} />
      {tab === 'notes' && (
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 24, alignItems: 'start' }}>
          <div>
          <SectionHeader>Scope of work</SectionHeader>
          <textarea value={form.notes} onChange={e => set({ notes: e.target.value })} rows={isMobile ? 7 : 14} aria-label="Scope of work" autoFocus
            placeholder={'What the crew needs to know — scope details, site contact and phone, gate or door codes, elevator / loading dock booking, parking, punch items…'}
            className="ap-search ap-focus" style={{ ...fieldStyle, height: 'auto', padding: '12px', lineHeight: 1.5, resize: 'vertical' }} />
          <SectionFooter>Goes on the Scope of Work line of Teams messages, shows under the job on the schedule, and in the Job Notes tab of the backup log book.</SectionFooter>
          </div>
          <div>
          <SectionHeader style={{ marginTop: isMobile ? 14 : 0 }}>Internal notes</SectionHeader>
          <textarea value={form.internalNotes} onChange={e => set({ internalNotes: e.target.value })} rows={isMobile ? 6 : 14} aria-label="Internal notes"
            placeholder={'Office only — billing, costing, PM follow-ups, anything the crew shouldn’t get…'}
            className="ap-search ap-focus" style={{ ...fieldStyle, height: 'auto', padding: '12px', lineHeight: 1.5, resize: 'vertical', background: tint(SYS.yellow, 0.08) }} />
          <SectionFooter>Schedule notes for the office. Never sent to Teams and never shown on the TV. Has its own column on each day of the backup log book.</SectionFooter>
          </div>
        </div>
      )}
      <div style={{ display: tab === 'job' ? 'grid' : 'none', gridTemplateColumns: isMobile ? '1fr' : 'minmax(420px,0.85fr) minmax(0,1.15fr)', gap: 24, alignItems: 'start' }}>
        <div>
          <SectionHeader>Job</SectionHeader>
          <Group style={{ background: A.cell2 }}>
            <R isMobile={isMobile} first label="Job #" hint={taken ? `Taken by ${taken.customer}` : 'Slot number on the log book'}>
              <TextInput value={form.num} onChange={v => set({ num: v.replace(/[^\d]/g, '') })} invalid={!!taken} style={{ width: 80, textAlign: 'center' }} ariaLabel="Job number" />
            </R>
            <R isMobile={isMobile} stacked label="Customer / job name"><TextInput value={form.customer} onChange={v => set({ customer: v })} placeholder="Customer or job name" /></R>
            <R isMobile={isMobile} stacked label="PO # / job #"><TextInput value={form.poJob} onChange={v => set({ poJob: v })} placeholder="PO or job number" /></R>
            <R isMobile={isMobile} stacked label="Location / address"><TextInput value={form.location} onChange={v => set({ location: v })} placeholder="Street address, city" /></R>
            <R isMobile={isMobile} label="Onsite time" hint={isOvertimeStart(form.onsiteTime) ? 'Overtime start' : undefined}>
              <TextInput value={form.onsiteTime} onChange={v => set({ onsiteTime: v })} placeholder="Start time" style={{ width: 120 }} ariaLabel="Onsite time" />
            </R>
            <R isMobile={isMobile} label="Trucks"><TextInput value={form.trucks} onChange={v => set({ trucks: v })} placeholder="Truck # or na" style={{ width: 150 }} ariaLabel="Trucks" /></R>
            <R isMobile={isMobile} label="# of men" hint={`Crew only — leave blank to use the crew count (${persons})${driverCount ? `. Drivers (${driverCount}) are counted separately` : ''}`}>
              <TextInput value={form.numMen} onChange={v => set({ numMen: v })} placeholder={String(persons)} style={{ width: 80, textAlign: 'center' }} ariaLabel="Number of men" />
            </R>
            <R isMobile={isMobile} label="Called in by">
              <SelectField value={form.calledIn} onChange={v => set({ calledIn: v })} style={{ width: 110 }} ariaLabel="Called in by">
                {pmOpts.map(p => <option key={p} value={p}>{p || '—'}</option>)}
              </SelectField>
            </R>
            <R isMobile={isMobile} label="Guys know" hint="Ticks itself after a Teams send"><Switch checked={form.crewTold} onChange={v => set({ crewTold: v })} ariaLabel="Guys know" /></R>
            <FormRow stacked label="Job folder">
              <Segmented ariaLabel="Job folder" value={form.jobFolder} onChange={v => set({ jobFolder: v })} options={FOLDER_OPTS} />
            </FormRow>
            <R isMobile={isMobile} stacked label="Trash coming back"><TextInput value={form.trash} onChange={v => set({ trash: v })} placeholder="What’s coming back, if anything" /></R>
            <R isMobile={isMobile} stacked label="Driver emptying truck & W/H arrival"><TextInput value={form.driverReturn} onChange={v => set({ driverReturn: v })} placeholder="Driver and about when" /></R>
            <R isMobile={isMobile} label="Job costed" hint="Job is done and costed"><Switch checked={form.costed} onChange={v => set({ costed: v })} ariaLabel="Job costed" /></R>
            <R isMobile={isMobile} label="Cancelled" hint="Shows struck through"><Switch checked={form.cancelled} onChange={v => set({ cancelled: v })} ariaLabel="Cancelled" /></R>
          </Group>

          <SectionHeader style={{ marginTop: 18 }}>Day</SectionHeader>
          <Group style={{ background: A.cell2, padding: '12px 14px' }}>
            {job && onOpenSeries && (
              <div style={{ marginBottom: 14, paddingBottom: 14, borderBottom: `0.5px solid ${A.sep}` }}>
                <TintedButton onClick={() => onOpenSeries(job, dayName)} color={SYS.teal} style={{ fontSize: 14 }}>
                  <Icon name="calendar" size={15} weight={2.2} />Shift or edit all days of this job…
                </TintedButton>
                <div style={{ fontSize: 12, color: A.label3, marginTop: 6 }}>Pushed back? Move every scheduled day of this job to a new start date at once, or change the start time and crew on all of them. Unsaved changes in this window are not kept.</div>
              </div>
            )}
            <div style={{ fontSize: 13, color: A.label2, marginBottom: 8 }}>{job ? 'Move this job to' : 'Schedule on'}</div>
            <DayChips value={[targetDay]} onToggle={d => { setTargetDay(d); setAlsoDays(a => a.filter(x => x !== d)); }} dateOf={dateOf} />
            {job && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <label htmlFor="move-date" style={{ fontSize: 13, color: A.label2 }}>Or move to any date</label>
                <input id="move-date" type="date" value={moveDate} onChange={e => setMoveDate(e.target.value)} className="ap-search ap-focus"
                  style={{ ...fieldStyle, width: 160, height: 34 }} aria-label="Move this job to a date" />
                {moveDate && <PlainButton onClick={() => setMoveDate('')} style={{ fontSize: 13, padding: '0 6px', display: 'inline' }}>Clear</PlainButton>}
                {moveDate && canWriteDate && !canWriteDate(moveDate) && <span style={{ fontSize: 12, color: SYS.red }}>Before the site schedule starts</span>}
              </div>
            )}
            {holidayOn(moveDate || dayData?.date) && <div style={{ fontSize: 13, color: holidayOn(moveDate || dayData?.date).union ? SYS.red : A.label2, marginTop: 8 }}>{holidayOn(moveDate || dayData?.date).label}</div>}
            {moveDate && <div style={{ fontSize: 12, color: A.label3, marginTop: 6 }}>Overrides the day chosen above. Saving moves the job to {new Date(moveDate + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}.</div>}
            <div style={{ fontSize: 13, color: A.label2, margin: '14px 0 8px' }}>Also copy to</div>
            <DayChips value={alsoDays} disabled={[targetDay]} onToggle={d => setAlsoDays(a => a.includes(d) ? a.filter(x => x !== d) : [...a, d])} dateOf={dateOf} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <TintedButton onClick={() => setMonthOpen(o => !o)} color={SYS.indigo} style={{ fontSize: 14 }}>
                <Icon name="calendar" size={15} weight={2.2} />{monthOpen ? 'Hide month' : 'Copy across the month…'}
              </TintedButton>
              {alsoDates.length > 0 && <span className="tnum" style={{ fontSize: 13, color: A.label2 }}>{alsoDates.length} {alsoDates.length === 1 ? 'date' : 'dates'} picked on the calendar
                <PlainButton onClick={() => setAlsoDates([])} style={{ fontSize: 13, padding: '0 6px', display: 'inline' }}>Clear</PlainButton></span>}
            </div>
            {(alsoDays.length > 0 || alsoDates.length > 0) && <div style={{ fontSize: 12, color: A.label3, marginTop: 8 }}>Copies are separate jobs — edit each day on its own after saving.{alsoDates.length > 0 ? ' Every week that gets a copy is backed up first.' : ''}</div>}
          </Group>
        </div>

        {monthOpen && (
          <div style={{ gridColumn: '1 / -1', order: 1 }}>
            <MonthDatesPicker anchor={dayData?.date || week?.[dayName]?.date} skip={dayData?.date} selected={alsoDates} weeksCache={weeksCache} requestWeek={requestWeek}
              canWriteDate={canWriteDate} customer={form.customer} onChange={setAlsoDates} isMobile={isMobile} />
          </div>
        )}
        <div>
          <CrewPicker dayData={dayData} crew={form.crew} setCrew={crew => set({ crew })} jobId={form.id} onsiteTime={form.onsiteTime} poJob={form.poJob} />
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 18, flexWrap: 'wrap' }}>
        {job && !confirmDelete && <GrayButton onClick={() => setConfirmDelete(true)} color={SYS.red} disabled={busy}><Icon name="trash" size={15} />Delete</GrayButton>}
        {job && confirmDelete && <>
          <span style={{ fontSize: 14, color: A.label2 }}>Delete #{job.num} for good?</span>
          <FilledButton color={SYS.red} onClick={remove} disabled={busy}>Delete job</FilledButton>
          <PlainButton onClick={() => setConfirmDelete(false)}>Keep</PlainButton>
        </>}
        <span style={{ flex: 1 }} />
        <GrayButton onClick={onClose} disabled={busy}>Cancel</GrayButton>
        <FilledButton onClick={save} disabled={busy}>{busy ? <><Spinner size={14} color="#fff" />Saving…</> : job ? 'Save changes' : 'Add job'}</FilledButton>
      </div>
    </Sheet>
  );
}

// ── Month calendar for copying a job across a month ──────────
// Shows the whole month's schedule (jobs and men per day, first customers)
// so the scheduler can see what is already booked while picking dates.
function MonthDatesPicker({ anchor, skip, selected, onChange, weeksCache, requestWeek, canWriteDate = () => true, customer, isMobile }) {
  const start = anchor ? new Date(anchor + 'T12:00:00') : new Date();
  const [cursor, setCursor] = useState(() => new Date(start.getFullYear(), start.getMonth(), 1));
  const y = cursor.getFullYear(), m = cursor.getMonth();
  const dim = new Date(y, m + 1, 0).getDate();
  const iso = d => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const sats = useMemo(() => {
    const out = new Set();
    for (let d = 1; d <= dim; d++) { const x = new Date(y, m, d, 12); x.setDate(x.getDate() + (6 - x.getDay())); out.add(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`); }
    return [...out];
  }, [y, m, dim]);
  useEffect(() => { sats.forEach(k => requestWeek?.(k, { once: true })); }, [sats.join('|')]); // eslint-disable-line
  const byDate = useMemo(() => {
    const mp = new Map();
    for (const k of sats) for (const d of DAY_ORDER) { const dd = weeksCache?.[k]?.[d]; if (dd?.date) mp.set(dd.date, dd); }
    return mp;
  }, [weeksCache, sats]);
  const sel = new Set(selected);
  const pickable = ds => ds !== skip && canWriteDate(ds);
  const toggle = ds => { if (!pickable(ds)) return; onChange(sel.has(ds) ? selected.filter(x => x !== ds) : [...selected, ds].sort()); };
  const allDates = Array.from({ length: dim }, (_, i) => iso(i + 1));
  const setMany = (list, on) => { const s2 = new Set(selected); for (const ds of list) if (pickable(ds)) on ? s2.add(ds) : s2.delete(ds); onChange([...s2].sort()); };
  const weekdays = allDates.filter(ds => { const w = new Date(ds + 'T12:00:00').getDay(); return w >= 1 && w <= 5; });
  const sameDow = anchor ? allDates.filter(ds => new Date(ds + 'T12:00:00').getDay() === new Date(anchor + 'T12:00:00').getDay()) : [];
  const lead = new Date(y, m, 1).getDay();
  const cells = [...Array(lead).fill(null), ...allDates];
  const picked = allDates.filter(ds => sel.has(ds)).length;
  return (
    <Group style={{ background: A.cell2, padding: '12px 14px', marginBottom: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <PlainButton onClick={() => setCursor(new Date(y, m - 1, 1))} ariaLabel="Previous month" style={{ padding: '0 4px' }}><Icon name="chevronLeft" size={16} weight={2.4} /></PlainButton>
        <span style={{ fontSize: 16, fontWeight: 700, minWidth: 140, textAlign: 'center' }}>{cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</span>
        <PlainButton onClick={() => setCursor(new Date(y, m + 1, 1))} ariaLabel="Next month" style={{ padding: '0 4px' }}><Icon name="chevronRight" size={16} weight={2.4} /></PlainButton>
        <span className="tnum" style={{ fontSize: 13, color: A.label2 }}>{picked} picked this month</span>
        <span style={{ flex: 1 }} />
        <PlainButton onClick={() => setMany(weekdays, true)} style={{ fontSize: 13 }}>All weekdays</PlainButton>
        {anchor && <PlainButton onClick={() => setMany(sameDow, true)} style={{ fontSize: 13 }}>Every {DAY_ORDER[new Date(anchor + 'T12:00:00').getDay()]}</PlainButton>}
        <PlainButton onClick={() => setMany(allDates, false)} color={SYS.red} style={{ fontSize: 13 }}>Clear month</PlainButton>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0,1fr))', gap: 4 }}>
        {DAY_ORDER.map(d => <div key={d} style={{ fontSize: 11, fontWeight: 600, color: A.label3, textAlign: 'center' }}>{isMobile ? d[0] : short(d)}</div>)}
        {cells.map((ds, i) => {
          if (!ds) return <div key={`b${i}`} />;
          const dd = byDate.get(ds);
          const act = (dd?.jobs || []).filter(j => !j.cancelled);
          const men = act.reduce((t, j) => t + menCount(j), 0);
          const on = sel.has(ds);
          const isSrc = ds === skip;
          const can = pickable(ds);
          const already = customer && act.some(j => String(j.customer || '').trim().toLowerCase() === customer.trim().toLowerCase());
          const tip = isSrc ? 'This job’s own day' : !can ? 'Before the site schedule starts — can’t add here' : act.map(j => `#${j.num} ${j.customer}`).join('\n') || 'No jobs yet';
          return (
            <button key={ds} type="button" onClick={() => toggle(ds)} disabled={!can} aria-pressed={on} title={tip} className="ap-btn ap-press" style={{
              minHeight: isMobile ? 52 : 84, textAlign: 'left', padding: '5px 6px', borderRadius: 9, cursor: can ? 'pointer' : 'default', overflow: 'hidden',
              border: `1.5px solid ${on ? A.tint : isSrc ? SYS.green : 'transparent'}`, background: on ? tint(SYS.blue, 0.18) : A.fill4, color: A.label, opacity: can || isSrc ? 1 : 0.4 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <span className="tnum" style={{ fontSize: 13, fontWeight: 600 }}>{Number(ds.slice(8))}</span>
                {on && <Icon name="checkmark" size={11} weight={2.8} color={SYS.blue} />}
                {already && <span title="This job is already on this day" style={{ width: 6, height: 6, borderRadius: '50%', background: SYS.green, marginLeft: 'auto' }} />}
              </div>
              <div className="tnum" style={{ fontSize: 10.5, color: act.length ? A.label2 : A.label3 }}>{dd ? `${act.length} jobs · ${men} men` : '…'}</div>
              {!isMobile && act.slice(0, 3).map(j => <div key={j.id || j.num} style={{ fontSize: 10.5, color: A.label3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{j.customer}</div>)}
              {!isMobile && act.length > 3 && <div style={{ fontSize: 10.5, color: A.label3 }}>+{act.length - 3} more</div>}
            </button>
          );
        })}
      </div>
      <div style={{ fontSize: 12, color: A.label3, marginTop: 8 }}>Tap days to copy this job onto them. Green outline is this job’s own day; a green dot means the same customer is already booked that day.</div>
    </Group>
  );
}

function DayChips({ value, onToggle, disabled = [], dateOf }) {
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {DAY_ORDER.map(d => {
        const on = value.includes(d);
        const off = disabled.includes(d);
        return (
          <button key={d} type="button" disabled={off} onClick={() => onToggle(d)} aria-pressed={on} className="ap-btn ap-press" style={{
            minWidth: 52, padding: '6px 8px', borderRadius: 9, border: 'none', cursor: off ? 'default' : 'pointer', lineHeight: 1.2,
            background: on ? A.tint : A.fill3, color: on ? '#fff' : off ? A.label3 : A.label, opacity: off ? 0.5 : 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{short(d)}</div>
            <div className="tnum" style={{ fontSize: 11, opacity: 0.75 }}>{dateOf(d)}</div>
          </button>
        );
      })}
    </div>
  );
}

// ── Crew picker: who's free on this day ──────────────────────
// Move one entry of the crew list to another position
function moveName(list, from, to) {
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

export function CrewPicker({ dayData, crew, setCrew, jobId, onsiteTime, poJob }) {
  const [filter, setFilter] = useState('');
  const [freeOnly, setFreeOnly] = useState('all');
  const [custom, setCustom] = useState('');
  const [addAs, setAddAs] = useState('crew'); // tapping a name below adds them as crew or as a driver
  const slot = isOvertimeStart(onsiteTime) ? 'ot' : 'am';

  // name -> other jobs today that use them
  const usage = useMemo(() => {
    const m = new Map();
    for (const j of dayData?.jobs || []) {
      if (j.cancelled || (jobId && j.id === jobId)) continue;
      const jSlot = isOvertimeStart(j.onsiteTime) ? 'ot' : 'am';
      const samePo = poJob && j.poJob && String(j.poJob).trim() === String(poJob).trim();
      for (const raw of j.crew || []) {
        if (isNonPerson(raw)) continue;
        const k = lc(raw);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push({ num: j.num, customer: j.customer, slot: jSlot, samePo });
      }
    }
    return m;
  }, [dayData, jobId, poJob]);

  const outSet = new Map((dayData?.unavailable || []).map(u => [lc(u.name), u]));
  const chosen = new Set(crew.map(lc));
  const statusOf = name => {
    const k = lc(name);
    if (chosen.has(k)) return 'chosen';
    if (outSet.has(k)) return 'out';
    const uses = usage.get(k) || [];
    if (uses.some(u => u.slot === slot && !u.samePo)) return 'busy';
    if (uses.length) return 'other';
    return 'free';
  };
  const add = (name, asDriver = false) => { if (!chosen.has(lc(name))) setCrew([...crew, asDriver ? `${canonicalName(name)}-T` : name]); };
  const remove = i => setCrew(crew.filter((_, x) => x !== i));
  const toggleDriver = i => setCrew(crew.map((n, x) => x !== i ? n : hasDriverTag(n) ? canonicalName(n) : `${canonicalName(n)}-T`));
  // Drag a name onto another in the same list (mouse or finger) to reorder.
  // Pointer events, because the browser's own drag and drop ignores touch.
  const [dragging, setDragging] = useState(null); // index into `crew`
  const stopDrag = useRef(null);
  useEffect(() => () => stopDrag.current?.(), []);
  const startDrag = (e, start) => {
    if (e.button !== 0) return;
    stopDrag.current?.();
    const isDrv = hasDriverTag(crew[start]);
    const x0 = e.clientX, y0 = e.clientY, id = e.pointerId;
    let list = crew, at = start, moving = false, last = null;
    const onMove = ev => {
      if (ev.pointerId !== id) return;
      if (!moving && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      if (!moving) { moving = true; setDragging(at); }
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-crew-chip]');
      const to = el ? Number(el.dataset.crewChip) : null;
      // Act once on entering a chip, so names of different widths don't flip back and forth
      const name = to == null ? null : list[to];
      if (name === last) return;
      last = name;
      if (to == null || to === at || hasDriverTag(list[to]) !== isDrv) return;
      list = moveName(list, at, to);
      last = list[at]; // whoever slid under the pointer
      at = to;
      setCrew(list); setDragging(at);
    };
    const onEnd = ev => { if (ev.pointerId === id) stopDrag.current?.(); };
    stopDrag.current = () => {
      stopDrag.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      setDragging(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };
  // Arrow keys do the same for a focused name
  const nudge = (e, i) => {
    const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    const peers = crew.map((n, x) => x).filter(x => hasDriverTag(crew[x]) === hasDriverTag(crew[i]));
    const to = peers[peers.indexOf(i) + step];
    if (to != null) setCrew(moveName(crew, i, to));
  };
  // Indexes into `crew`, split into the crew list and the drivers list
  const crewIdx = crew.map((n, i) => i).filter(i => !hasDriverTag(crew[i]));
  const driverIdx = crew.map((n, i) => i).filter(i => hasDriverTag(crew[i]));
  const chosenChip = i => {
    const n = crew[i];
    const drv = hasDriverTag(n);
    const lifted = dragging === i;
    // Keyed by name (not position) so a chip keeps its identity as it moves
    const key = `${n}-${crew.slice(0, i).filter(x => x === n).length}`;
    return (
      <span key={key} data-crew-chip={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, background: tint(drv ? SYS.purple : SYS.blue, lifted ? 0.45 : 0.2), boxShadow: lifted ? `0 0 0 2px ${drv ? SYS.purple : SYS.blue}` : 'none', borderRadius: 999, padding: '3px 4px 3px 4px', fontSize: 14, userSelect: 'none', WebkitUserSelect: 'none' }}>
        <span tabIndex={0} role="button" aria-label={`${canonicalName(n) || n}. Drag or use arrow keys to reorder`} onPointerDown={e => startDrag(e, i)} onKeyDown={e => nudge(e, i)} className="ap-focus"
          style={{ fontWeight: 500, padding: '2px 2px 2px 6px', borderRadius: 999, cursor: dragging == null ? 'grab' : 'grabbing', touchAction: 'none', WebkitTouchCallout: 'none' }}>{canonicalName(n) || n}</span>
        {!isNonPerson(n) && (
          <button type="button" onClick={() => toggleDriver(i)} aria-pressed={drv} title={drv ? 'Driving — tap to move back to crew' : 'Move to drivers'} className="ap-btn ap-press"
            style={{ border: 'none', background: drv ? SYS.purple : 'transparent', color: drv ? '#fff' : A.label2, borderRadius: 999, padding: '2px 6px', marginLeft: 4, cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}>
            <Icon name="truck" size={13} weight={2} />
          </button>
        )}
        <button type="button" onClick={() => remove(i)} aria-label={`Remove ${canonicalName(n) || n}`} className="ap-btn ap-press"
          style={{ border: 'none', background: 'transparent', color: A.label2, padding: '2px 5px', cursor: 'pointer', display: 'inline-flex' }}>
          <Icon name="xmark" size={13} weight={2.4} />
        </button>
      </span>
    );
  };

  const crews = Object.entries(dayData?.crews || {});
  const groups = [
    ...crews.map(([f, c], i) => ({ key: f, title: f, color: foremanColor(f, i), names: [{ name: f, qual: c.qual, foreman: true }, ...(c.members || [])] })),
    { key: 'laborers', title: 'Laborers', color: A.gray, names: dayData?.pools?.laborers || [] },
    { key: 'drivers', title: 'Drivers', color: SYS.purple, names: dayData?.pools?.drivers || [] },
    { key: 'extra', title: 'Extra', color: A.gray, names: dayData?.pools?.extra || [] },
    { key: 'unassigned', title: 'Unassigned', color: SYS.yellow, names: dayData?.unassigned || [] },
  ].filter(g => g.names.length);

  const allNames = groups.flatMap(g => g.names.map(n => n.name));
  const counts = { free: 0, busy: 0, out: 0 };
  for (const n of new Set(allNames)) { const s = statusOf(n); if (s === 'free' || s === 'other') counts.free++; else if (s === 'busy') counts.busy++; else if (s === 'out') counts.out++; }
  const outList = (dayData?.unavailable || []).filter(u => !allNames.some(n => lc(n) === lc(u.name)));
  const q = filter.trim().toLowerCase();
  const visible = n => (!q || n.toLowerCase().includes(q)) && (freeOnly === 'all' || ['free', 'other', 'chosen'].includes(statusOf(n)));

  return (
    <div>
      <SectionHeader right={`${crewIdx.filter(i => !isNonPerson(crew[i])).length} crew`}>Crew</SectionHeader>
      <Group style={{ background: A.cell2, padding: '10px 12px' }}>
        {crewIdx.length === 0
          ? <div style={{ fontSize: 14, color: A.label3, padding: '4px 2px' }}>Tap names below to add them.</div>
          : <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{crewIdx.map(chosenChip)}</div>}
        {crewIdx.length > 1 && <div style={{ fontSize: 12, color: A.label3, marginTop: 8 }}>Drag a name to change the order.</div>}
      </Group>
      <SectionHeader style={{ marginTop: 14 }} right={`${driverIdx.length} ${driverIdx.length === 1 ? 'driver' : 'drivers'}`}>Drivers</SectionHeader>
      <Group style={{ background: tint(SYS.purple, 0.08), padding: '10px 12px' }}>
        {driverIdx.length === 0
          ? <div style={{ fontSize: 14, color: A.label3, padding: '4px 2px', display: 'flex', alignItems: 'center', gap: 6 }}>Tap <Icon name="truck" size={14} weight={2} /> on a crew name to move them here. Names from the Drivers pool land here.</div>
          : <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{driverIdx.map(chosenChip)}</div>}
        <div style={{ fontSize: 12, color: A.label3, marginTop: 8 }}>Drivers are counted apart from the crew.</div>
      </Group>
      <Group style={{ background: A.cell2, padding: '10px 12px', marginTop: 10 }}>
        <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
          <TextInput value={custom} onChange={setCustom} placeholder="Add a name or label (Stop 1, IOI…)" style={{ height: 34, fontSize: 14 }}
            ariaLabel="Add a name not on the roster" />
          <GrayButton onClick={() => { const v = custom.trim(); if (v) { setCrew([...crew, v]); setCustom(''); } }} style={{ padding: '6px 12px', fontSize: 14 }}>Add</GrayButton>
        </div>
      </Group>

      <SectionHeader style={{ marginTop: 18 }} right={<span className="tnum"><span style={{ color: SYS.green }}>{counts.free} free</span> · <span style={{ color: SYS.orange }}>{counts.busy} busy</span> · <span style={{ color: SYS.red }}>{counts.out} out</span></span>}>
        Available {dayData?.day ? `on ${dayData.day}` : ''}
      </SectionHeader>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <span style={{ fontSize: 13, color: A.label2, whiteSpace: 'nowrap' }}>Tap a name to add as</span>
        <Segmented ariaLabel="Add as" value={addAs} onChange={setAddAs} fullWidth={false} style={{ width: 190 }}
          options={[{ id: 'crew', label: 'Crew' }, { id: 'driver', label: 'Driver' }]} />
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <TextInput value={filter} onChange={setFilter} placeholder="Find someone" style={{ height: 34, fontSize: 14 }} ariaLabel="Filter roster" />
        <Segmented ariaLabel="Show" value={freeOnly} onChange={setFreeOnly} options={[{ id: 'all', label: 'All' }, { id: 'free', label: 'Free' }]} fullWidth={false} style={{ width: 130, flexShrink: 0 }} />
      </div>
      {groups.length === 0 && <div style={{ fontSize: 14, color: A.label2 }}>No roster for this day yet — use Edit roster to add crews.</div>}
      <div style={{ display: 'grid', gap: 10 }}>
        {groups.map(g => {
          const names = g.names.filter(n => visible(n.name));
          if (!names.length) return null;
          const freeNames = g.names.filter(n => ['free', 'other'].includes(statusOf(n.name)));
          return (
            <Group key={g.key} style={{ background: A.cell2, padding: '9px 12px 11px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: g.color }} />
                <span style={{ fontSize: 14, fontWeight: 600 }}>{g.title}</span>
                <span className="tnum" style={{ fontSize: 12, color: A.label3 }}>{freeNames.length} free</span>
                {crews.some(([f]) => f === g.key) && freeNames.length > 0 && (
                  <PlainButton onClick={() => setCrew([...crew, ...freeNames.map(n => n.name).filter(n => !chosen.has(lc(n)))])} style={{ marginLeft: 'auto', fontSize: 13, padding: '0 2px' }}>
                    Add {freeNames.length === g.names.length ? 'whole crew' : 'free ones'}
                  </PlainButton>
                )}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {names.map(n => <PersonChip key={n.name} name={n.name} qual={n.qual} bold={n.foreman} status={statusOf(n.name)} uses={usage.get(lc(n.name))} out={outSet.get(lc(n.name))} onAdd={() => add(n.name, addAs === 'driver' || g.key === 'drivers')} />)}
              </div>
            </Group>
          );
        })}
        {outList.length > 0 && !q && freeOnly === 'all' && (
          <Group style={{ background: A.cell2, padding: '9px 12px 11px' }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8, color: SYS.red }}>Out today</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {outList.map(u => <PersonChip key={u.name} name={u.name} status="out" out={u} onAdd={() => add(u.name)} />)}
            </div>
          </Group>
        )}
      </div>
      <SectionFooter>Busy means already on another job in the same time slot (regular or overtime). Out people can still be added if plans change.</SectionFooter>
    </div>
  );
}

function PersonChip({ name, qual, bold, status, uses, out, onAdd }) {
  const look = {
    chosen: { bg: tint(SYS.blue, 0.22), fg: A.label, border: SYS.blue },
    free: { bg: A.fill3, fg: A.label, border: 'transparent' },
    other: { bg: A.fill3, fg: A.label, border: 'transparent' },
    busy: { bg: tint(SYS.orange, 0.14), fg: A.label, border: 'transparent' },
    out: { bg: 'transparent', fg: A.label3, border: A.sep },
  }[status];
  const tip = status === 'busy' || status === 'other'
    ? (uses || []).map(u => `#${u.num} ${u.customer}${u.slot === 'ot' ? ' (OT)' : ''}`).join(', ')
    : status === 'out' ? (out?.reason === 'crossed out' ? 'Crossed out' : 'Out — vacation / injured') : status === 'chosen' ? 'On this job' : 'Free';
  return (
    <button type="button" onClick={onAdd} disabled={status === 'chosen'} title={tip} className="ap-btn ap-press" style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 999, cursor: status === 'chosen' ? 'default' : 'pointer',
      background: look.bg, color: look.fg, border: `1px solid ${look.border}`, fontSize: 14, fontWeight: bold ? 600 : 400,
      textDecoration: status === 'out' && out?.reason === 'crossed out' ? 'line-through' : 'none' }}>
      {status === 'chosen' && <Icon name="checkmark" size={12} weight={2.8} color={SYS.blue} />}
      {name}
      {qual && <span style={{ fontSize: 11, color: A.label2, fontWeight: 600 }}>{qual}</span>}
      {(status === 'busy' || status === 'other') && uses?.[0] && (
        <span className="tnum" style={{ fontSize: 11, fontWeight: 600, color: status === 'busy' ? SYS.orange : A.label3 }}>#{uses[0].num}{uses[0].slot === 'ot' ? ' OT' : ''}{uses.length > 1 ? ` +${uses.length - 1}` : ''}</span>
      )}
      {status === 'out' && <span style={{ fontSize: 10, fontWeight: 700, color: SYS.red }}>OUT</span>}
    </button>
  );
}

// ── Roster editor (one roster for every week) ───────────────
const QUALS = ['', 'T', 'V', 'A', 'T/V'];
const POOL_TITLES = { laborers: 'Laborers', drivers: 'Drivers', extra: 'Extra' };

export function RosterEditorSheet({ open, onClose, roster, onSave, isMobile, profiles }) {
  const [model, setModel] = useState(() => rosterToModel(roster));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => { if (open) { setModel(rosterToModel(roster)); setBusy(false); setErr(null); } }, [open]);

  const update = fn => setModel(m => { const c = JSON.parse(JSON.stringify(m)); fn(c); return c; });
  const listOf = (m, where) => where.kind === 'crew' ? m.crews.find(c => c.key === where.key)?.members : where.kind === 'pool' ? m.pools[where.key] : m.unassigned;
  const targets = [
    ...model.crews.filter(c => c.foreman.trim()).map(c => ({ id: `crew:${c.key}`, label: c.foreman, where: { kind: 'crew', key: c.key } })),
    ...Object.keys(POOL_TITLES).map(p => ({ id: `pool:${p}`, label: POOL_TITLES[p], where: { kind: 'pool', key: p } })),
    { id: 'un', label: 'Unassigned', where: { kind: 'un' } },
  ];
  function move(where, key, targetId) {
    const t = targets.find(x => x.id === targetId);
    if (!t) return;
    update(m => { const src = listOf(m, where); const i = src.findIndex(p => p.key === key); if (i < 0) return; const [p] = src.splice(i, 1); listOf(m, t.where).push(p); });
  }
  // People with a profile who aren't anywhere on the roster being edited
  const onModel = new Set([...model.crews.flatMap(c => [c.foreman, ...c.members.map(m => m.name)]), ...Object.values(model.pools).flat().map(m => m.name), ...model.unassigned.map(m => m.name)].map(n => String(n).trim().toLowerCase()));
  const offRoster = (profiles?.people || []).filter(p => !onModel.has(String(p.rosterName).trim().toLowerCase())).sort((a, b) => a.rosterName.localeCompare(b.rosterName));
  async function save() {
    const r = modelToRoster(model);
    const names = [...r.crews.flatMap(c => [c.foreman, ...c.members.map(m => m.name)]), ...Object.values(r.pools).flat().map(m => m.name), ...r.unassigned.map(m => m.name)];
    const seen = new Set(), dup = names.find(n => { const k = n.toLowerCase(); if (seen.has(k)) return true; seen.add(k); return false; });
    if (dup) { setErr(`${dup} is on the roster twice. Each name can only be in one place.`); return; }
    setBusy(true); setErr(null);
    const res = await onSave(r);
    setBusy(false);
    if (res === true) onClose(); else if (typeof res === 'string') setErr(res);
  }

  const section = (title, where, people, color, withQual, header) => (
    <Group key={where.kind + (where.key || '')} style={{ background: A.cell2, padding: '10px 12px', marginBottom: 10 }}>
      {header || <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: color }} /><span style={{ fontSize: 15, fontWeight: 600 }}>{title}</span>
        <span className="tnum" style={{ fontSize: 12, color: A.label3 }}>{people.length}</span>
      </div>}
      {people.map(p => (
        <div key={p.key} style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '4px 0' }}>
          <TextInput value={p.name} onChange={v => update(m => { listOf(m, where).find(x => x.key === p.key).name = v; })} ariaLabel="Name" placeholder="Name"
            style={{ height: 32, fontSize: 14, flex: '1 1 auto', minWidth: 0 }} />
          {withQual && <SelectField value={p.qual || ''} onChange={v => update(m => { listOf(m, where).find(x => x.key === p.key).qual = v; })} ariaLabel="Qualification" style={{ width: 68, flexShrink: 0 }}>
            {QUALS.map(q => <option key={q} value={q}>{q || '—'}</option>)}
          </SelectField>}
          <SelectField value="" onChange={v => move(where, p.key, v)} ariaLabel="Move to" style={{ width: isMobile ? 96 : 124, flexShrink: 0 }}>
            <option value="">Move to…</option>
            {targets.filter(t => JSON.stringify(t.where) !== JSON.stringify(where)).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </SelectField>
          <button type="button" onClick={() => update(m => { const l = listOf(m, where); l.splice(l.findIndex(x => x.key === p.key), 1); })} aria-label={`Remove ${p.name}`}
            className="ap-btn ap-press" style={{ border: 'none', background: 'transparent', color: A.label2, cursor: 'pointer', padding: 4, display: 'inline-flex' }}>
            <Icon name="xmark" size={15} weight={2.3} />
          </button>
        </div>
      ))}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2, flexWrap: 'wrap' }}>
        <PlainButton onClick={() => update(m => { listOf(m, where).push({ key: newId(), name: '', qual: '' }); })} style={{ fontSize: 14, paddingLeft: 0 }}>
          <Icon name="plus" size={14} weight={2.4} />Add person
        </PlainButton>
        {offRoster.length > 0 && (
          <SelectField value="" onChange={v => { if (v) update(m => { listOf(m, where).push({ key: newId(), name: v, qual: '' }); }); }} ariaLabel="Add someone from People" style={{ width: isMobile ? 170 : 210 }}>
            <option value="">Add from People…</option>
            {offRoster.map(p => <option key={p.rosterName} value={p.rosterName}>{p.rosterName}{p.displayName && p.displayName !== p.rosterName ? ` (${p.displayName})` : ''}</option>)}
          </SelectField>
        )}
      </div>
    </Group>
  );

  return (
    <Sheet open={open} onClose={onClose} isMobile={isMobile} width={680} title="Roster — every week"
      subtitle="Changes apply to every week on the site. Who’s out is set per day.">
      <SectionHeader right={<PlainButton onClick={() => update(m => { m.crews.push({ key: newId(), foreman: '', qual: '', members: [] }); })} style={{ fontSize: 14 }}><Icon name="plus" size={14} weight={2.4} />Add crew</PlainButton>}>Crews</SectionHeader>
      {model.crews.map((c, i) => section(c.foreman, { kind: 'crew', key: c.key }, c.members, foremanColor(c.foreman, i), true, (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: foremanColor(c.foreman, i), flexShrink: 0 }} />
          <TextInput value={c.foreman} onChange={v => update(m => { m.crews.find(x => x.key === c.key).foreman = v; })} placeholder="Foreman" ariaLabel="Foreman name" style={{ height: 32, fontSize: 15, fontWeight: 600 }} />
          <SelectField value={c.qual || ''} onChange={v => update(m => { m.crews.find(x => x.key === c.key).qual = v; })} ariaLabel="Foreman qualification" style={{ width: 68, flexShrink: 0 }}>
            {QUALS.map(q => <option key={q} value={q}>{q || '—'}</option>)}
          </SelectField>
          <PlainButton color={SYS.red} onClick={() => update(m => { const k = m.crews.findIndex(x => x.key === c.key); const [gone] = m.crews.splice(k, 1); m.unassigned.push(...gone.members); })}
            title="Remove crew — its people move to Unassigned" style={{ fontSize: 13, flexShrink: 0 }}>Remove</PlainButton>
        </div>
      )))}
      <SectionHeader style={{ marginTop: 8 }}>Pools</SectionHeader>
      {Object.keys(POOL_TITLES).map(p => section(POOL_TITLES[p], { kind: 'pool', key: p }, model.pools[p], p === 'drivers' ? SYS.purple : A.gray, false))}
      {section('Unassigned', { kind: 'un' }, model.unassigned, SYS.yellow, false)}
      {err && <div role="alert" style={{ fontSize: 14, color: SYS.red, marginTop: 4 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 8 }}>
        <GrayButton onClick={onClose} disabled={busy}>Cancel</GrayButton>
        <FilledButton onClick={save} disabled={busy}>{busy ? <><Spinner size={14} color="#fff" />Saving…</> : 'Save for every week'}</FilledButton>
      </div>
    </Sheet>
  );
}

// ── Who's out on a day ───────────────────────────────────────
// Tap a name to cycle: working → out (vacation / injured) → crossed out.
const NEXT = { in: 'out', out: 'crossed out', 'crossed out': 'in' };
export function OutSheet({ open, onClose, roster, week, dayName, onSave, isMobile }) {
  const day = week?.[dayName];
  const init = () => new Map((day?.out || []).map(o => [o.name.toLowerCase(), o]));
  const [out, setOut] = useState(init);
  const [alsoDays, setAlsoDays] = useState([]);
  const [extra, setExtra] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setOut(init()); setAlsoDays([]); setExtra(''); setBusy(false); } }, [open, dayName]);

  const people = rosterPeople(roster);
  const onRoster = new Set(people.map(p => p.name.toLowerCase()));
  const offRoster = [...out.values()].filter(o => !onRoster.has(o.name.toLowerCase()));
  const groups = [];
  for (const p of people) { let g = groups.find(x => x.title === p.group); if (!g) groups.push(g = { title: p.group, people: [] }); g.people.push(p); }
  const statusOf = n => out.get(n.toLowerCase())?.reason || 'in';
  const cycle = n => setOut(m => { const c = new Map(m); const nx = NEXT[statusOf(n)]; if (nx === 'in') c.delete(n.toLowerCase()); else c.set(n.toLowerCase(), { name: n, reason: nx }); return c; });
  const dateOf = d => week?.[d]?.date ? new Date(week[d].date + 'T12:00:00').toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' }) : '';
  const counts = { out: [...out.values()].filter(o => o.reason === 'out').length, struck: [...out.values()].filter(o => o.reason === 'crossed out').length };

  const chip = (n, bold) => {
    const st = statusOf(n);
    return (
      <button key={n} type="button" onClick={() => cycle(n)} className="ap-btn ap-press" title={st === 'in' ? 'Working' : st === 'out' ? 'Out — vacation / injured' : 'Crossed out'}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 999, cursor: 'pointer', fontSize: 14, fontWeight: bold ? 600 : 400,
          border: `1px solid ${st === 'in' ? 'transparent' : SYS.red}`, background: st === 'in' ? A.fill3 : tint(SYS.red, 0.16), color: st === 'in' ? A.label : A.label,
          textDecoration: st === 'crossed out' ? 'line-through' : 'none' }}>
        {n}{st === 'out' && <span style={{ fontSize: 10, fontWeight: 700, color: SYS.red }}>OUT</span>}
      </button>
    );
  };

  return (
    <Sheet open={open} onClose={onClose} isMobile={isMobile} width={680} title={`Who’s out ${dayName}`}
      subtitle="Tap a name: working → out (vacation / injured) → crossed out → working">
      <div className="tnum" style={{ fontSize: 13, color: A.label2, marginBottom: 12 }}>{counts.out} out · {counts.struck} crossed out</div>
      {groups.map(g => (
        <Group key={g.title} style={{ background: A.cell2, padding: '9px 12px 11px', marginBottom: 10 }}>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>{g.title}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{g.people.map(p => chip(p.name, p.foreman))}</div>
        </Group>
      ))}
      <Group style={{ background: A.cell2, padding: '9px 12px 11px', marginBottom: 10 }}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Not on the roster</div>
        {offRoster.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>{offRoster.map(o => chip(o.name))}</div>}
        <div style={{ display: 'flex', gap: 6 }}>
          <TextInput value={extra} onChange={setExtra} placeholder="Name" style={{ height: 34, fontSize: 14 }} ariaLabel="Add someone who is out" />
          <GrayButton onClick={() => { const n = extra.trim(); if (n) { setOut(m => new Map(m).set(n.toLowerCase(), { name: n, reason: 'out' })); setExtra(''); } }} style={{ padding: '6px 12px', fontSize: 14 }}>Mark out</GrayButton>
        </div>
      </Group>
      <SectionHeader style={{ marginTop: 6 }}>Same list on other days this week</SectionHeader>
      <DayChips value={alsoDays} disabled={[dayName]} onToggle={d => setAlsoDays(a => a.includes(d) ? a.filter(x => x !== d) : [...a, d])} dateOf={dateOf} />
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
        <GrayButton onClick={onClose} disabled={busy}>Cancel</GrayButton>
        <FilledButton disabled={busy} onClick={async () => { setBusy(true); const ok = await onSave([...out.values()], alsoDays); setBusy(false); if (ok) onClose(); }}>
          {busy ? <><Spinner size={14} color="#fff" />Saving…</> : 'Save'}
        </FilledButton>
      </div>
    </Sheet>
  );
}

// ── Day notes ────────────────────────────────────────────────
export function NotesSheet({ open, onClose, dayName, notes, onSave, isMobile }) {
  const [text, setText] = useState(notes || '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setText(notes || ''); setBusy(false); } }, [open, dayName]);
  return (
    <Sheet open={open} onClose={onClose} isMobile={isMobile} title={`${dayName} scheduler notes`} subtitle="Shown above the jobs and on the backup log book">
      <textarea value={text} onChange={e => setText(e.target.value)} rows={7} aria-label="Scheduler notes" className="ap-search ap-focus"
        style={{ ...fieldStyle, height: 'auto', padding: '10px 11px', lineHeight: 1.45, resize: 'vertical' }} />
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 14 }}>
        <GrayButton onClick={onClose} disabled={busy}>Cancel</GrayButton>
        <FilledButton disabled={busy} onClick={async () => { setBusy(true); const ok = await onSave(text.trim()); setBusy(false); if (ok) onClose(); }}>
          {busy ? <><Spinner size={14} color="#fff" />Saving…</> : 'Save notes'}
        </FilledButton>
      </div>
    </Sheet>
  );
}
