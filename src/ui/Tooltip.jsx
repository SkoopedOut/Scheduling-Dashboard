// ── Tooltips ─────────────────────────────────────────────────
// One floating tooltip for the whole app. Any element with a `data-tip`
// (or a plain `title`, which is upgraded on first use so the browser's own
// tooltip doesn't show as well) gets a styled tip:
//   • mouse: hover for a moment
//   • keyboard: tab to it
//   • touch: press and hold (a quick tap still does what it always did)
// Elements marked `data-tip-tap` (the small ⓘ help dots) show their tip on
// a plain tap too, since explaining is all they do.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { A } from './apple.jsx';

const HOVER_DELAY = 300;
const HOLD_DELAY = 420;
const TOUCH_LINGER = 3200;

function tipTarget(node) {
  const el = node?.closest?.('[data-tip],[title]');
  if (!el || el.closest('[data-no-tip]')) return null;
  // SVG <title> children are accessibility labels, not tooltips
  if (el instanceof SVGElement && !el.hasAttribute('data-tip')) return null;
  if (el.hasAttribute('title')) {
    const t = el.getAttribute('title');
    el.removeAttribute('title');
    if (t && !el.hasAttribute('data-tip')) el.setAttribute('data-tip', t);
  }
  return el.getAttribute('data-tip') ? el : null;
}

export function TipLayer() {
  const [tip, setTip] = useState(null); // { text, rect }
  const timers = useRef({});
  useEffect(() => {
    const T = timers.current;
    let held = false;
    const clear = k => { clearTimeout(T[k]); T[k] = null; };
    const show = el => setTip({ text: el.getAttribute('data-tip'), rect: el.getBoundingClientRect() });
    const hide = () => { clear('show'); clear('linger'); setTip(null); };

    const onOver = e => {
      if (e.pointerType === 'touch') return;
      const el = tipTarget(e.target);
      clear('show');
      if (!el) { setTip(null); return; }
      T.show = setTimeout(() => show(el), HOVER_DELAY);
    };
    const onOut = e => { if (e.pointerType !== 'touch' && !e.relatedTarget) hide(); };
    const onFocus = e => {
      const el = tipTarget(e.target);
      if (el && e.target.matches?.(':focus-visible')) show(el);
    };
    const onDown = e => {
      if (e.pointerType !== 'touch') { hide(); return; }
      held = false;
      clear('hold');
      const el = tipTarget(e.target);
      if (!el) { hide(); return; }
      T.hold = setTimeout(() => { held = true; show(el); navigator.vibrate?.(8); }, HOLD_DELAY);
    };
    const onUp = () => {
      clear('hold');
      if (held) { clear('linger'); T.linger = setTimeout(hide, TOUCH_LINGER); }
    };
    const onClick = e => {
      if (held) { e.preventDefault(); e.stopPropagation(); held = false; return; }
      const el = e.target.closest?.('[data-tip-tap]');
      if (el && tipTarget(el)) {
        e.preventDefault();
        show(el);
        clear('linger'); T.linger = setTimeout(hide, TOUCH_LINGER);
      }
    };
    const onMenu = e => { if (held || T.hold) e.preventDefault(); };
    const onKey = e => { if (e.key === 'Escape') hide(); };
    const opts = { capture: true };
    const add = (t, n, f, o = opts) => t.addEventListener(n, f, o);
    add(document, 'pointerover', onOver);
    add(document, 'pointerout', onOut);
    add(document, 'focusin', onFocus);
    add(document, 'focusout', hide);
    add(document, 'pointerdown', onDown);
    add(document, 'pointerup', onUp);
    add(document, 'pointercancel', () => { clear('hold'); held = false; });
    add(document, 'click', onClick);
    add(document, 'contextmenu', onMenu);
    add(window, 'scroll', hide, { capture: true, passive: true });
    add(window, 'keydown', onKey);
    return () => {
      Object.keys(T).forEach(clear);
      document.removeEventListener('pointerover', onOver, opts);
      document.removeEventListener('pointerout', onOut, opts);
      document.removeEventListener('focusin', onFocus, opts);
      document.removeEventListener('focusout', hide, opts);
      document.removeEventListener('pointerdown', onDown, opts);
      document.removeEventListener('pointerup', onUp, opts);
      document.removeEventListener('click', onClick, opts);
      document.removeEventListener('contextmenu', onMenu, opts);
      window.removeEventListener('scroll', hide, opts);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  return tip ? <TipBubble {...tip} /> : null;
}

function TipBubble({ text, rect }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: -9999, top: -9999, below: false });
  useLayoutEffect(() => {
    const b = ref.current?.getBoundingClientRect();
    if (!b) return;
    const vw = window.innerWidth, gap = 8;
    const below = rect.top - b.height - gap < 8;
    const top = below ? rect.bottom + gap : rect.top - b.height - gap;
    const left = Math.min(vw - b.width - 8, Math.max(8, rect.left + rect.width / 2 - b.width / 2));
    setPos({ left, top, below });
  }, [text, rect]);
  return (
    <div ref={ref} role="tooltip" className="ap-tip" style={{
      position: 'fixed', left: pos.left, top: pos.top, zIndex: 2000, maxWidth: 280, pointerEvents: 'none',
      padding: '7px 10px', borderRadius: 10, fontSize: 12.5, lineHeight: 1.4, fontWeight: 500,
      background: 'var(--tip-bg)', color: 'var(--tip-fg)', boxShadow: '0 6px 24px rgba(0,0,0,.28), 0 0 0 0.5px rgba(255,255,255,.08)',
      whiteSpace: 'pre-line',
    }}>{text}</div>
  );
}

// Small ⓘ next to a label: hover, focus or tap it to read what the label means.
export function HelpDot({ tip, size = 13, style }) {
  return (
    <span role="button" tabIndex={0} aria-label={tip} data-tip={tip} data-tip-tap="" className="ap-helpdot" style={{
      display: 'inline-flex', verticalAlign: 'middle', marginLeft: 4, color: A.label3, cursor: 'help', borderRadius: 999, ...style,
    }}>
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" aria-hidden>
        <circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5" /><circle cx="12" cy="7.8" r=".8" fill="currentColor" />
      </svg>
    </span>
  );
}

export const TIP_CSS = `
  :root { --tip-bg: rgba(28,28,32,.96); --tip-fg: #fff; }
  html[data-theme="light"] { --tip-bg: rgba(20,22,28,.94); }
  .ap-tip { animation: apTipIn .12s ease-out; }
  @keyframes apTipIn { from { opacity: 0; transform: translateY(2px); } to { opacity: 1; transform: none; } }
  [data-tip] { -webkit-touch-callout: none; }
  .ap-helpdot:hover, .ap-helpdot:focus-visible { color: var(--sys-blue); outline: none; }
`;
