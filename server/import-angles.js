// Keeps the car-model photos in step with server/fleet-photos, so the customer site can show each model
// from several sides. Every model's photos are of ONE car (same colour) — do not mix cars in a set.
// Safe to run again: unchanged photos are skipped. A photo that was replaced in the folder is refreshed,
// one that was removed from the folder is removed from the site. Photos uploaded in the admin are never touched.
//   node server/import-angles.js        (run after import-fleet.js)
// Files: server/fleet-photos/<model>.jpg (front) and <model>_<side>.jpg, credits in credits.json.
import fs from 'node:fs';
import path from 'node:path';
import { all, get, run, insert, tx, now, ROOT, UPLOADS } from './db.js';
import './integrations.js';

const dir = path.join(ROOT, 'server', 'fleet-photos');
const SIDE = { side: 'left', right: 'right', rear: 'rear', rearleft: 'rear-left', rearright: 'rear-right', frontleft: 'front-left', frontright: 'front-right', interior: 'interior' };
let added = 0; let refreshed = 0; let removed = 0;

tx(() => {
  // the photos loaded with the fleet are all front views
  run(`UPDATE model_photos SET angle='front' WHERE angle IS NULL AND file_id IN(SELECT id FROM files WHERE path LIKE 'fleet-%' AND path NOT LIKE 'fleet-%\_%' ESCAPE '\')`);
  // replaced or removed in the folder
  for (const f of all(`SELECT id, path, size FROM files WHERE path LIKE 'fleet-%.jpg'`)) {
    const src = path.join(dir, f.path.slice(6));
    if (!fs.existsSync(src)) { run('DELETE FROM model_photos WHERE file_id=?', f.id); run('DELETE FROM files WHERE id=?', f.id); fs.rmSync(path.join(UPLOADS, f.path), { force: true }); removed++; continue; }
    const size = fs.statSync(src).size;
    if (size !== f.size || !fs.existsSync(path.join(UPLOADS, f.path))) { fs.copyFileSync(src, path.join(UPLOADS, f.path)); run('UPDATE files SET size=? WHERE id=?', size, f.id); refreshed++; }
  }
  // new sides
  for (const f of fs.readdirSync(dir)) {
    const m = f.match(/^([a-z0-9]+)_([a-z]+)\.jpg$/); if (!m || !SIDE[m[2]]) continue;
    const [, key, side] = m; const name = `fleet-${key}_${side}.jpg`;
    if (get('SELECT 1 FROM files WHERE path=?', name)) continue;
    const front = get('SELECT id FROM files WHERE path=?', `fleet-${key}.jpg`); if (!front) continue;
    const models = all('SELECT DISTINCT brand, model, variant FROM model_photos WHERE file_id=?', front.id); if (!models.length) continue;
    fs.copyFileSync(path.join(dir, f), path.join(UPLOADS, name));
    const file_id = insert('files', { path: name, mime: 'image/jpeg', name, size: fs.statSync(path.join(dir, f)).size, visibility: 'public', owner_kind: 'staff', created_at: now() });
    for (const mp of models) insert('model_photos', { ...mp, file_id, angle: SIDE[side], created_at: now() });
    added++;
  }
});
console.log(`Added ${added}, refreshed ${refreshed}, removed ${removed} model photos.`);
console.log('Photos per model:', all(`SELECT brand||' '||model m, COUNT(DISTINCT file_id) n FROM model_photos GROUP BY brand, model ORDER BY n DESC`).map((r) => `${r.m} ${r.n}`).join(', '));
process.exit(0);
