// ── Company settings ─────────────────────────────────────────
// Edits Schedule/Site Data/settings.json: the names, foremen, PMs and
// overtime hours that make the dashboard fit one company. Opened from
// Help → Company settings. The current file is backed up before each save.
import { useEffect, useState } from 'react';
import { A, Icon, Sheet, Group, SectionHeader, SectionFooter, FormRow, TextInput, SelectField, FilledButton, GrayButton, PlainButton, CircleButton, Spinner } from '../ui/apple.jsx';
import { SYS } from '../scheduleUtils.js';
import { SITE, COLOR_NAMES, FOREMAN_COLOR_NAMES, cleanSettings } from '../siteConfig.js';

const clone = o => JSON.parse(JSON.stringify(o));
const hours = Array.from({ length: 25 }, (_, h) => h);
const hourName = h => h === 0 || h === 24 ? '12 AM' : h === 12 ? '12 PM' : h < 12 ? `${h} AM` : `${h - 12} PM`;

function ColorPick({ value, onChange, label, names = COLOR_NAMES }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <span aria-hidden style={{ width: 14, height: 14, borderRadius: 7, background: SYS[value] || SYS.gray, flexShrink: 0 }} />
      <SelectField value={value} onChange={onChange} ariaLabel={label} style={{ width: 100 }}>
        {names.map(c => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}
      </SelectField>
    </div>
  );
}

export default function SettingsSheet({ open, onClose, isMobile, file, onSave, canEdit }) {
  const [d, setD] = useState(() => clone(SITE));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => { if (open) { setD(clone(SITE)); setErr(null); } }, [open]);
  const set = patch => setD(x => ({ ...x, ...patch }));
  const setList = (key, i, patch) => setD(x => ({ ...x, [key]: x[key].map((it, n) => n === i ? { ...it, ...patch } : it) }));
  const drop = (key, i) => setD(x => ({ ...x, [key]: x[key].filter((_, n) => n !== i) }));
  const move = (key, i, dir) => setD(x => { const l = [...x[key]]; const j = i + dir; if (j < 0 || j >= l.length) return x; [l[i], l[j]] = [l[j], l[i]]; return { ...x, [key]: l }; });

  async function save() {
    setBusy(true); setErr(null);
    const r = await onSave(cleanSettings(d));
    setBusy(false);
    if (r === true) onClose(); else setErr(r);
  }

  const ro = !canEdit;
  const stamp = file?.exists
    ? `Saved in SharePoint${file.savedBy ? ` by ${file.savedBy}` : ''}${file.savedAt ? `, ${new Date(file.savedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}.`
    : 'No settings file yet, so the built-in values are in use. Saving creates Schedule/Site Data/settings.json.';

  return (
    <Sheet open={open} onClose={onClose} isMobile={isMobile} title="Company settings" subtitle="Names, foremen, PMs and overtime for everyone using this dashboard" width={680}>
      <div style={{ fontSize: 13, color: A.label2, marginBottom: 14, lineHeight: 1.45 }}>{stamp}</div>

      <SectionHeader>Company</SectionHeader>
      <Group style={{ marginBottom: 18 }}>
        <FormRow first stacked label="Company name"><TextInput value={d.company} onChange={v => set({ company: v })} readOnly={ro} ariaLabel="Company name" /></FormRow>
        <FormRow stacked label="Team name"><TextInput value={d.team} onChange={v => set({ team: v })} readOnly={ro} ariaLabel="Team name" /></FormRow>
        <FormRow stacked label="Email domain" hint="Shown as the example in Teams email fields"><TextInput value={d.emailDomain} onChange={v => set({ emailDomain: v })} readOnly={ro} ariaLabel="Email domain" /></FormRow>
      </Group>

      <SectionHeader>Job folders</SectionHeader>
      <Group style={{ marginBottom: 6 }}>
        <FormRow first stacked label="Who makes job folders"><TextInput value={d.folderOwner.name} onChange={v => set({ folderOwner: { ...d.folderOwner, name: v, short: v.split(' ')[0] } })} readOnly={ro} ariaLabel="Folder person's name" /></FormRow>
        <FormRow label="Their mark in the log book" hint="What’s written in the folder column when done">
          <TextInput value={d.folderOwner.initials} onChange={v => set({ folderOwner: { ...d.folderOwner, initials: v.toUpperCase() } })} readOnly={ro} style={{ width: 80, textAlign: 'center' }} ariaLabel="Folder mark" />
        </FormRow>
      </Group>
      <SectionFooter style={{ marginBottom: 18 }}>The Excel log books are read with “SM” and “SM Half”; this changes how the mark is shown and explained.</SectionFooter>

      <SectionHeader>Overtime</SectionHeader>
      <Group style={{ marginBottom: 18 }}>
        <FormRow first label="Starts before">
          <SelectField value={String(d.overtime.beforeHour)} onChange={v => set({ overtime: { ...d.overtime, beforeHour: +v } })} ariaLabel="Overtime if starting before" style={{ width: 110 }}>
            {hours.slice(0, 13).map(h => <option key={h} value={h}>{hourName(h)}</option>)}
          </SelectField>
        </FormRow>
        <FormRow label="Or at / after">
          <SelectField value={String(d.overtime.fromHour)} onChange={v => set({ overtime: { ...d.overtime, fromHour: +v } })} ariaLabel="Overtime if starting at or after" style={{ width: 110 }}>
            {hours.slice(12).map(h => <option key={h} value={h}>{hourName(h)}</option>)}
          </SelectField>
        </FormRow>
      </Group>

      <SectionHeader right={!ro && <PlainButton onClick={() => set({ pms: [...d.pms, { initials: '', name: '', color: COLOR_NAMES[d.pms.length % COLOR_NAMES.length] }] })} style={{ fontSize: 14 }}><Icon name="plus" size={15} weight={2.4} />Add PM</PlainButton>}>Project managers</SectionHeader>
      <Group style={{ marginBottom: 6, padding: '6px 12px' }}>
        {d.pms.map((p, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 0', flexWrap: isMobile ? 'wrap' : 'nowrap' }}>
            <TextInput value={p.initials} onChange={v => setList('pms', i, { initials: v.toUpperCase() })} readOnly={ro} placeholder="D" style={{ width: 64, textAlign: 'center' }} ariaLabel="PM initials" />
            <TextInput value={p.name} onChange={v => setList('pms', i, { name: v })} readOnly={ro} placeholder="Name (optional)" style={{ flex: 1, minWidth: 120 }} ariaLabel="PM name" />
            <ColorPick value={p.color} onChange={v => setList('pms', i, { color: v })} label="PM color" />
            {!ro && <CircleButton icon="trash" onClick={() => drop('pms', i)} ariaLabel={`Remove ${p.initials || 'PM'}`} size={30} />}
          </div>
        ))}
      </Group>
      <SectionFooter style={{ marginBottom: 18 }}>The initials written in the log book’s “Called in” column. Names show in tooltips and the glossary.</SectionFooter>

      <SectionHeader right={!ro && <PlainButton onClick={() => set({ foremen: [...d.foremen, { name: '', color: FOREMAN_COLOR_NAMES[d.foremen.length % FOREMAN_COLOR_NAMES.length] }] })} style={{ fontSize: 14 }}><Icon name="plus" size={15} weight={2.4} />Add foreman</PlainButton>}>Foremen</SectionHeader>
      <Group style={{ marginBottom: 6, padding: '6px 12px' }}>
        {d.foremen.map((f, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 0' }}>
            <TextInput value={f.name} onChange={v => setList('foremen', i, { name: v })} readOnly={ro} placeholder="Name as written on the roster" style={{ flex: 1, minWidth: 100 }} ariaLabel="Foreman name" />
            <ColorPick value={f.color} onChange={v => setList('foremen', i, { color: v })} label="Foreman color" names={FOREMAN_COLOR_NAMES} />
            {!ro && <>
              <CircleButton icon="chevronLeft" onClick={() => move('foremen', i, -1)} ariaLabel="Move up" size={30} disabled={i === 0} />
              <CircleButton icon="chevronRight" onClick={() => move('foremen', i, 1)} ariaLabel="Move down" size={30} disabled={i === d.foremen.length - 1} />
              <CircleButton icon="trash" onClick={() => drop('foremen', i)} ariaLabel={`Remove ${f.name || 'foreman'}`} size={30} />
            </>}
          </div>
        ))}
      </Group>
      <SectionFooter style={{ marginBottom: 18 }}>Sets each foreman’s color. Blue and green aren’t offered because journeymen are always blue and apprentices green. Foremen are still found on the roster by their bold name; anyone not listed here gets a color automatically.</SectionFooter>

      {err && <div role="alert" style={{ color: SYS.red, fontSize: 14, marginBottom: 10 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginBottom: 8 }}>
        <GrayButton onClick={onClose} disabled={busy}>{ro ? 'Close' : 'Cancel'}</GrayButton>
        {!ro && <FilledButton onClick={save} disabled={busy}>{busy ? <><Spinner size={14} color="#fff" />Saving…</> : 'Save for everyone'}</FilledButton>}
      </div>
      {!ro && <SectionFooter style={{ marginBottom: 6 }}>The current file is copied to Site Data/Snapshots before saving.</SectionFooter>}
    </Sheet>
  );
}
