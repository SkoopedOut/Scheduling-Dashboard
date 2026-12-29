// ============================================================
// Updating a backup log book that someone has open
//
// SharePoint refuses to replace a file that is open in Excel. Graph's
// workbook API edits cells inside it instead, so this compares the log
// book we would have written with what's there now and sends only the
// differences.
//
// The workbook API has no strikethrough, so a job cancelled (or a name
// crossed out) while the file is open shows in red, and the job name
// gets "CANCELLED: ". The next full write puts the strikethrough back.
// ============================================================
import ExcelJS from 'exceljs';

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
const RED = 'FFFF0000';
const MAX_COL = 27; // AA

const colName = c => (c > 26 ? colName(Math.floor((c - 1) / 26)) : '') + String.fromCharCode(65 + ((c - 1) % 26));
// ExcelJS drops a width of 9, its default
const widthOf = (ws, c) => ws.getColumn(c).width ?? 9;
// Column width in characters -> points, which the workbook API takes
const points = w => Math.floor(w * 7 + 5) * 0.75;
const isFollower = cell => cell.isMerged && cell.master.address !== cell.address;
const hex = argb => `#${String(argb).slice(-6)}`;

function plain(v) {
  if (v == null) return '';
  if (v instanceof Date) return v.getTime() / 86400000 + 25569; // Excel day number
  if (typeof v === 'object') return v.richText ? v.richText.map(r => r.text).join('') : String(v.result ?? v.text ?? '');
  return v;
}

function look(cell) {
  const f = cell.font || {}, a = cell.alignment || {};
  return {
    bold: !!f.bold,
    strike: !!f.strike,
    color: f.color?.argb || 'FF000000',
    fill: cell.fill?.type === 'pattern' && cell.fill.pattern === 'solid' ? cell.fill.fgColor?.argb || null : null,
    align: `${a.horizontal || ''}|${a.vertical || ''}|${a.wrapText ? 1 : 0}`,
  };
}

// Group neighbouring changed cells of a row into one call
function runs(cells) {
  const out = [];
  for (const c of cells) {
    const last = out[out.length - 1];
    if (last && last.row === c.row && last.end === c.col - 1) { last.end = c.col; last.values.push(c.value); }
    else out.push({ row: c.row, start: c.col, end: c.col, values: [c.value] });
  }
  return out;
}

// Calls that turn one sheet into another. `before` is the downloaded file
// (for formatting), `values` the live cell values, `after` what we want.
export function sheetOps(before, values, after) {
  const ops = { unmerge: [], write: [], merge: [], style: [] };
  // A file written with an older layout needs its columns resized
  for (let c = 1; before && c <= MAX_COL; c++) {
    const w = widthOf(after, c);
    if (Math.abs(w - widthOf(before, c)) > 1) ops.style.push({ method: 'PATCH', address: `${colName(c)}1`, action: '/format', body: { columnWidth: points(w) } });
  }
  const oldMerges = new Set(before?.model.merges || []), newMerges = new Set(after.model.merges || []);
  for (const m of oldMerges) if (!newMerges.has(m)) ops.unmerge.push({ method: 'POST', address: m, action: '/unmerge' });
  for (const m of newMerges) if (!oldMerges.has(m)) ops.merge.push({ method: 'POST', address: m, action: '/merge', body: { across: false } });

  const rows = Math.max(after.rowCount, before?.rowCount || 0, values.length);
  const changed = [], changedRows = new Set();
  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= MAX_COL; c++) {
      const address = `${colName(c)}${r}`;
      const next = after.getCell(r, c), prev = before?.getCell(r, c);
      const want = isFollower(next) ? '' : plain(next.value);
      const a = look(next), b = prev ? look(prev) : look({});
      // Newly struck: mark it the only way the workbook API can
      const marked = a.strike && !b.strike;
      const value = marked && c === 2 && want !== '' ? `CANCELLED: ${want}` : want;
      const rewritten = String(value) !== String(values[r - 1]?.[c - 1] ?? '');
      if (rewritten) { changed.push({ row: r, col: c, value }); changedRows.add(r); }

      // Each format change is a call of its own, and Excel re-saves styles in
      // its own way, so only touch cells whose content actually changed.
      if (isFollower(next)) continue; // merged cells take the first cell's format
      const unstruck = b.strike && !a.strike; // formats have to be cleared to remove it
      const restyle = unstruck || marked || (value !== '' && (rewritten || a.bold !== b.bold));
      const patch = (action, body) => ops.style.push({ method: 'PATCH', address, action, body });
      if (unstruck) ops.style.push({ method: 'POST', address, action: '/clear', body: { applyTo: 'Formats' } });
      if (restyle) {
        const font = {};
        if (unstruck || a.bold !== b.bold) font.bold = a.bold;
        const color = marked ? RED : a.color;
        if (unstruck || color !== b.color) font.color = hex(color);
        if (Object.keys(font).length) patch('/format/font', font);
        if ((unstruck || a.align !== b.align) && a.align !== '||0') {
          const [h, v, wrap] = a.align.split('|');
          const cap = t => (t === 'middle' ? 'Center' : t[0].toUpperCase() + t.slice(1));
          patch('/format', { ...(h && { horizontalAlignment: cap(h) }), ...(v && { verticalAlignment: cap(v) }), wrapText: wrap === '1' });
        }
      }
      // The only fill is the job number's colour (green once costed)
      if (c === 1 && (a.fill !== b.fill || (unstruck && a.fill))) {
        if (a.fill) patch('/format/fill', { color: hex(a.fill) });
        else ops.style.push({ method: 'POST', address, action: '/format/fill/clear' });
      }
    }
    const height = after.getRow(r).height;
    // Only grow rows that got new text; Excel rounds the heights it saves
    if (height && changedRows.has(r) && Math.abs(height - (before?.getRow(r).height || 15)) > 1) ops.style.push({ method: 'PATCH', address: `A${r}`, action: '/format', body: { rowHeight: height } });
  }
  ops.write = runs(changed).map(run => ({
    method: 'PATCH', action: '', address: `${colName(run.start)}${run.row}:${colName(run.end)}${run.row}`,
    body: { values: [run.values] },
  }));
  return [...ops.unmerge, ...ops.write, ...ops.merge, ...ops.style];
}

async function load(buf) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  return wb;
}

// Edit the open file `itemId` so it matches the workbook in `buf`
export async function updateOpenWorkbook(token, driveId, itemId, buf) {
  const item = `${GRAPH_BASE}/drives/${driveId}/items/${itemId}`;
  let session = null;
  const call = async (method, url, body) => {
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }), ...(session && { 'workbook-session-id': session }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    if (!res.ok) throw new Error(`the file is open in Excel and couldn’t be edited there (${res.status})`);
    return res.status === 204 ? null : res.json().catch(() => null);
  };

  const download = await fetch(`${item}/content?_cb=${Date.now()}`, { headers: { Authorization: `Bearer ${token}`, 'If-None-Match': '' } });
  if (!download.ok) throw new Error(`couldn’t read the open file (${download.status})`);
  const [before, after] = await Promise.all([load(await download.arrayBuffer()), load(buf)]);

  session = (await call('POST', `${item}/workbook/createSession`, { persistChanges: true })).id;
  try {
    for (const ws of after.worksheets) {
      const sheet = `${item}/workbook/worksheets/${encodeURIComponent(ws.name)}`;
      const old = before.getWorksheet(ws.name);
      if (!old) await call('POST', `${item}/workbook/worksheets/add`, { name: ws.name });
      const rows = Math.max(ws.rowCount, old?.rowCount || 0, 1);
      const { values } = await call('GET', `${sheet}/range(address='A1:AA${rows}')?$select=values`);
      for (const op of sheetOps(old, values, ws)) await call(op.method, `${sheet}/range(address='${op.address}')${op.action}`, op.body);
    }
  } finally {
    await call('POST', `${item}/workbook/closeSession`, {}).catch(() => { /* expires by itself */ });
  }
}
