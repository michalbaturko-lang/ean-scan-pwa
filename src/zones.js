// Floor plan and zones. Metres; coordinate origin = south-west corner of the bounding box, x east, y north.
// Outline from the user's approximate CAD drawing "sklad cca blue print.dxf" (24. 11. 2026, 2nd version), rounded to cm:
// 47.63 × 44.10 m, cut-out 5.59 × 22.07 m in the south-west corner.
// Zones (user's sketches, 25. 11. 2026): four areas A–D bounded by the interior walls. Each area is split into cells of about
// `cell` metres, numbered as a snake along the columns from west to east: 1 at the bottom of the west-most column, then up, down, up, …. The entrance strip belongs to B (B1 at the entrance).
export const GARAGE = Object.freeze({
  name: 'Garáž',
  planId: 'nacrt-2026-11-25g',
  outline: Object.freeze([[5.59,0],[47.63,0],[47.63,44.1],[0,44.1],[0,22.07],[5.59,22.07]].map(p => Object.freeze(p))),
  // Interior elements from the same drawing (interior walls about 1 m thick, confirmed by the user 24. 11. 2026).
  // Gaps between them (x 24.69–28.61 at y 20, y 8.68–11.18 at x 33) are passages.
  obstacles: Object.freeze([
    [[15.59,21.11],[16.53,21.11],[16.53,44.06],[15.59,44.06]],
    [[16.53,20.12],[24.69,20.12],[24.69,21.11],[16.53,21.11]],
    [[28.61,19.99],[32.68,19.99],[32.68,21.11],[28.61,21.11]],
    [[32.68,11.18],[33.78,11.18],[33.78,34.88],[32.68,34.88]],
    [[32.68,0.05],[33.69,0.05],[33.69,8.68],[32.68,8.68]],
  ].map(o => Object.freeze(o.map(p => Object.freeze(p))))),
  // Areas from the sketch. Borders run along the centre lines of the interior walls (x 16.06, x 33.23, y 20.6) and continue
  // straight where a wall ends. A = west part north of y 20.6 (west of x 5.59 from the cut-out at 22.07), B = the south part
  // from the entrance to the wall at x 33.23 up to y 20.6 (user 25. 11. 2026: entrance strip in B, border A/B on the line of
  // the cross wall), D = middle north of the cross wall, C = the whole east strip. `parts` are rectangles [x0, y0, x1, y1]
  // gridded on the common grid; `polygon` is the outline drawn on the map.
  regions: Object.freeze([
    {name: 'A', parts: [[0,22.07,5.59,44.1],[5.59,20.6,16.06,44.1]], polygon: [[0,22.07],[5.59,22.07],[5.59,20.6],[16.06,20.6],[16.06,44.1],[0,44.1]]},
    {name: 'B', parts: [[5.59,0,33.23,20.6]], polygon: [[5.59,0],[33.23,0],[33.23,20.6],[5.59,20.6]]},
    {name: 'C', parts: [[33.23,0,47.63,44.1]], polygon: [[33.23,0],[47.63,0],[47.63,44.1],[33.23,44.1]]},
    {name: 'D', parts: [[16.06,20.6,33.23,44.1]], polygon: [[16.06,20.6],[33.23,20.6],[33.23,44.1],[16.06,44.1]]},
  ].map(r => Object.freeze({name: r.name, parts: Object.freeze(r.parts.map(q => Object.freeze(q))), polygon: Object.freeze(r.polygon.map(p => Object.freeze(p)))}))),
  // One grid for the whole warehouse (user 25. 11. 2026: "zarovnej"): every vertical line runs through all areas, every
  // horizontal line too. Lines are forced through these wall lines; the spans between are split evenly.
  gridX: Object.freeze([5.59, 16.06, 33.23]),
  gridY: Object.freeze([20.6]),
  // Warehouse entrance (user, 24. 11. 2026): south wall, left part, in area B (between B1 and B8).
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

// Each area gets its own grid: its corners are grid lines and each span between them is split into equal parts as close to
// `cell` metres as possible, so no cell crosses an area border or a wall and there are no thin slivers.
// A cell belongs to the area when its centre lies inside the area. Numbering: snake from the bottom-left corner (see GARAGE).
function edges(lo, hi, corners, cell) {
  const kept = [...new Set([lo, hi, ...corners.map(cm)])].filter(v => v >= lo && v <= hi).sort((p, q) => p - q), out = [lo];
  for (let i = 1; i < kept.length; i++) {
    const a = kept[i - 1], b = kept[i], n = Math.max(1, Math.round((b - a) / cell));
    for (let k = 1; k <= n; k++) out.push(cm(a + (b - a) * k / n));
  }
  return out;
}
// Grid lines of one part: the global lines inside it plus its own edges; a line closer than cell/2 to the part edge is
// dropped, so the edge cell grows a little instead of leaving a thin sliver (e.g. the entrance strip above y 20.6).
function partLines(lo, hi, global, cell) {
  const inner = global.filter(v => v > lo && v < hi && v - lo >= cell / 2 && hi - v >= cell / 2);
  return [lo, ...inner, hi];
}
export function regionCells(region, cell = DEFAULT_CELL, lines = gridLines(cell)) {
  const cells = [];
  for (const [px0, py0, px1, py1] of region.parts) {
    const xs = partLines(px0, px1, lines.x, cell), ys = partLines(py0, py1, lines.y, cell);
    for (let c = 0; c < xs.length - 1; c++) for (let r = 0; r < ys.length - 1; r++) {
      const x0 = xs[c], x1 = xs[c + 1], y0 = ys[r], y1 = ys[r + 1];
      cells.push({region: region.name, x0, y0, x1, y1, cx: cm((x0 + x1) / 2), cy: cm((y0 + y1) / 2)});
    }
  }
  // Numbering (user's drawing, 25. 11. 2026): a snake along the columns from west to east, 1 at the bottom of the
  // west-most column, then up, down, up, …
  const order = [...new Set(cells.map(z => z.x0))].sort((p, q) => p - q);
  const zones = order.flatMap((x, i) => { const col = cells.filter(z => z.x0 === x).sort((p, q) => p.y0 - q.y0); return i % 2 ? col.reverse() : col; });
  return zones.map((z, i) => ({code: region.name + (i + 1), ...z}));
}
export function gridLines(cell = DEFAULT_CELL, outline = GARAGE.outline) {
  const b = bounds(outline);
  return {x: edges(b.minX, b.maxX, GARAGE.gridX, cell), y: edges(b.minY, b.maxY, GARAGE.gridY, cell)};
}
export function zoneGrid(outline = GARAGE.outline, cell = DEFAULT_CELL, entrance = GARAGE.entrance, regions = GARAGE.regions) {
  if (!validCell(cell)) throw RangeError('Nepodporovaná velikost zóny: ' + cell);
  const lines = gridLines(cell, outline), zones = regions.flatMap(r => regionCells(r, cell, lines));
  return {cell, ...bounds(outline), entrance, regions, zones, byCode: new Map(zones.map(z => [z.code, z]))};
}
export function zoneAt(grid, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return grid.zones.find(z => x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1)?.code ?? null;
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
  const areas = (grid.regions || []).map(r => `<polygon points="${r.polygon.map(([x, y]) => X(x) + ',' + Y(y)).join(' ')}" fill="none" stroke="#000" stroke-width=".35" stroke-dasharray="1 .6"/>`).join('');
  const inner = obstacles.map(o => `<polygon points="${o.map(([x, y]) => X(x) + ',' + Y(y)).join(' ')}" fill="#444" stroke="#000" stroke-width=".15"/>`).join('');
  const north = `<text x="${(w - 1).toFixed(2)}" y="2.4" font-size="2" text-anchor="end" font-family="sans-serif">↑ sever</text>`;
  const [ex] = grid.entrance;
  const door = `<text x="${X(ex)}" y="${(h - .4).toFixed(2)}" font-size="2" font-weight="700" text-anchor="middle" font-family="sans-serif">▲ VCHOD</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w.toFixed(2)} ${h.toFixed(2)}">${cells}${areas}${inner}${shape}${north}${door}</svg>`;
}
