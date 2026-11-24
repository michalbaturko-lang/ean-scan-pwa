export function validEan(value) {
  if (!/^(\d{8}|\d{13})$/.test(value)) return false;
  const digits = [...value].map(Number);
  const check = digits.pop();
  const sum = digits.reverse().reduce((s, n, i) => s + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - sum % 10) % 10 === check;
}
// A stationary label is one scan; a different label can be scanned immediately.
export class ScanGate {
  constructor() { this.last = ''; this.seen = -Infinity; }
  observe(code, now) {
    const accepted = code !== this.last || now - this.seen >= 700;
    this.last = code;
    this.seen = now;
    return accepted;
  }
  reset() { this.last = ''; this.seen = -Infinity; }
}
export function csv(rows) {
  const quote = value => '"' + String(value).replaceAll('"', '""') + '"';
  return '\uFEFF' + [['scan_id','ean','scanned_at_utc','device_id','source','map_id','x_m','y_m','location_method','heading_deg','steps','anchor_at_utc','photo_file','photo_captured_at_utc','photo_kind','zone'], ...rows.map(r => [r.id,r.ean,r.at,r.deviceId,r.source,r.location?.mapId??'',r.location?.x??'',r.location?.y??'',r.location?.method??'',r.location?.heading??'',r.location?.steps??'',r.location?.anchorAt??'',r.photo instanceof Blob?'fotky/'+r.id+'.jpg':'',r.photoAt??'',r.photoKind??'',r.location?.zone??''])].map(row => row.map(quote).join(';')).join('\r\n');
}
