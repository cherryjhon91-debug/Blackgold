// Loads the real fleet (price list revised Dec 2025: 50 vehicles) into the system.
//   node server/import-fleet.js
// It first saves a backup of the database, then removes the demo fleet and everything that hangs off
// it (bookings, payments, leads, customers, expenses …). Staff logins, roles and settings are kept.
// Photos in server/fleet-photos are one per car model (Wikimedia Commons, see credits.json) — they
// show the model, not the actual car. Upload a photo of the real car in Fleet to replace one.
import fs from 'node:fs';
import path from 'node:path';
import { all, run, insert, tx, now, ROOT, UPLOADS } from './db.js';
import { makeBackup } from './integrations.js';

const HEX = { WHITE: '#f0efe9', SILVER: '#c0c2c6', GREY: '#5a5e66', BLUE: '#27457a', BLACK: '#15161a', RED: '#b3202a', CARBON: '#3b3e44' };
const title = (s) => s[0] + s.slice(1).toLowerCase();

// Rental discounts from the price list: more than 3 days 5%, 10 days 10%, 20 days 15%, 30 days 20%.
const TIERS = [['Daily', 1, 0], ['4+ days', 4, 5], ['10+ days', 10, 10], ['20+ days', 20, 15], ['Monthly', 30, 20]];

// photo key → brand, model, category
const M = {
  fortuner: ['Toyota', 'Fortuner', 'suv'], crysta: ['Toyota', 'Innova Crysta', 'muv'], xuv700: ['Mahindra', 'XUV700', 'suv'], xuv500: ['Mahindra', 'XUV500', 'suv'],
  carens: ['Kia', 'Carens', 'muv'], ertiga: ['Maruti Suzuki', 'Ertiga', 'muv'], hector: ['MG', 'Hector Plus', 'suv'], xl6: ['Maruti Suzuki', 'XL6', 'muv'], carnival: ['Kia', 'Carnival', 'muv'],
  thar: ['Mahindra', 'Thar', 'suv'], kushaq: ['Skoda', 'Kushaq', 'suv'], hyryder: ['Toyota', 'Urban Cruiser Hyryder', 'suv'], urbancruiser: ['Toyota', 'Urban Cruiser', 'suv'],
  creta: ['Hyundai', 'Creta', 'suv'], venue: ['Hyundai', 'Venue', 'suv'], seltos: ['Kia', 'Seltos', 'suv'], sonet: ['Kia', 'Sonet', 'suv'], fronx: ['Maruti Suzuki', 'Fronx', 'suv'],
  brezza: ['Maruti Suzuki', 'Brezza', 'suv'], punchev: ['Tata', 'Punch EV', 'suv'], swift: ['Maruti Suzuki', 'Swift', 'hatchback'], dzire: ['Maruti Suzuki', 'Dzire', 'sedan'],
  baleno: ['Maruti Suzuki', 'Baleno', 'hatchback'], eon: ['Hyundai', 'Eon', 'hatchback'],
};

// S.N, model key, year, colour, fuel, registration, price per day, seats, flags: A automatic, I iMT, Z "Z" version, K Kothagudem
const LIST = `
1 fortuner 2024 WHITE Diesel TG08AD5353 10000 8 A
2 crysta 2024 WHITE Diesel TS08KC3069 5000 8
3 crysta 2024 SILVER Diesel TG281007 5000 8
4 crysta 2022 WHITE Diesel TS07HX9700 4000 8
5 crysta 2022 WHITE Diesel TS07HX1007 4000 8
6 crysta 2021 GREY Diesel TS07HT3007 4000 8 A
7 crysta 2024 WHITE Diesel TG07H6007 5000 7
8 crysta 2024 WHITE Diesel TG07H1007 5000 7
9 crysta 2024 WHITE Diesel TG07F8007 5000 7
10 crysta 2024 WHITE Diesel TS28Q6007 5000 7
11 crysta 2023 WHITE Diesel TS07JU9007 4000 7
12 crysta 2023 WHITE Diesel TS07KA8007 4000 7
13 crysta 2022 WHITE Diesel TS07JA8007 4500 7 Z
14 xuv700 2025 WHITE Diesel TG07AA5007 6000 7 A
15 xuv700 2025 WHITE Diesel TG09E3007 6000 7 A
16 xuv500 2021 WHITE Diesel TS07HV3007 3500 7 A
17 carens 2023 WHITE Diesel TS07JN1007 3000 7
18 carens 2023 WHITE Diesel TS07KA6007 3200 7 I
19 ertiga 2024 GREY Petrol TS07G5377 3000 7 K
20 hector 2023 WHITE Diesel TS08JL5007 6000 6
21 xl6 2023 BLUE Petrol TS07JH5007 3500 6 A
22 carnival 2022 WHITE Diesel TS07JA7077 7500 6 A
23 thar 2024 GREY Diesel TG127007 5000 5
24 thar 2023 BLACK Diesel TS09GD5007 5000 5
25 thar 2022 RED Diesel TS08JH8007 6000 5 A
26 thar 2022 BLACK Diesel TS08JH9007 5000 5
27 kushaq 2024 CARBON Petrol TS08KB4007 3000 5
28 hyryder 2023 WHITE Petrol TS08JL3007 4000 5 A
29 urbancruiser 2023 WHITE Petrol TS07JL9007 3000 5 A
30 creta 2023 BLUE Diesel TS07JH5007 3000 5
31 venue 2023 BLACK Diesel TS08JH3007 2500 5
32 venue 2023 BLUE Diesel TS07JL8007 3000 5
33 venue 2023 WHITE Diesel TS09GE1007 2500 5
34 seltos 2023 WHITE Diesel TS07JL3007 3000 5
35 sonet 2023 SILVER Diesel TS09GD3007 2500 5 I
36 fronx 2023 BLUE Petrol TS07KF4771 2500 5
37 brezza 2023 SILVER Petrol TS07KB4007 2500 5
38 brezza 2023 WHITE Petrol TS07KB6007 2500 5
39 fronx 2023 GREY Petrol TS07KN5007 2500 5 K
40 seltos 2021 WHITE Diesel TS07HL9401 3000 5
41 punchev 2025 WHITE Electric TG09F2808 3000 5 A
42 swift 2024 RED Petrol TG07H6007 2500 5 A
43 swift 2023 SILVER Petrol TS07JU5007 2500 5 A
44 swift 2023 RED Petrol TS07JH4007 2500 5 A
45 swift 2022 WHITE Petrol TS07JD6007 2000 5 K
46 dzire 2022 SILVER Petrol TG096149 2200 5 K
47 baleno 2023 SILVER Petrol TS12EY1775 2500 5
48 baleno 2020 RED Petrol TS08HH5851 2000 5
49 baleno 2018 RED Petrol TS10ER8989 2000 5
50 eon 2014 BLUE Petrol TS07EG0850 1500 5
`.trim().split('\n').map((l) => l.split(' '));

const FEATURED = new Set([1, 14, 20, 22, 25, 7]);
const WIPE = ['audit', 'bill_corrections', 'tasks', 'maintenance', 'expenses', 'payments', 'damages', 'inspection_photos', 'inspection_videos', 'inspections', 'booking_charges', 'agreements', 'online_orders', 'bookings', 'lead_events', 'leads', 'campaigns',
  'loan_payments', 'loans', 'vehicle_docs', 'gps_positions', 'model_photos', 'vehicle_photos', 'vehicles', 'customer_docs', 'customers', 'files', 'wa_messages', 'wa_alerts', 'otps', 'tiers'];

const keep = path.join(path.dirname(makeBackup()), 'blackgold-before-fleet-import.db');
if (!fs.existsSync(keep)) fs.copyFileSync(makeBackup(), keep); // the demo data as it was, kept apart from the daily backups
console.log('Backup saved:', keep);

const photoDir = path.join(ROOT, 'server', 'fleet-photos');
fs.mkdirSync(UPLOADS, { recursive: true });
const report = { vehicles: 0, photos: 0, duplicates: [] };

tx(() => {
  for (const t of WIPE) run(`DELETE FROM ${t}`);
  for (const [name, min_days, discount_pct] of TIERS) insert('tiers', { name, min_days, discount_pct });

  // one public photo file per model
  const fileOf = {};
  for (const key of Object.keys(M)) {
    const src = path.join(photoDir, key + '.jpg');
    if (!fs.existsSync(src)) continue;
    const name = `fleet-${key}.jpg`;
    fs.copyFileSync(src, path.join(UPLOADS, name));
    fileOf[key] = insert('files', { path: name, mime: 'image/jpeg', name, size: fs.statSync(src).size, visibility: 'public', owner_kind: 'staff', created_at: now() });
    report.photos++;
  }

  const seenReg = new Set(); const seenPhoto = new Set();
  for (const [sn, key, year, colour, fuel, regRaw, rate, seats, flags = ''] of LIST) {
    const [brand, model, category] = M[key];
    const variant = flags.includes('Z') ? 'Z' : flags.includes('I') ? 'iMT' : null;
    // The price list repeats two registration numbers; the second car is stored with a marker so it can be corrected.
    let reg_no = regRaw;
    if (seenReg.has(regRaw)) { reg_no = `${regRaw}-CHECK`; report.duplicates.push(`S.N ${sn} ${brand} ${model}: ${regRaw}`); }
    seenReg.add(regRaw);
    insert('vehicles', { reg_no, brand, model, variant, category, year: +year, color: title(colour), color_hex: HEX[colour], transmission: flags.includes('A') ? 'Automatic' : flags.includes('I') ? 'iMT' : 'Manual',
      fuel, seats: +seats, daily_rate: +rate, deposit: 0, status: 'available', featured: FEATURED.has(+sn) ? 1 : 0, location: flags.includes('K') ? 'Kothagudem' : 'Hyderabad', created_at: now() });
    report.vehicles++;
    const pk = `${brand}|${model}|${variant || ''}`;
    if (fileOf[key] && !seenPhoto.has(pk)) { seenPhoto.add(pk); insert('model_photos', { brand, model, variant, file_id: fileOf[key], created_at: now() }); }
  }
});

console.log(`Imported ${report.vehicles} vehicles, ${report.photos} model photos, ${TIERS.length} price plans.`);
if (report.duplicates.length) console.log('Registration numbers repeated in the price list (saved with "-CHECK"):\n  ' + report.duplicates.join('\n  '));
console.log('Vehicles by category:', all('SELECT category, COUNT(*) n FROM vehicles GROUP BY category').map((r) => `${r.category} ${r.n}`).join(', '));
process.exit(0);
