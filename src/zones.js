// Floor plan and zone grid. Metres; coordinate origin = south-west corner of the bounding box, x east, y north.
// Zone names do not follow the coordinate origin: A1 is at the entrance (see zoneGrid).
// Code = row letter (A at the south wall, growing north) + number within the row, counted from the
// zone of that row nearest the entrance side (entrance in the south-west, so A1 at the west end of the south wall, numbers grow eastward).
// Outline from the user's approximate CAD drawing "sklad cca blue print.dxf" (24. 11. 2026, 2nd version), rounded to cm:
// 47.63 × 44.10 m, cut-out 5.59 × 22.07 m in the south-west corner.
export const GARAGE = Object.freeze({
  name: 'Garáž',
  planId: 'dxf-2026-11-24c',
  outline: Object.freeze([[5.59,0],[47.63,0],[47.63,44.1],[0,44.1],[0,22.07],[5.59,22.07]].map(p => Object.freeze(p))),
  // Interior elements from the same drawing (interior walls about 1 m thick, confirmed by the user 24. 11. 2026).
  // Gaps between them (x 24.69–28.61 at y 20, y 8.68–11.18 at x 33) are passages. Grid lines run along long ones where possible.
  obstacles: Object.freeze([
    [[15.59,21.11],[16.53,21.11],[16.53,44.06],[15.59,44.06]],
    [[16.53,20.12],[24.69,20.12],[24.69,21.11],[16.53,21.11]],
    [[28.61,19.99],[32.68,19.99],[32.68,21.11],[28.61,21.11]],
    [[32.68,11.18],[33.78,11.18],[33.78,34.88],[32.68,34.88]],
    [[32.68,0.05],[33.69,0.05],[33.69,8.68],[32.68,8.68]],
  ].map(o => Object.freeze(o.map(p => Object.freeze(p))))),
  // Warehouse entrance (user, 24. 11. 2026): south wall, left part, on the boundary between A1 and A2 (5 m grid).
  entrance: Object.freeze([10.83, 0]),
});
export const DEFAULT_CELL = 5;
export const CELL_OPTIONS = [3, 4, 5, 6, 8, 10];
const PREFIX = 'EANSCAN:ZONA:';
const cm = v => Math.round(v * 100) / 100;

export function bounds(outline) {
  const xs = outline.map(p => p[0]), ys = outline.map(p => p[1]);
  return {minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys)};
}
export function insideOutline(x, y, outline) {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, yi] = outline[i], [xj, yj] = outline[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function columnName(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name;
  return name;
}
export function validCell(cell) { return CELL_OPTIONS.includes(cell); }

// Grid lines follow the building: every wall corner (and the centre line of each long interior element)
// is a grid line, and each span between them is split into equal parts as close to `cell` metres as possible.
// So no zone sticks out through a wall and there are no thin slivers. Rows start at the south wall,
// numbers within a row start at the wall on the entrance side (west or east). A cell is a zone when its centre lies inside the outline.
// Wall corners win over interior elements: an interior line is used only when it is at least cell/2 from every kept line.
function edges(lo, hi, walls, inner, cell) {
  const kept = [lo, hi], fits = v => kept.every(k => Math.abs(v - k) >= cell / 2);
  for (const list of [walls, inner]) for (const v of [...new Set(list.map(cm))].sort((p, q) => p - q)) if (fits(v)) kept.push(v);
  kept.sort((p, q) => p - q);
  const out = [lo];
  for (let i = 1; i < kept.length; i++) {
    const a = kept[i - 1], b = kept[i], n = Math.max(1, Math.round((b - a) / cell));
    for (let k = 1; k <= n; k++) out.push(cm(a + (b - a) * k / n));
  }
  return out;
}
export function zoneGrid(outline = GARAGE.outline, cell = DEFAULT_CELL, entrance = GARAGE.entrance, obstacles = GARAGE.obstacles) {
  if (!validCell(cell)) throw RangeError('Nepodporovaná velikost zóny: ' + cell);
  const b = bounds(outline), xi = [], yi = [];
  for (const o of obstacles) { const ob = bounds(o); if (ob.maxY - ob.minY >= ob.maxX - ob.minX) xi.push((ob.minX + ob.maxX) / 2); else yi.push((ob.minY + ob.maxY) / 2); }
  const xEdges = edges(b.minX, b.maxX, outline.map(p => p[0]), xi, cell), yEdges = edges(b.minY, b.maxY, outline.map(p => p[1]), yi, cell);
  const cols = xEdges.length - 1, rows = yEdges.length - 1, zones = [];
  const fromWest = entrance[0] < (b.minX + b.maxX) / 2, order = [...Array(cols).keys()];
  if (!fromWest) order.reverse();
  for (let row = 0; row < rows; row++) for (let i = 0, number = 0; i < cols; i++) {
    const col = order[i], x0 = xEdges[col], x1 = xEdges[col + 1], y0 = yEdges[row], y1 = yEdges[row + 1];
    if (insideOutline((x0 + x1) / 2, (y0 + y1) / 2, outline))
      zones.push({code: columnName(row) + ++number, col, row, x0, y0, x1, y1, cx: cm((x0 + x1) / 2), cy: cm((y0 + y1) / 2)});
  }
  return {cell, cols, rows, ...b, xEdges, yEdges, entrance, zones, byCode: new Map(zones.map(z => [z.code, z])), byCell: new Map(zones.map(z => [z.col + ',' + z.row, z]))};
}
const span = (list, v) => { let i = 0; while (i < list.length - 2 && v >= list[i + 1]) i++; return i; };
export function zoneAt(grid, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < grid.minX || x > grid.maxX || y < grid.minY || y > grid.maxY) return null;
  return grid.byCell.get(span(grid.xEdges, x) + ',' + span(grid.yEdges, y))?.code ?? null;
}
export function zonePayload(cell, code) { return PREFIX + cell + ':' + code; }
export function parseZonePayload(text) {
  const match = typeof text === 'string' && text.match(/^EANSCAN:ZONA:(\d{1,2}):([A-Z]{1,2}[1-9]\d{0,2})$/);
  return match ? {cell: Number(match[1]), code: match[2]} : null;
}
// Where to print a zone's code: the centre of the largest part of the zone not covered by an interior strip
// (a wall crossing a zone would otherwise run through its label). Display only; scans keep cx/cy.
function freeMid(lo, hi, covers) {
  let best = [lo, hi], start = lo, len = -1;
  for (const [a, b] of [...covers, [hi, hi]].sort((p, q) => p[0] - q[0])) {
    if (a - start > len) { len = a - start; best = [start, a]; }
    start = Math.max(start, b);
  }
  return (best[0] + best[1]) / 2;
}
export function labelPoint(zone, obstacles = GARAGE.obstacles) {
  const boxes = obstacles.map(bounds).filter(o => o.minX < zone.x1 && o.maxX > zone.x0 && o.minY < zone.y1 && o.maxY > zone.y0);
  const across = o => (o.maxX - o.minX) >= (o.maxY - o.minY);
  return {
    x: cm(freeMid(zone.x0, zone.x1, boxes.filter(o => !across(o)).map(o => [Math.max(o.minX, zone.x0), Math.min(o.maxX, zone.x1)]))),
    y: cm(freeMid(zone.y0, zone.y1, boxes.filter(across).map(o => [Math.max(o.minY, zone.y0), Math.min(o.maxY, zone.y1)]))),
  };
}
// Static floor-plan drawing for printed sheets (string, no DOM). Labels are generated codes only.
export function planSvg(grid, outline = GARAGE.outline, {highlight = null, codes = true, obstacles = GARAGE.obstacles, hiFill = '#111', hiText = '#555'} = {}) {
  const hi = new Set(highlight == null ? [] : typeof highlight === 'string' ? [highlight] : highlight);
  const pad = 3, w = grid.maxX - grid.minX + 2 * pad, h = grid.maxY - grid.minY + 2 * pad;
  const X = x => (x - grid.minX + pad).toFixed(2), Y = y => (grid.maxY - y + pad).toFixed(2);
  const cells = grid.zones.map(z => { const l = labelPoint(z, obstacles); return `<rect x="${X(z.x0)}" y="${Y(z.y1)}" width="${(z.x1 - z.x0).toFixed(2)}" height="${(z.y1 - z.y0).toFixed(2)}" fill="${hi.has(z.code) ? hiFill : 'none'}" stroke="#999" stroke-width=".15"/>` +
    (codes ? `<text x="${X(l.x)}" y="${(+Y(l.y) + grid.cell * .14).toFixed(2)}" font-size="${(grid.cell * .38).toFixed(2)}" text-anchor="middle" font-family="sans-serif" fill="${hi.has(z.code) ? hiText : '#555'}"${hi.has(z.code) ? ' font-weight="700"' : ''}>${z.code}</text>` : ''); }).join('');
  const shape = `<polygon points="${outline.map(([x, y]) => X(x) + ',' + Y(y)).join(' ')}" fill="none" stroke="#000" stroke-width=".3"/>`;
  const inner = obstacles.map(o => `<polygon points="${o.map(([x, y]) => X(x) + ',' + Y(y)).join(' ')}" fill="#444" stroke="#000" stroke-width=".15"/>`).join('');
  const north = `<text x="${(w - 1).toFixed(2)}" y="2.4" font-size="2" text-anchor="end" font-family="sans-serif">↑ sever</text>`;
  const [ex] = grid.entrance;
  const door = `<text x="${X(ex)}" y="${(h - .4).toFixed(2)}" font-size="2" font-weight="700" text-anchor="middle" font-family="sans-serif">▲ VCHOD</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w.toFixed(2)} ${h.toFixed(2)}">${cells}${inner}${shape}${north}${door}</svg>`;
}
