// ── Search from a date forward ───────────────────────────────
// Typing in the Schedule search shows every matching job from the day
// being viewed onward — no need to pick a month first. Past dates are
// only searched when asked ("Search the past too"), a few weeks at a time.
import { useEffect, useMemo, useState } from 'react';
import { SYS, todayIso } from './scheduleUtils.js';
import { searchWeeks, forwardMatches } from './searchHelpers.js';
import { A, Icon, Capsule, Group, SectionHeader, SectionFooter, TintedButton, PlainButton, Spinner } from './ui/apple.jsx';
import { MonthJobRow } from './MonthSearch.jsx';

const AHEAD_STEP = 8; // weeks loaded ahead at a time
const PAST_STEP = 8;  // weeks loaded back each time "past" is widened
const LONG_DAY = ds => new Date(ds + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
export default function ForwardSearch({ weeksCache, weekStatus, requestWeek, mode, fromDate, query, onOpenDay }) {
  const q = (query || '').trim();
  const [ahead, setAhead] = useState(AHEAD_STEP);
  const [back, setBack] = useState(0);
  // A new search starts forward-only again
  useEffect(() => { setBack(0); setAhead(AHEAD_STEP); }, [fromDate]);

  const weeks = useMemo(() => searchWeeks(fromDate, ahead, back), [fromDate, ahead, back]);
  useEffect(() => {
    if (mode !== 'live') return;
    weeks.forEach(k => requestWeek(k, { once: true }));
  }, [weeks.join('|'), mode]); // eslint-disable-line
  const loading = weeks.filter(k => weekStatus?.[k] === 'loading').length;

  const groups = useMemo(() => forwardMatches(weeksCache, weeks, fromDate, q, back > 0), [weeksCache, weeks, fromDate, q, back]);
  const past = groups.filter(g => g.past);
  const upcoming = groups.filter(g => !g.past);
  const count = gs => gs.reduce((s, g) => s + g.entries.length, 0);
  const lastWeek = weeks[weeks.length - 1];
  const throughLabel = new Date(lastWeek + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const firstLoaded = new Date(weeks[0] + 'T12:00:00'); firstLoaded.setDate(firstLoaded.getDate() - 6);
  const sinceLabel = firstLoaded.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const fromLabel = fromDate === todayIso() ? 'today' : new Date(fromDate + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const today = todayIso();

  const section = g => (
    <section key={g.date} style={{ marginBottom: 20 }}>
      <SectionHeader right={<PlainButton onClick={() => onOpenDay({ date: g.date, day: g.day })} style={{ fontSize: 13, padding: 0 }}>Open day</PlainButton>}>
        {LONG_DAY(g.date)}
        {g.date === today && <Capsule color={SYS.red} size={10} style={{ marginLeft: 8 }}>Today</Capsule>}
        <span className="tnum" style={{ color: A.label3, fontWeight: 400, marginLeft: 8 }}>{g.entries.length} {g.entries.length === 1 ? 'job' : 'jobs'}</span>
      </SectionHeader>
      <Group>{g.entries.map((e, i) => <MonthJobRow key={`${e.job.num}-${i}`} entry={e} first={i === 0} q={q} onOpenDay={onOpenDay} />)}</Group>
    </section>
  );

  return (
    <div>
      <div className="tnum" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 13, color: A.label2, marginBottom: 16 }}>
        <span>
          <b style={{ color: A.label }}>{count(upcoming)}</b> {count(upcoming) === 1 ? 'job' : 'jobs'} from {fromLabel} through {throughLabel}
          {back > 0 && <> · <b style={{ color: A.label }}>{count(past)}</b> earlier, back to {sinceLabel}</>}
        </span>
        {loading > 0 && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Spinner size={13} />Loading {loading} {loading === 1 ? 'week' : 'weeks'}…</span>}
      </div>

      {upcoming.length === 0 && !loading && (
        <Group style={{ padding: '36px 20px', textAlign: 'center', marginBottom: 20 }}>
          <div style={{ color: A.label3, display: 'flex', justifyContent: 'center', marginBottom: 10 }}><Icon name="search" size={30} weight={1.6} /></div>
          <div style={{ fontSize: 17, fontWeight: 600 }}>Nothing coming up for “{q}”</div>
          <div style={{ fontSize: 14, color: A.label2, marginTop: 4 }}>No match from {fromLabel} through {throughLabel}.</div>
        </Group>
      )}
      {upcoming.map(section)}

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '4px 0 20px' }}>
        <TintedButton onClick={() => setAhead(a => a + AHEAD_STEP)}><Icon name="chevronRight" size={15} weight={2.2} />Look further ahead</TintedButton>
        <TintedButton onClick={() => setBack(b => b + PAST_STEP)} color={SYS.indigo}>
          <Icon name="clock" size={15} weight={2.2} />{back ? 'Search further back' : 'Search the past too?'}
        </TintedButton>
      </div>

      {back > 0 && (
        <>
          <SectionHeader style={{ marginTop: 8 }}>Earlier — before {fromLabel}</SectionHeader>
          {past.length === 0 && !loading && <SectionFooter style={{ paddingTop: 0 }}>No earlier matches back to {sinceLabel}.</SectionFooter>}
          {[...past].reverse().map(section)}
        </>
      )}
    </div>
  );
}
