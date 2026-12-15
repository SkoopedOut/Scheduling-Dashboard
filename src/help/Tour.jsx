// ── First-run tour ───────────────────────────────────────────
// A short coach-mark walkthrough shown once per browser (and any time from
// Help → Take the tour). Each step points at an element marked with
// data-tour="…"; a step whose element isn't on screen is skipped.
import { useEffect, useLayoutEffect, useState } from 'react';
import { A, Icon, FilledButton, PlainButton } from '../ui/apple.jsx';
import { SITE } from '../siteConfig.js';

export const TOUR_KEY = 'hub-tour-done';
export function tourSeen() { try { return localStorage.getItem(TOUR_KEY) === '1'; } catch { return true; } }
function markSeen() { try { localStorage.setItem(TOUR_KEY, '1'); } catch { /* private mode */ } }

function steps(isMobile) {
  return [
    { title: `Welcome to Daily Jobs`, body: `This is the ${SITE.company} schedule, read live from the log book in SharePoint. It refreshes on its own every 2 minutes. Here’s a 30-second look around.` },
    { target: 'nav', title: 'Sections', body: 'Schedule is one day’s jobs. Calendar has the week and month views. Crew has the roster, each person’s month and contact details. Send builds the Teams messages.' },
    { target: 'days', title: 'Pick a day', body: isMobile ? 'Tap a day, or swipe left and right on the list. Today has the red circle.' : 'Click a day to see its jobs. Today has the red circle. The arrows change the week.' },
    { target: 'search', title: 'Find anything', body: `Search by person, customer, address or PO number. It looks ahead from the day you’re on.${isMobile ? '' : ' Press / to jump here.'}` },
    { target: 'job', title: 'Reading a job', body: `${isMobile ? 'Press and hold' : 'Hover over'} any badge (OT, ${SITE.folderOwner.initials}, T, the PM circle) to see what it means. The colored bar shows the PM who called it in.` },
    { target: 'help', title: 'Help is always here', body: 'Open the glossary or replay this tour any time.' },
  ];
}

function visible(el) {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}
const findTarget = name => [...document.querySelectorAll(`[data-tour="${name}"]`)].find(visible) || null;

export default function Tour({ open, onClose, isMobile }) {
  const all = steps(isMobile);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  useEffect(() => { if (open) setI(0); }, [open]);

  const step = all[i];
  // Find the element, bring it into view, then measure it
  useLayoutEffect(() => {
    if (!open || !step) return;
    if (!step.target) { setRect(null); return; }
    const el = findTarget(step.target);
    if (!el) { setI(n => (n < all.length - 1 ? n + 1 : n)); return; }
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const measure = () => setRect(el.getBoundingClientRect());
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => { window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [open, i]);

  useEffect(() => {
    if (!open) return;
    const h = e => {
      if (e.key === 'Escape') finish();
      if (e.key === 'ArrowRight' || e.key === 'Enter') next();
      if (e.key === 'ArrowLeft') setI(n => Math.max(0, n - 1));
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  if (!open || !step) return null;
  function finish() { markSeen(); onClose(); }
  function next() { if (i >= all.length - 1) finish(); else setI(i + 1); }

  const pad = 6;
  const hole = rect && { left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 };
  const vw = window.innerWidth, vh = window.innerHeight;
  const cardW = Math.min(340, vw - 24);
  let card;
  if (!hole) card = { left: (vw - cardW) / 2, top: Math.max(24, vh / 2 - 120) };
  else {
    const spaceBelow = vh - (hole.top + hole.height);
    const top = spaceBelow > 210 ? hole.top + hole.height + 12 : Math.max(12, hole.top - 12 - 190);
    card = { left: Math.min(vw - cardW - 12, Math.max(12, hole.left + hole.width / 2 - cardW / 2)), top };
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={`Tour, step ${i + 1} of ${all.length}: ${step.title}`} style={{ position: 'fixed', inset: 0, zIndex: 1500 }}>
      {/* Dimmed page with a cut-out around the target */}
      {hole
        ? <div style={{ position: 'fixed', ...hole, borderRadius: 14, boxShadow: '0 0 0 9999px rgba(0,0,0,.62)', border: '2px solid var(--sys-blue)', transition: 'all .25s ease', pointerEvents: 'none' }} />
        : <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.62)' }} />}
      <div className="ap-fade glass-strong" style={{ position: 'fixed', ...card, width: cardW, borderRadius: 18, padding: '16px 16px 12px', color: A.label }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          {i === 0 && <span style={{ color: 'var(--sys-blue)' }}><Icon name="sparkle" size={18} weight={2} /></span>}
          <div style={{ fontSize: 16, fontWeight: 700, flex: 1 }}>{step.title}</div>
          <span className="tnum" style={{ fontSize: 12, color: A.label3 }}>{i + 1} of {all.length}</span>
        </div>
        <div style={{ fontSize: 14, lineHeight: 1.45, color: A.label2 }}>{step.body}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 14 }}>
          <PlainButton onClick={finish} color={A.label2} style={{ marginLeft: -8 }}>Skip</PlainButton>
          <div style={{ flex: 1, display: 'flex', gap: 5, justifyContent: 'center' }} aria-hidden>
            {all.map((_, n) => <span key={n} style={{ width: 6, height: 6, borderRadius: 3, background: n === i ? 'var(--sys-blue)' : A.fill }} />)}
          </div>
          {i > 0 && <PlainButton onClick={() => setI(i - 1)}>Back</PlainButton>}
          <FilledButton onClick={next}>{i === 0 ? 'Show me' : i === all.length - 1 ? 'Done' : 'Next'}</FilledButton>
        </div>
      </div>
    </div>
  );
}
