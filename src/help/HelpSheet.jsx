// ── Help & glossary ──────────────────────────────────────────
// Opened from the ? button in the header (and the footer link). Explains
// every badge, code and number in plain words, lists the sections and the
// keyboard shortcuts, and can replay the first-run tour.
import { useMemo, useState } from 'react';
import { A, Icon, Sheet, SearchField, PMBadge, QualBadge, FolderIcon, Capsule, TintedButton, Group, SectionHeader, Separator } from '../ui/apple.jsx';
import { SYS } from '../scheduleUtils.js';
import { SITE, overtimeText } from '../siteConfig.js';

const pmNames = () => SITE.pms.map(p => p.name ? `${p.initials} = ${p.name}` : p.initials).join(', ');

// Each entry: what you see, its name, and what it means. `k` holds extra
// words people might search for.
function glossary() {
  const F = SITE.folderOwner;
  return [
    { group: 'Badges & codes', items: [
      { see: <span style={{ display: 'flex', gap: 4 }}>{SITE.pms.slice(0, 3).map(p => <PMBadge key={p.initials} initials={p.initials} size="sm" />)}</span>,
        name: 'PM initials', what: `The project manager who called the job in (the log book’s “Called in” column): ${pmNames()}. The colored bar on the left of each job matches.`, k: 'project manager called in' },
      { see: <span style={{ display: 'flex' }}><QualBadge code="T" /><QualBadge code="V" /></span>,
        name: 'T and V', what: 'Can drive the truck (T) or the van (V). Shown after a name on the roster.', k: 'driver qualification license' },
      { see: <QualBadge code="A" />, name: 'A', what: 'Apprentice.', k: 'apprentice role' },
      { see: <span style={{ color: SYS.purple, display: 'flex', alignItems: 'center', gap: 4, fontSize: 13 }}><Icon name="truck" size={14} />Mike</span>,
        name: 'Driving today', what: 'Written “Name-T” in the crew. Drivers are listed on their own line and not counted in Men.', k: '-t driver truck' },
      { see: <FolderIcon val="y" />, name: 'Folder needed', what: `A job folder still has to be made (“y” in the folder column).`, k: 'job folder y' },
      { see: <span style={{ display: 'flex', gap: 4 }}><FolderIcon val="sm" /><FolderIcon val="sm-half" /></span>,
        name: `${F.initials} / ${F.initials} ½`, what: `${F.name} has made the job folder, or made part of it.`, k: 'folder done stephanie sm half' },
      { see: <Capsule color={SYS.yellow}>OT</Capsule>, name: 'Overtime', what: `Starts before ${overtimeText().before}, or at ${overtimeText().from} or later.`, k: 'ot overtime early late' },
      { see: <Capsule color={SYS.green}>New</Capsule>, name: 'New', what: 'This job number wasn’t on the day before, so it may need a new Teams chat.', k: 'new job' },
      { see: <span style={{ display: 'flex', gap: 4 }}><Capsule color={SYS.blue}>Mike</Capsule><Capsule color={SYS.green}>Sam</Capsule></span>, name: 'Crew colors', what: 'Foremen use the color set in Company settings. Journeymen are always blue and apprentices (marked A on the roster) are always green.', k: 'color journeyman apprentice foreman blue green' },
      { see: <span style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: 13 }}><Icon name="arrowRight" size={12} weight={2.6} color={SYS.green} />Name</span>,
        name: 'Moved', what: 'This person was on a different job the day before.', k: 'moved arrow crew change' },
      { see: <span style={{ color: SYS.cyan, fontWeight: 700, fontSize: 13 }}>×2</span>, name: 'Double-booked', what: 'On two jobs in the same time slot. Tap it to highlight both jobs.', k: 'x2 conflict twice' },
      { see: <Capsule color={SYS.green}>Job costed</Capsule>, name: 'Job costed', what: 'The job is finished and costed.', k: 'costed done' },
      { see: <Capsule color={SYS.red}>Cancelled</Capsule>, name: 'Cancelled', what: 'Struck through in the log book. Left out of totals and warnings.', k: 'cancelled strike' },
      { see: <Capsule color={SYS.red}>OUT</Capsule>, name: 'Out', what: 'Unavailable that day: vacation, injured, or crossed out on the roster.', k: 'out vacation injured unavailable' },
      { see: <span style={{ color: SYS.orange, fontWeight: 600, fontSize: 13 }}>Unassigned</span>, name: 'Unassigned', what: 'On the roster but not under any foreman or pool.', k: 'unassigned roster' },
    ]},
    { group: 'Numbers', items: [
      { see: <b className="tnum">10</b>, name: 'Jobs', what: 'Jobs on the selected day, not counting cancelled ones.', k: 'jobs total' },
      { see: <b className="tnum">28</b>, name: 'Men', what: 'Crew from the log book’s “# of men” column. Drivers are counted apart.', k: 'men headcount crew' },
      { see: <b className="tnum">9</b>, name: 'Trucks', what: 'Jobs that have a truck written in.', k: 'trucks hub' },
      { see: <Icon name="warning" size={16} color={SYS.orange} />, name: 'Headcount doesn’t match', what: 'The “# of men” number and the names written in the crew disagree. Worth a second look.', k: 'mismatch headcount warning' },
    ]},
  ];
}

const SECTIONS = [
  ['listBullet', 'Schedule', 'One day’s jobs. Search looks ahead from that day; switch to Month search to find anything in a month.'],
  ['calendar', 'Calendar', 'Week shows seven days side by side. Month shows totals per day; tap a day to open it.'],
  ['person2', 'Crew', 'Roster shows who is under each foreman this week, or a whole month by foreman, journeyman, apprentice or PM. Profiles keeps real names, phones and Teams emails.'],
  ['clock', 'Changes (top right)', 'What changed in the log book while the page was open.'],
  ['paperplane', 'Send', 'Builds the Teams message for each job and can send it.'],
  ['tv', 'TV mode', 'Full screen for the office TV. Bookmark the page with #tv at the end to open straight into it.'],
];

const SHORTCUTS = [['/', 'Search'], ['Ctrl K', 'Search'], ['Esc', 'Clear search or close a panel'], ['Swipe', 'Next or previous day (phone)']];

export default function HelpSheet({ open, onClose, isMobile, onTour, onSettings }) {
  const [q, setQ] = useState('');
  const groups = useMemo(glossary, []);
  const needle = q.trim().toLowerCase();
  const match = it => !needle || `${it.name} ${it.what} ${it.k || ''}`.toLowerCase().includes(needle);
  const filtered = groups.map(g => ({ ...g, items: g.items.filter(match) })).filter(g => g.items.length);
  return (
    <Sheet open={open} onClose={onClose} isMobile={isMobile} title="Help" subtitle="What everything means" width={620}>
      <Group style={{ padding: 14, display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <span style={{ width: 36, height: 36, borderRadius: 10, background: SYS.blue, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Icon name="sparkle" size={20} weight={2} />
        </span>
        <div style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: 1.4 }}>
          <div style={{ fontWeight: 600 }}>New here?</div>
          <div style={{ color: A.label2 }}>{isMobile ? 'Press and hold' : 'Hover over'} any badge or code to see what it means.</div>
        </div>
        <TintedButton onClick={() => { onClose(); onTour(); }}>Take the tour</TintedButton>
      </Group>

      <div style={{ marginBottom: 14 }}>
        <SearchField value={q} onChange={setQ} placeholder="Look up a badge or term, e.g. OT, SM, T" ariaLabel="Search the glossary" />
      </div>

      {filtered.map(g => (
        <div key={g.group} style={{ marginBottom: 18 }}>
          <SectionHeader>{g.group}</SectionHeader>
          <Group>
            {g.items.map((it, i) => (
              <div key={it.name}>
                {i > 0 && <Separator inset={16} />}
                <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '88px 1fr' : '120px 1fr', gap: 12, padding: '11px 16px', alignItems: 'start' }}>
                  <div style={{ display: 'flex', alignItems: 'center', minHeight: 20 }}>{it.see}</div>
                  <div style={{ fontSize: 14, lineHeight: 1.4 }}>
                    <div style={{ fontWeight: 600 }}>{it.name}</div>
                    <div style={{ color: A.label2 }}>{it.what}</div>
                  </div>
                </div>
              </div>
            ))}
          </Group>
        </div>
      ))}
      {!filtered.length && <div style={{ color: A.label2, fontSize: 14, padding: '8px 4px 18px' }}>Nothing matches “{q}”.</div>}

      {!needle && <>
        <div style={{ marginBottom: 18 }}>
          <SectionHeader>Sections</SectionHeader>
          <Group>
            {SECTIONS.map(([icon, name, what], i) => (
              <div key={name}>
                {i > 0 && <Separator inset={52} />}
                <div style={{ display: 'flex', gap: 14, padding: '11px 16px', alignItems: 'flex-start' }}>
                  <span style={{ color: A.tint, marginTop: 1 }}><Icon name={icon} size={20} /></span>
                  <div style={{ fontSize: 14, lineHeight: 1.4 }}>
                    <div style={{ fontWeight: 600 }}>{name}</div>
                    <div style={{ color: A.label2 }}>{what}</div>
                  </div>
                </div>
              </div>
            ))}
          </Group>
        </div>
        <div style={{ marginBottom: 18 }}>
          <SectionHeader>Shortcuts</SectionHeader>
          <Group style={{ padding: '6px 16px' }}>
            {SHORTCUTS.map(([k, v]) => (
              <div key={k + v} style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', fontSize: 14 }}>
                <span style={{ color: A.label2 }}>{v}</span>
                <kbd style={{ fontFamily: 'inherit', fontSize: 12, fontWeight: 600, padding: '2px 8px', borderRadius: 6, background: A.fill3, color: A.label }}>{k}</kbd>
              </div>
            ))}
          </Group>
        </div>
        {onSettings && <div style={{ marginBottom: 18 }}>
          <SectionHeader>For whoever manages the dashboard</SectionHeader>
          <Group>
            <button type="button" onClick={() => { onClose(); onSettings(); }} className="ap-btn ap-press" style={{ display: 'flex', alignItems: 'center', gap: 14, width: '100%', padding: '12px 16px', background: 'none', border: 'none', color: A.label, cursor: 'pointer', textAlign: 'left', font: 'inherit' }}>
              <span style={{ color: A.tint }}><Icon name="pencil" size={20} /></span>
              <span style={{ flex: 1, fontSize: 14, lineHeight: 1.4 }}>
                <span style={{ display: 'block', fontWeight: 600 }}>Company settings</span>
                <span style={{ color: A.label2 }}>Company name, foremen, PMs, who makes job folders, overtime hours</span>
              </span>
              <Icon name="chevronRight" size={16} color={A.label3} />
            </button>
          </Group>
        </div>}
      </>}
    </Sheet>
  );
}
