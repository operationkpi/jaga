/**
 * Jaga.in - Security: patroli per jam + log suhu cold storage / container.
 * Server Apps Script untuk halaman web di GitHub Pages (operationkpi.github.io/jaga/).
 *
 * Pasang (satu kali):
 * 1. script.google.com > New project, beri nama "Jaga.in - Server Security", tempel file ini.
 * 2. Project Settings > Script properties: OAUTH_CLIENT_ID = (Client ID Google yang sama dengan Servis.in).
 * 3. Jalankan fungsi setup (Run), izinkan akses. Spreadsheet "Jaga.in - Patroli & Suhu Security"
 *    dibuat otomatis di Drive pemilik script, berisi tab Mesin, Log, Review, Users.
 * 4. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 * 5. Jalankan pasangJadwal sekali kalau ingin laporan harian otomatis dikirim lewat email jam 08:30.
 *
 * Setiap permintaan wajib membawa login Google. Semua akun Google boleh masuk tanpa didaftarkan.
 * Tab Users hanya untuk nama, cabang default dan peran Admin (pemilik script selalu Admin).
 */

const TZ = 'Asia/Jakarta';
const WEB_URL = 'https://operationkpi.github.io/jaga/';
const SHIFT_START = 9;             // tanggal laporan = jam 09:00 s/d 08:59 besok
const PATROL_HOURS = [15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6, 7, 8]; // jam wajib patroli (cabang lain)
// Jam cek rutin per cabang (Rifajar 24/12/2026): BNA mulai 20:00, LSM mulai 16:00, sampai 08:00.
const PATROL = {
  'Banda Aceh': [20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6, 7, 8],
  'Lhokseumawe': [16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6, 7, 8]
};
function patrolOf_(cabang) { return PATROL[cabang] || PATROL_HOURS; }
function pjam_(h) { return (h < 10 ? '0' : '') + h + ':00'; }
const KONDISI = { Defrost: 'DEFROST', Off: 'OFF' };   // status selain Normal / TINGGI
const UNDO_SEC = 900;              // hapus catatan sendiri maks 15 menit
const ROLES = ['Security', 'Maintenance', 'Admin'];
const LOG_HEAD = ['Waktu Scan', 'Tanggal Laporan', 'Jam', 'Cabang', 'Kode', 'Mesin', 'Suhu (°C)', 'Status', 'Petugas', 'Email', 'Keterangan'];

// Titik awal (dari form Report Suhu kertas). Bisa diubah langsung di tab Mesin.
const SEED = [
  ['BNA-CT1', 'Banda Aceh', 'CT I', 'Container', 0],
  ['BNA-CT2', 'Banda Aceh', 'CT II', 'Container', 0],
  ['BNA-CT3', 'Banda Aceh', 'CT III', 'Container', 0],
  ['BNA-CT4', 'Banda Aceh', 'CT IV', 'Container', 0],
  ['BNA-CT5', 'Banda Aceh', 'CT V', 'Container', 0],
  ['BNA-CS1', 'Banda Aceh', 'CS I', 'Cold Storage', 0],
  ['BNA-CS2-M1', 'Banda Aceh', 'CS II - M I', 'Cold Storage', 0],
  ['BNA-CS2-M2', 'Banda Aceh', 'CS II - M II', 'Cold Storage', 0],
  ['LSM-CS1', 'Lhokseumawe', 'CS I', 'Cold Storage', 0],
  ['LSM-CS2', 'Lhokseumawe', 'CS II', 'Cold Storage', 0],
  ['LSM-CS3', 'Lhokseumawe', 'CS III', 'Cold Storage', 0]
];

/* ------------------------------------------------------------------ sheet */
function props_() { return PropertiesService.getScriptProperties(); }
function ss_() {
  const id = props_().getProperty('SHEET_ID');
  if (!id) throw new Error('Server belum disiapkan: jalankan fungsi setup di editor Apps Script.');
  return SpreadsheetApp.openById(id);
}
function tab_(name) {
  const sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('Tab "' + name + '" tidak ditemukan.');
  return sh;
}
function token_() {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let s = '';
  const b = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  for (let i = 0; i < 12; i++) s += a[parseInt(b.substr(i * 2, 2), 16) % a.length];
  return s;
}

// Jalankan sekali dari editor. Aman dijalankan ulang: tab yang sudah ada tidak ditimpa.
function setup() {
  let ss;
  const id = props_().getProperty('SHEET_ID');
  if (id) ss = SpreadsheetApp.openById(id);
  else {
    ss = SpreadsheetApp.create('Jaga.in - Patroli & Suhu Security');
    ss.setSpreadsheetTimeZone(TZ);
    props_().setProperty('SHEET_ID', ss.getId());
  }
  const mk = (name, head, color) => {
    let sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground(color).setFontColor('#ffffff');
      sh.setFrozenRows(1);
    }
    return sh;
  };
  const m = mk('Mesin', ['Kode', 'Cabang', 'Nama', 'Jenis', 'Suhu Maks (°C)', 'Aktif', 'Token QR'], '#121416');
  if (m.getLastRow() < 2) {
    m.getRange(2, 1, SEED.length, 7).setValues(SEED.map(r => r.concat(['Ya', token_()])));
    m.getRange('F2:F200').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['Ya', 'Tidak']).build());
    m.setColumnWidths(1, 7, 120);
    m.getRange('E1').setNote('Suhu di atas angka ini ditandai TINGGI. 0 = harus minus.');
    m.getRange('G1').setNote('Isi QR. Rahasia: jangan dibagikan. Kosongkan sel lalu buka menu Titik QR di web (Admin) untuk membuat token baru.');
  }
  const l = mk('Log', LOG_HEAD, '#1f6fd6');
  l.getRange('A:A').setNumberFormat('dd/MM/yyyy HH:mm:ss');
  l.getRange('B:B').setNumberFormat('dd/MM/yyyy');
  l.getRange('C:C').setNumberFormat('@');
  l.getRange('G:G').setNumberFormat('0.0');
  mk('Review', ['Tanggal Laporan', 'Cabang', 'Nama', 'Email', 'Waktu', 'Catatan'], '#d9820f');
  const u = mk('Users', ['Email', 'Nama', 'Peran', 'Cabang'], '#555b63');
  u.getRange('C2:C300').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(ROLES).build());
  u.getRange('D2:D300').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['Banda Aceh', 'Lhokseumawe', 'Semua']).build());
  u.getRange('A1').setNote('Email Google yang boleh memakai web Jaga.in. Peran: Security (scan & catat), Maintenance (lihat & review laporan), Admin (semua + cetak QR).');
  const s1 = ss.getSheetByName('Sheet1') || ss.getSheetByName('Lembar1');
  if (s1 && ss.getSheets().length > 1) ss.deleteSheet(s1);
  Logger.log('Spreadsheet: ' + ss.getUrl());
  return testSetup();
}

/* ------------------------------------------------------------------ data */
function machines_(withToken) {
  const sh = tab_('Mesin'), n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, 7).getValues().map((r, i) => {
    const o = { row: i + 2, kode: String(r[0]).trim(), cabang: String(r[1]).trim(), nama: String(r[2]).trim(),
      jenis: String(r[3]).trim(), maks: r[4] === '' ? null : Number(r[4]), aktif: String(r[5]).trim() !== 'Tidak' };
    if (withToken) o.token = String(r[6]).trim();
    return o;
  }).filter(m => m.kode && m.nama);
}
function user_(email) {
  email = String(email || '').toLowerCase();
  const owner = String(Session.getEffectiveUser().getEmail()).toLowerCase();
  const cache = CacheService.getScriptCache();
  let raw = cache.get('users');
  if (raw === null) {
    const sh = ss_().getSheetByName('Users'), n = sh ? sh.getLastRow() - 1 : 0;
    const list = n > 0 ? sh.getRange(2, 1, n, 4).getValues()
      .map(r => [String(r[0]).trim().toLowerCase(), String(r[1]).trim(), String(r[2]).trim(), String(r[3]).trim()])
      .filter(r => r[0]) : [];
    raw = JSON.stringify(list);
    cache.put('users', raw, 300);
  }
  const hit = JSON.parse(raw).find(r => r[0] === email);
  if (hit) return { email: email, nama: hit[1], peran: ROLES.indexOf(hit[2]) >= 0 ? hit[2] : 'Security', cabang: hit[3] || 'Semua' };
  if (email && email === owner) return { email: email, nama: '', peran: 'Admin', cabang: 'Semua' };
  // Semua akun Google boleh masuk tanpa didaftarkan: dianggap Security (scan, catat, lihat laporan, review).
  // Tab Users hanya untuk memberi nama, cabang default, atau peran Admin (cetak QR).
  return email ? { email: email, nama: '', peran: 'Security', cabang: 'Semua' } : null;
}
function need_(u, roles) { if (roles.indexOf(u.peran) < 0) throw new Error('Menu ini hanya untuk ' + roles.join(' / ') + '.'); }

// Tanggal laporan + jam slot dari waktu scan. Waktu isi 60 menit: scan 21:00-21:59 masuk jam 21:00.
function slot_(d) {
  const t = d;
  const h = Number(Utilities.formatDate(t, TZ, 'H'));
  const day = new Date(t.getTime() - (h < SHIFT_START ? 86400000 : 0));
  return { tgl: Utilities.formatDate(day, TZ, 'yyyy-MM-dd'), jam: (h < 10 ? '0' : '') + h + ':00' };
}
function isoToDate_(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error('Tanggal tidak valid.');
  return Utilities.parseDate(s, TZ, 'yyyy-MM-dd');   // tengah malam WIB
}
function txt_(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max || 200); }
function logRows_(fromIso, toIso, cabang) {
  const sh = tab_('Log'), n = sh.getLastRow() - 1;
  if (n < 1) return [];
  const start = Math.max(2, sh.getLastRow() - 20000);
  const v = sh.getRange(start, 1, sh.getLastRow() - start + 1, 11).getValues();
  const out = [];
  v.forEach((r, i) => {
    const tg = r[1] instanceof Date ? Utilities.formatDate(r[1], TZ, 'yyyy-MM-dd') : String(r[1]);
    if (tg < fromIso || tg > toIso) return;
    if (cabang && cabang !== 'Semua' && String(r[3]) !== cabang) return;
    out.push({ row: start + i, waktu: r[0] instanceof Date ? Utilities.formatDate(r[0], TZ, 'yyyy-MM-dd HH:mm') : String(r[0]),
      tgl: tg, jam: String(r[2]), cabang: String(r[3]), kode: String(r[4]), mesin: String(r[5]),
      suhu: r[6] === '' ? null : Number(r[6]), status: String(r[7]), petugas: String(r[8]), email: String(r[9]), ket: String(r[10]) });
  });
  return out;
}
function nowSlot_() { return slot_(new Date()); }

/* ------------------------------------------------------------------ API */
function init(u) {
  const ms = machines_(false).filter(m => m.aktif);
  return { me: u, mesin: ms, now: nowSlot_(), patrol: PATROL_HOURS, patrolBy: PATROL, jadwal: jadwal_(), sheetUrl: u.peran === 'Security' ? '' : ss_().getUrl() };
}

/* Jadwal piket: nama + POLA dari tab "Jadwal Masuk". Pola hari dihitung di web,
   sama persis dengan rumus di sheet (dasar 1 Des 2026). */
function jadwal_() {
  try {
    const sh = ss_().getSheets().find(x => /^jadwal masuk/i.test(x.getName().trim()));
    if (!sh) return null;
    const rd = (r1, r2) => {
      const nm = sh.getRange('B' + r1 + ':B' + r2).getDisplayValues(), po = sh.getRange('AI' + r1 + ':AI' + r2).getValues(), out = [];
      nm.forEach((x, i) => { const n = String(x[0]).trim(); if (n) out.push({ nama: n, pola: Number(po[i][0]) || 0 }); });
      return out;
    };
    return { 'Banda Aceh': rd(5, 8), 'Lhokseumawe': rd(23, 26) };
  } catch (e) { return null; }
}

function resolve(tok) {
  tok = txt_(tok, 40);
  const m = machines_(true).find(x => x.token && x.token === tok);
  if (!m) throw new Error('QR tidak dikenal. Pastikan scan stiker QR Jaga.in yang terpasang di mesin.');
  if (!m.aktif) throw new Error(m.nama + ' (' + m.cabang + ') sedang tidak aktif.');
  const s = nowSlot_();
  const last = logRows_(s.tgl, s.tgl, m.cabang).filter(r => r.kode === m.kode).slice(-3);
  delete m.token; delete m.row;
  return { mesin: m, now: s, last: last };
}

function addLog(d, u) {
  d = d || {};
  need_(u, ROLES);
  const m = machines_(true).find(x => x.token && x.token === txt_(d.token, 40));
  if (!m) throw new Error('QR tidak dikenal. Scan ulang stiker di mesin.');
  if (!m.aktif) throw new Error('Mesin ini sedang tidak aktif.');
  const kond = KONDISI[txt_(d.kondisi, 10)] || '';
  const kosong = d.suhu == null || String(d.suhu).trim() === '';
  const suhu = kosong ? NaN : Number(String(d.suhu).replace(',', '.'));
  if (kond === 'OFF' && kosong) { /* mesin off: suhu boleh kosong */ }
  else if (kosong || !isFinite(suhu) || suhu < -60 || suhu > 40) throw new Error('Suhu tidak valid (antara -60 dan 40 °C).');
  const petugas = txt_(d.petugas, 60) || u.nama;
  if (!petugas) throw new Error('Nama petugas wajib diisi.');
  const now = new Date(), s = slot_(now);
  const status = kond || ((m.maks != null && isFinite(m.maks) && suhu > m.maks) ? 'TINGGI' : 'Normal');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (logRows_(s.tgl, s.tgl, m.cabang).some(r => r.kode === m.kode && r.jam === s.jam))
      throw new Error(m.nama + ' sudah dicatat untuk jam ' + s.jam + '. Satu mesin hanya diisi 1 kali per jam. Catat lagi mulai jam berikutnya.');
    const sh = tab_('Log'), row = sh.getLastRow() + 1;
    sh.getRange(row, 1, 1, 11).setValues([[now, isoToDate_(s.tgl), s.jam, m.cabang, m.kode, m.nama, isFinite(suhu) ? Math.round(suhu * 10) / 10 : '',
      status, petugas, u.email, txt_(d.ket, 300)]]);
    if (status === 'TINGGI') sh.getRange(row, 7, 1, 2).setBackground('#fbe3e0').setFontColor('#b3261e');
    if (status === 'DEFROST') sh.getRange(row, 7, 1, 2).setBackground('#f5d547').setFontColor('#4a3b00');
    if (status === 'OFF') sh.getRange(row, 7, 1, 2).setBackground('#c9ced6').setFontColor('#3b424c');
    SpreadsheetApp.flush();
    const t = Utilities.getUuid();
    CacheService.getScriptCache().put('undo:' + row, u.email + '|' + t, UNDO_SEC);
    try { renderBlock_(m.cabang, s.tgl); } catch (e) { console.error('renderBlock_ ' + e); }
    return { row: row, undo: t, status: status, jam: s.jam, tgl: s.tgl, mesin: m.nama, cabang: m.cabang, maks: m.maks };
  } finally { lock.releaseLock(); }
}

function deleteLog(row, t, u) {
  row = Number(row);
  const cache = CacheService.getScriptCache(), k = 'undo:' + row;
  if (cache.get(k) !== u.email + '|' + String(t || '')) throw new Error('Catatan ini tidak bisa dihapus lagi (lewat 15 menit atau bukan input Anda).');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = tab_('Log');
    const info = sh.getRange(row, 2, 1, 3).getValues()[0];
    if (row === sh.getLastRow()) sh.deleteRow(row);
    else { sh.getRange(row, 1, 1, 11).clearContent().setBackground(null).setFontColor(null); }
    cache.remove(k);
    try { renderBlock_(String(info[2]), info[0] instanceof Date ? Utilities.formatDate(info[0], TZ, 'yyyy-MM-dd') : String(info[0])); } catch (e) { console.error(e); }
    return true;
  } finally { lock.releaseLock(); }
}

// Laporan satu tanggal (jam 09:00 s/d 08:59 besok) untuk satu cabang.
function getReport(tgl, cabang, u) {
  tgl = txt_(tgl, 10); isoToDate_(tgl);
  cabang = txt_(cabang, 40);
  const logs = logRows_(tgl, tgl, cabang);
  const rv = tab_('Review'), n = rv.getLastRow() - 1;
  const reviews = n > 0 ? rv.getRange(2, 1, n, 6).getValues().filter(r => {
    const tg = r[0] instanceof Date ? Utilities.formatDate(r[0], TZ, 'yyyy-MM-dd') : String(r[0]);
    return tg === tgl && (!cabang || cabang === 'Semua' || String(r[1]) === cabang);
  }).map(r => ({ cabang: String(r[1]), nama: String(r[2]), email: String(r[3]),
    waktu: r[4] instanceof Date ? Utilities.formatDate(r[4], TZ, 'dd/MM HH:mm') : String(r[4]), catatan: String(r[5]) })) : [];
  return { tgl: tgl, cabang: cabang, logs: logs, reviews: reviews, now: nowSlot_() };
}

// Ringkasan beberapa hari terakhir (maks 31 hari).
function getSummary(days, cabang, u) {
  days = Math.min(Math.max(Number(days) || 7, 1), 31);
  const s = nowSlot_(), end = isoToDate_(s.tgl), start = new Date(end.getTime() - (days - 1) * 86400000);
  const f = Utilities.formatDate(start, TZ, 'yyyy-MM-dd');
  return { from: f, to: s.tgl, now: s, logs: logRows_(f, s.tgl, txt_(cabang, 40)) };
}

function addReview(tgl, cabang, catatan, u) {
  tgl = txt_(tgl, 10);
  const d = isoToDate_(tgl);
  cabang = txt_(cabang, 40);
  if (['Banda Aceh', 'Lhokseumawe'].indexOf(cabang) < 0 && !machines_(false).some(m => m.cabang === cabang)) throw new Error('Cabang tidak dikenal.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = tab_('Review');
    sh.appendRow([d, cabang, u.nama || u.email.split('@')[0], u.email, new Date(), txt_(catatan, 500)]);
    SpreadsheetApp.flush();
    try { renderBlock_(cabang, tgl); } catch (e) { console.error(e); }
    return true;
  } finally { lock.releaseLock(); }
}

// Admin: daftar titik lengkap dengan token untuk dicetak jadi QR.
function getQr(u) {
  need_(u, ['Admin']);
  const sh = tab_('Mesin');
  const ms = machines_(true);
  ms.forEach(m => { if (!m.token) { m.token = token_(); sh.getRange(m.row, 7).setValue(m.token); } });
  return ms;
}
function regenQr(kode, u) {
  need_(u, ['Admin']);
  const m = machines_(true).find(x => x.kode === txt_(kode, 40));
  if (!m) throw new Error('Kode tidak ditemukan.');
  const t = token_();
  tab_('Mesin').getRange(m.row, 7).setValue(t);
  return t;
}

/* ------------------------------------------------------------------ tab Log BNA / Log LSM (format form Report Suhu) */
const LOG_TABS = { 'Banda Aceh': 'Log BNA', 'Lhokseumawe': 'Log LSM' };
const BLOCK_H = 30;   // judul, tanggal, 2 header, s/d 24 jam, checked, sisa kosong (tinggi tetap agar blok tidak bertumpuk)
function hourLabel_(h) { return (h < 10 ? '0' : '') + h + ':00'; }
// jam h (angka) pada tanggal laporan tgl sudah lewat?
function hourPassed_(tgl, h) {
  const now = slot_(new Date());
  if (tgl < now.tgl) return true;
  if (tgl > now.tgl) return false;
  const ord = x => (x - SHIFT_START + 24) % 24;
  return ord(h) < ord(Number(now.jam.slice(0, 2)));
}
function fmt1_(v) { return (v > 0 ? '+' : '') + Number(v).toFixed(1).replace('.', ','); }
// Tulis ulang satu blok tanggal di tab Log BNA / Log LSM dari data tab Log.
function renderBlock_(cabang, tgl) {
  const ms = machines_(false).filter(m => m.aktif && m.cabang === cabang);
  if (!ms.length) return;
  const ss = ss_(), name = LOG_TABS[cabang] || ('Log ' + cabang);
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name, 2);
    sh.setColumnWidth(1, 96); sh.setColumnWidths(2, ms.length, 82);
    sh.setColumnWidth(ms.length + 2, 140); sh.setColumnWidth(ms.length + 3, 320);
    sh.setTabColor('#e0483b');
  }
  const n = ms.length, W = n + 3;
  const dTxt = tgl.split('-').reverse().join('/');
  const nx = new Date(isoToDate_(tgl).getTime() + 864e5);
  const nTxt = Utilities.formatDate(nx, TZ, 'dd/MM/yyyy'), nShort = nTxt.slice(0, 5);
  let r0 = 0;
  const last = sh.getLastRow();
  if (last > 0) {
    const ab = sh.getRange(1, 1, last, 2).getDisplayValues();
    let lastT = 0;
    for (let i = 1; i < ab.length; i++) if (ab[i][0] === 'TANGGAL') { lastT = i; if (String(ab[i][1]).slice(0, 10) === dTxt) { r0 = i; break; } }
    if (!r0) r0 = lastT ? Math.max(lastT + BLOCK_H, last + 2) : last + 2;
  }
  if (!r0) r0 = 1;
  const logs = logRows_(tgl, tgl, cabang);
  const rv = tab_('Review'), nr = rv.getLastRow() - 1;
  const reviews = nr > 0 ? rv.getRange(2, 1, nr, 6).getValues().filter(r => {
    const tg = r[0] instanceof Date ? Utilities.formatDate(r[0], TZ, 'yyyy-MM-dd') : String(r[0]);
    return tg === tgl && String(r[1]) === cabang;
  }) : [];
  const P = patrolOf_(cabang);
  const hours = [];
  for (let k = SHIFT_START; k < SHIFT_START + 24; k++) {
    const h = k % 24;
    if (P.indexOf(h) >= 0 || logs.some(l => l.jam === hourLabel_(h))) hours.push(h);
  }
  const K = hours.length;
  const vals = [], bg = [], fc = [], fw = [], fs = [];
  const row = (v, b, c, w, st) => { vals.push(v); bg.push(b); fc.push(c); fw.push(w); fs.push(st); };
  const fill = (x) => Array(W).fill(x);
  row(['REPORT SUHU · ' + cabang.toUpperCase()].concat(Array(W - 1).fill('')), fill('#e0483b'), fill('#ffffff'), fill('bold'), fill('normal'));
  row(['TANGGAL', dTxt + '  s/d  ' + nTxt].concat(Array(n - 1).fill(''), ['', 'Jaga.in · cek rutin ' + hourLabel_(P[0]) + ' s/d ' + hourLabel_(P[P.length - 1]) + ' · abu-abu = di luar jadwal']),
    fill('#fff8e1').map((x, i) => i > n ? '#ffffff' : x), fill('#202124').map((x, i) => i === W - 1 ? '#80868b' : x), fill('bold').map((x, i) => i === W - 1 ? 'normal' : x), fill('normal'));
  row(['WAKTU', 'PENYIMPANAN'].concat(Array(n - 1).fill(''), ['PETUGAS', 'KETERANGAN']), fill('#f4a7a0'), fill('#202124'), fill('bold'), fill('normal'));
  row([''].concat(ms.map(m => m.nama), ['', '']), fill('#f4a7a0').map((x, i) => i >= 1 && i <= n ? '#f8cbc6' : x), fill('#202124'), fill('bold'), fill('normal'));
  hours.forEach(h => {
    const jam = hourLabel_(h), rut = P.indexOf(h) >= 0, done = hourPassed_(tgl, h);
    const v = [(h < SHIFT_START ? nShort + ' ' + jam : jam) + (rut ? '' : ' (luar jadwal)')];
    const b = [rut ? (h < SHIFT_START ? '#f9d6d2' : '#fce8e6') : '#eceff1'], c = [rut ? '#202124' : '#5f6368'], w = ['bold'], st = ['normal'];
    const pet = [], ket = [];
    ms.forEach(m => {
      const a = logs.filter(l => l.kode === m.kode && l.jam === jam), x = a[a.length - 1];
      if (x) {
        const S = x.status;
        if (S === 'OFF') { v.push('OFF'); b.push('#c9ced6'); c.push('#3b424c'); w.push('bold'); st.push('normal'); }
        else if (S === 'DEFROST') { v.push((x.suhu == null ? '' : fmt1_(x.suhu) + ' ') + 'DEF'); b.push('#f5d547'); c.push('#4a3b00'); w.push('bold'); st.push('normal'); }
        else { const bad = S === 'TINGGI'; v.push(x.suhu); b.push(bad ? '#fbe3e0' : (rut ? '#ffffff' : '#f3f5f8')); c.push(bad ? '#b3261e' : (rut ? '#202124' : '#5f6368')); w.push(bad ? 'bold' : 'normal'); st.push('normal'); }
        if (x.petugas && pet.indexOf(x.petugas) < 0) pet.push(x.petugas);
        if (x.ket) ket.push(m.nama + ': ' + x.ket);
      } else if (rut && done) { v.push('Tidak Isi'); b.push('#fff4e0'); c.push('#b06000'); w.push('normal'); st.push('italic'); }
      else { v.push(''); b.push(rut ? '#ffffff' : '#f3f5f8'); c.push('#202124'); w.push('normal'); st.push('normal'); }
    });
    v.push(pet.join(', '), ket.join('; ')); b.push('#ffffff', '#ffffff'); c.push('#202124', '#202124'); w.push('normal', 'normal'); st.push('normal', 'normal');
    row(v, b, c, w, st);
  });
  const ck = reviews.length ? '✓ ' + reviews.map(r => String(r[2]) + ' · ' + (r[4] instanceof Date ? Utilities.formatDate(r[4], TZ, 'dd/MM HH:mm') : '') + (r[5] ? ' · ' + r[5] : '')).join('; ') : 'Belum direview maintenance';
  row(['CHECKED', ck].concat(Array(W - 2).fill('')), fill('#ffffff').map((x, i) => i === 0 ? '#1f9a62' : x),
    fill(reviews.length ? '#16794a' : '#9ba4ae').map((x, i) => i === 0 ? '#ffffff' : x), fill('bold'), fill('normal'));
  while (vals.length < BLOCK_H) row(fill(''), fill('#ffffff'), fill('#202124'), fill('normal'), fill('normal'));
  if (sh.getMaxRows() < r0 + BLOCK_H) sh.insertRowsAfter(sh.getMaxRows(), r0 + BLOCK_H - sh.getMaxRows() + 50);
  if (sh.getMaxColumns() < W) sh.insertColumnsAfter(sh.getMaxColumns(), W - sh.getMaxColumns());
  const rg = sh.getRange(r0, 1, BLOCK_H, W);
  rg.breakApart();
  rg.setBorder(false, false, false, false, false, false);
  if (sh.getColumnWidth(1) < 120) sh.setColumnWidth(1, 120);
  sh.getRange(r0 + 1, 2, 1, 1).setNumberFormat('@');
  sh.getRange(r0 + 4, 1, K, 1).setNumberFormat('@');
  rg.setValues(vals).setBackgrounds(bg).setFontColors(fc).setFontWeights(fw).setFontStyles(fs)
    .setHorizontalAlignment('center').setVerticalAlignment('middle').setFontFamily('Arial').setFontSize(10);
  sh.getRange(r0 + 4, 2, K, n).setNumberFormat('0.0');
  sh.getRange(r0, 1, 1, W).merge().setFontSize(13);
  sh.getRange(r0 + 1, 2, 1, n).merge().setHorizontalAlignment('left');
  sh.getRange(r0 + 2, 2, 1, n).merge();
  [1, n + 2, n + 3].forEach(c => sh.getRange(r0 + 2, c, 2, 1).merge());
  sh.getRange(r0 + 4 + K, 2, 1, W - 1).merge().setHorizontalAlignment('left');
  sh.getRange(r0 + 4, n + 3, K, 1).setHorizontalAlignment('left').setFontSize(9);
  sh.getRange(r0 + 4, n + 2, K, 1).setFontSize(9);
  sh.getRange(r0 + 4, 1, K, 1).setFontSize(9);
  sh.getRange(r0 + 1, W, 1, 1).setHorizontalAlignment('right').setFontSize(8);
  sh.getRange(r0 + 2, 1, K + 3, W).setBorder(true, true, true, true, true, true, '#d5d9de', SpreadsheetApp.BorderStyle.SOLID);
  sh.setFrozenRows(0);
}
// Susun ulang seluruh tab Log BNA / Log LSM dari tab Log (dipakai saat format blok berubah).
function susunUlangLog() {
  const ms = machines_(false).filter(m => m.aktif), cabs = [...new Set(ms.map(m => m.cabang))];
  const all = logRows_('0000-01-01', '9999-12-31', '');
  const out = [];
  cabs.forEach(c => {
    const sh = ss_().getSheetByName(LOG_TABS[c] || ('Log ' + c));
    if (sh) { sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).breakApart(); sh.clear(); }
    const dates = [...new Set(all.filter(r => r.cabang === c).map(r => r.tgl))].sort();
    const today = slot_(new Date()).tgl;
    if (dates.indexOf(today) < 0) dates.push(today);
    dates.forEach(t => renderBlock_(c, t));
    out.push(c + ': ' + dates.join(', '));
  });
  return out.join(' | ');
}
// Segarkan blok hari ini dan kemarin untuk semua cabang (dipanggil tiap jam oleh pemicu, agar "Tidak Isi" muncul).
function segarkanLog() {
  const s = slot_(new Date());
  const kemarin = Utilities.formatDate(new Date(isoToDate_(s.tgl).getTime() - 86400000 + 12 * 3600000), TZ, 'yyyy-MM-dd');
  const cabs = [...new Set(machines_(false).filter(m => m.aktif).map(m => m.cabang))];
  cabs.forEach(c => { renderBlock_(c, kemarin); renderBlock_(c, s.tgl); });
  return 'Log disegarkan: ' + cabs.join(', ') + ' (' + kemarin + ', ' + s.tgl + ')';
}

/* ------------------------------------------------------------------ laporan email harian */
// Jalankan sekali dari editor: kirim laporan tanggal kemarin setiap hari jam 08:30 WIB.
function pasangJadwal() {
  ScriptApp.getProjectTriggers().filter(t => ['kirimLaporanHarian', 'segarkanLog'].indexOf(t.getHandlerFunction()) >= 0).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('segarkanLog').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('kirimLaporanHarian').timeBased().everyDays(1).atHour(8).nearMinute(30).inTimezone(TZ).create();
  segarkanLog();
  return 'Jadwal terpasang: segarkanLog tiap jam (isi "Tidak Isi"), kirimLaporanHarian tiap hari sekitar 08:30 WIB.';
}
function kirimLaporanHarian() {
  const tgl = Utilities.formatDate(new Date(Date.now() - 86400000), TZ, 'yyyy-MM-dd');
  const sh = ss_().getSheetByName('Users'), n = sh ? sh.getLastRow() - 1 : 0;
  const to = n > 0 ? sh.getRange(2, 1, n, 3).getValues().filter(r => ['Maintenance', 'Admin'].indexOf(String(r[2]).trim()) >= 0)
    .map(r => String(r[0]).trim()).filter(String) : [];
  if (!to.length) to.push(Session.getEffectiveUser().getEmail());
  const ms = machines_(false).filter(m => m.aktif);
  const logs = logRows_(tgl, tgl, '');
  const cabs = [...new Set(ms.map(m => m.cabang))];
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const hours = []; for (let h = SHIFT_START; h < SHIFT_START + 24; h++) hours.push(((h % 24) < 10 ? '0' : '') + (h % 24) + ':00');
  let html = '<div style="font:14px Arial,sans-serif;color:#101318"><h2 style="margin:0 0 4px">Jaga.in · Laporan Suhu ' + esc(tgl.split('-').reverse().join('/')) + '</h2>' +
    '<p style="color:#66707c;margin:0 0 12px">Jam 09:00 s/d 08:59 hari berikutnya. Merah = di atas batas suhu, kuning = defrost, abu-abu = mesin off.</p>';
  cabs.forEach(c => {
    const cm = ms.filter(m => m.cabang === c), cl = logs.filter(r => r.cabang === c);
    const PH = patrolOf_(c);
    const hs = hours.filter(h => PH.indexOf(Number(h.slice(0, 2))) >= 0 || cl.some(r => r.jam === h));
    const filled = cm.reduce((t, m) => t + hs.filter(h => PH.indexOf(Number(h.slice(0, 2))) >= 0 && cl.some(r => r.kode === m.kode && r.jam === h)).length, 0);
    const exp = cm.length * PH.length, high = cl.filter(r => r.status === 'TINGGI').length;
    html += '<h3 style="margin:16px 0 4px">' + esc(c) + '</h3><p style="margin:0 0 6px">Kepatuhan patroli ' + (exp ? Math.round(filled / exp * 100) : 0) +
      '% (' + filled + '/' + exp + ' titik-jam) · Suhu tinggi: ' + high + '</p>' +
      '<table cellpadding="4" style="border-collapse:collapse;font-size:12px"><tr style="background:#121416;color:#fff"><th>Jam</th>' +
      cm.map(m => '<th>' + esc(m.nama) + '</th>').join('') + '</tr>';
    hs.forEach(h => {
      html += '<tr><td style="border:1px solid #d5dbe2;font-weight:bold">' + h + '</td>' + cm.map(m => {
        const r = cl.filter(x => x.kode === m.kode && x.jam === h).pop();
        if (!r) return '<td style="border:1px solid #d5dbe2;background:#f4f5f7;color:#9ba4ae;text-align:center">-</td>';
        if (r.status === 'OFF') return '<td style="border:1px solid #d5dbe2;text-align:center;background:#c9ced6;color:#3b424c;font-weight:bold">OFF</td>';
        if (r.status === 'DEFROST') return '<td style="border:1px solid #d5dbe2;text-align:center;background:#f5d547;color:#4a3b00;font-weight:bold">' + (r.suhu == null ? '' : r.suhu.toFixed(1) + ' ') + 'DEF</td>';
        const bad = r.status === 'TINGGI';
        return '<td style="border:1px solid #d5dbe2;text-align:center;' + (bad ? 'background:#fbe3e0;color:#b3261e;font-weight:bold' : '') + '">' + r.suhu.toFixed(1) + '</td>';
      }).join('') + '</tr>';
    });
    html += '</table>';
  });
  html += '<p style="margin-top:14px"><a href="' + WEB_URL + '#laporan">Buka laporan lengkap di Jaga.in</a></p></div>';
  MailApp.sendEmail({ to: to.join(','), subject: 'Jaga.in · Laporan Suhu ' + tgl.split('-').reverse().join('/'), htmlBody: html });
  return 'Terkirim ke ' + to.join(', ');
}

/* ------------------------------------------------------------------ catatan teknisi (suhu + pressure, Pagi / Sore) */
// Permintaan Rifajar 24/12/2026, dari form kertas teknisi. Data mentah di tab "Log Teknisi Data",
// tampilan per tanggal (format form kertas) di tab "Log Teknisi".
const TEK_HEAD = ['Waktu Scan', 'Tanggal', 'Sesi', 'Cabang', 'Kode', 'Mesin', 'Status', 'Suhu (°C)', 'Pressure High', 'Pressure Low', 'Teknisi', 'Email', 'Keterangan'];
const TEK_STATUS = { On: 'ON', Off: 'OFF', Defrost: 'DEFROST', Perbaikan: 'PERBAIKAN' };
const TEK_BLOCK = 16;   // judul, tanggal, 2 header, s/d 10 mesin, control, kosong
function tekData_() {
  const ss = ss_();
  let sh = ss.getSheetByName('Log Teknisi Data');
  if (!sh) {
    sh = ss.insertSheet('Log Teknisi Data');
    sh.getRange(1, 1, 1, TEK_HEAD.length).setValues([TEK_HEAD]).setFontWeight('bold').setBackground('#2c7a91').setFontColor('#ffffff');
    sh.setFrozenRows(1); sh.setTabColor('#2c7a91');
    sh.getRange('B:B').setNumberFormat('yyyy-mm-dd');
    sh.getRange('I:J').setNumberFormat('@');
  }
  return sh;
}
function tekRows_(tgl, cabang) {
  const sh = tekData_(), n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, 13).getValues().map((r, i) => ({ row: i + 2,
    waktu: r[0] instanceof Date ? Utilities.formatDate(r[0], TZ, 'yyyy-MM-dd HH:mm') : String(r[0]),
    tgl: r[1] instanceof Date ? Utilities.formatDate(r[1], TZ, 'yyyy-MM-dd') : String(r[1]),
    sesi: String(r[2]), cabang: String(r[3]), kode: String(r[4]), mesin: String(r[5]), status: String(r[6]),
    suhu: r[7] === '' ? null : Number(r[7]), high: String(r[8]), low: String(r[9]), teknisi: String(r[10]), email: String(r[11]), ket: String(r[12]) }))
    .filter(x => x.tgl === tgl && (!cabang || cabang === 'Semua' || x.cabang === cabang));
}
function addTek(d, u) {
  d = d || {};
  need_(u, ROLES);
  const m = machines_(true).find(x => x.token && x.token === txt_(d.token, 40));
  if (!m) throw new Error('QR tidak dikenal. Scan ulang stiker di mesin.');
  const st = TEK_STATUS[txt_(d.status, 12)] || 'ON';
  const sesi = txt_(d.sesi, 5) === 'Sore' ? 'Sore' : 'Pagi';
  const kosong = d.suhu == null || String(d.suhu).trim() === '';
  const suhu = kosong ? NaN : Number(String(d.suhu).replace(',', '.'));
  if (!(st === 'OFF' && kosong) && (kosong || !isFinite(suhu) || suhu < -60 || suhu > 60)) throw new Error('Suhu tidak valid (antara -60 dan 60 °C).');
  const pr = v => txt_(v, 12);
  const tek = txt_(d.teknisi, 60) || u.nama;
  if (!tek) throw new Error('Nama teknisi wajib diisi.');
  const now = new Date(), tgl = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = tekData_(), row = sh.getLastRow() + 1;
    sh.getRange(row, 1, 1, 13).setValues([[now, isoToDate_(tgl), sesi, m.cabang, m.kode, m.nama, st,
      isFinite(suhu) ? Math.round(suhu * 10) / 10 : '', pr(d.high), pr(d.low), tek, u.email, txt_(d.ket, 300)]]);
    SpreadsheetApp.flush();
    try { renderTek_(m.cabang, tgl); } catch (e) { console.error('renderTek_ ' + e); }
    return { row: row, tgl: tgl, sesi: sesi, mesin: m.nama, cabang: m.cabang, status: st };
  } finally { lock.releaseLock(); }
}
function getTek(tgl, cabang, u) {
  tgl = txt_(tgl, 10); isoToDate_(tgl);
  return { tgl: tgl, rows: tekRows_(tgl, txt_(cabang, 40)), today: Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd') };
}
const TEK_PAGI = '#fff4dc', TEK_SORE = '#e8efff';   // warna pudar kolom Pagi / Sore
function tekCell_(x, base) {
  if (!x) return ['', base, '#202124'];
  const v = x.suhu == null ? '' : fmt1_(x.suhu);
  if (x.status === 'OFF') return [v ? v + ' OFF' : 'OFF', '#c9ced6', '#3b424c'];
  if (x.status === 'DEFROST') return [v + ' DEF', '#f5d547', '#4a3b00'];
  if (x.status === 'PERBAIKAN') return [v + ' PRB', '#f1dcf5', '#7b2d8e'];
  return [v, base, '#202124'];
}
// Tulis ulang satu blok tanggal di tab "Log Teknisi" (format form kertas).
function renderTek_(cabang, tgl) {
  const ms = machines_(false).filter(m => m.aktif && m.cabang === cabang).slice(0, TEK_BLOCK - 6);
  if (!ms.length) return;
  const ss = ss_();
  let sh = ss.getSheetByName('Log Teknisi');
  if (!sh) {
    sh = ss.insertSheet('Log Teknisi');
    sh.setColumnWidth(1, 120); sh.setColumnWidths(2, 6, 78); sh.setColumnWidth(8, 360); sh.setTabColor('#2c7a91');
  }
  const W = 8, dTxt = tgl.split('-').reverse().join('/');
  const HR = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const hari = HR[Number(Utilities.formatDate(isoToDate_(tgl), TZ, 'u')) % 7];
  const key = cabang.toUpperCase() + ' · ' + dTxt;
  let r0 = 0, last = sh.getLastRow();
  if (last > 0) {
    const a = sh.getRange(1, 1, last, 1).getDisplayValues();
    let lastT = 0;
    for (let i = 0; i < a.length; i++) if (/^CATATAN TEKNISI/.test(a[i][0])) { lastT = i + 1; if (a[i][0].indexOf(key) >= 0) { r0 = i + 1; break; } }
    if (!r0) r0 = lastT ? Math.max(lastT + TEK_BLOCK, last + 2) : last + 2;
  }
  if (!r0) r0 = 1;
  const rows = tekRows_(tgl, cabang);
  const pick = (kode, sesi) => rows.filter(x => x.kode === kode && x.sesi === sesi).pop();
  const vals = [], bg = [], fc = [], fw = [];
  const fill = x => Array(W).fill(x);
  const row = (v, b, c, w) => { vals.push(v); bg.push(b); fc.push(c); fw.push(w); };
  row(['CATATAN TEKNISI · ' + key].concat(Array(W - 1).fill('')), fill('#2c7a91'), fill('#ffffff'), fill('bold'));
  row(['Hari & Tanggal', hari + ', ' + dTxt].concat(Array(W - 2).fill('')), fill('#fff8e1'), fill('#202124'), fill('bold'));
  const hc = (a, p, s) => [a, p, p, p, s, s, s, a];
  row(['Daftar Mesin Unit', 'Pagi', '', '', 'Sore', '', '', 'Keterangan'], hc('#5f6368', '#b7791f', '#3b5bab'), fill('#ffffff'), fill('bold'));
  row(['', 'High', 'Low', 'Suhu °C', 'High', 'Low', 'Suhu °C', ''], hc('#80868b', '#d69e2e', '#5a7bd0'), fill('#ffffff'), fill('bold'));
  const tp = [], ts = [];
  ms.forEach(m => {
    const p = pick(m.kode, 'Pagi'), s = pick(m.kode, 'Sore'), cp = tekCell_(p, TEK_PAGI), cs = tekCell_(s, TEK_SORE);
    const ket = [p && p.ket ? 'Pagi: ' + p.ket : '', s && s.ket ? 'Sore: ' + s.ket : ''].filter(String).join('; ');
    if (p && p.teknisi && tp.indexOf(p.teknisi) < 0) tp.push(p.teknisi);
    if (s && s.teknisi && ts.indexOf(s.teknisi) < 0) ts.push(s.teknisi);
    row([m.nama, p ? p.high : '', p ? p.low : '', cp[0], s ? s.high : '', s ? s.low : '', cs[0], ket],
      ['#ffffff', TEK_PAGI, TEK_PAGI, cp[1], TEK_SORE, TEK_SORE, cs[1], '#ffffff'],
      ['#202124', '#202124', '#202124', cp[2], '#202124', '#202124', cs[2], '#202124'],
      ['bold', 'normal', 'normal', 'bold', 'normal', 'normal', 'bold', 'normal']);
  });
  row(['Control :', 'Pagi: ' + (tp.join(', ') || '-'), '', '', 'Sore: ' + (ts.join(', ') || '-'), '', '', ''], ['#f1f3f4', TEK_PAGI, TEK_PAGI, TEK_PAGI, TEK_SORE, TEK_SORE, TEK_SORE, TEK_SORE], fill('#202124'), fill('bold').map((x, i) => i ? 'normal' : x));
  while (vals.length < TEK_BLOCK) row(fill(''), fill('#ffffff'), fill('#202124'), fill('normal'));
  if (sh.getMaxRows() < r0 + TEK_BLOCK) sh.insertRowsAfter(sh.getMaxRows(), r0 + TEK_BLOCK - sh.getMaxRows() + 50);
  const rg = sh.getRange(r0, 1, TEK_BLOCK, W);
  rg.breakApart(); rg.setBorder(false, false, false, false, false, false);
  rg.setNumberFormat('@');
  rg.setValues(vals).setBackgrounds(bg).setFontColors(fc).setFontWeights(fw)
    .setHorizontalAlignment('center').setVerticalAlignment('middle').setFontFamily('Arial').setFontSize(10);
  const n = ms.length;
  sh.getRange(r0, 1, 1, W).merge().setFontSize(12);
  sh.getRange(r0 + 1, 2, 1, W - 1).merge().setHorizontalAlignment('left');
  sh.getRange(r0 + 2, 1, 2, 1).merge(); sh.getRange(r0 + 2, 8, 2, 1).merge();
  sh.getRange(r0 + 2, 2, 1, 3).merge(); sh.getRange(r0 + 2, 5, 1, 3).merge();
  sh.getRange(r0 + 4, 1, n + 1, 1).setHorizontalAlignment('left');
  sh.getRange(r0 + 4, 8, n, 1).setHorizontalAlignment('left').setFontSize(9);
  sh.getRange(r0 + 4 + n, 2, 1, 3).merge().setHorizontalAlignment('left');
  sh.getRange(r0 + 4 + n, 5, 1, 4).merge().setHorizontalAlignment('left');
  sh.getRange(r0 + 2, 1, n + 3, W).setBorder(true, true, true, true, true, true, '#9aa0a6', SpreadsheetApp.BorderStyle.SOLID);
}

/* ------------------------------------------------------------------ JSON API */
const API_FNS = {
  init: (a, u) => init(u),
  resolve: (a, u) => resolve(a[0]),
  addLog: (a, u) => addLog(a[0], u),
  deleteLog: (a, u) => deleteLog(a[0], a[1], u),
  getReport: (a, u) => getReport(a[0], a[1], u),
  getSummary: (a, u) => getSummary(a[0], a[1], u),
  addReview: (a, u) => addReview(a[0], a[1], a[2], u),
  getQr: (a, u) => getQr(u),
  regenQr: (a, u) => regenQr(a[0], u),
  addTek: (a, u) => addTek(a[0], u),
  getTek: (a, u) => getTek(a[0], a[1], u)
};

function doGet() {
  return HtmlService.createHtmlOutput('<p style="font:16px sans-serif;padding:20px">Server Jaga.in aktif. Buka <a href="' + WEB_URL + '">' + WEB_URL + '</a>.</p>').setTitle('Jaga.in');
}
function doPost(e) {
  let body;
  try { body = JSON.parse(e && e.postData ? e.postData.contents : '{}'); }
  catch (err) { return json_({ ok: false, error: 'Bad request.' }); }
  let email;
  try { email = verifyToken_(String(body.token || '')); }
  catch (err) { return json_({ ok: false, auth: true, error: err.message }); }
  let u;
  try { u = user_(email); } catch (err) { return json_({ ok: false, error: err.message }); }
  if (!u) return json_({ ok: false, auth: true, denied: true, error: email + ' belum terdaftar. Minta admin menambahkannya di tab Users.' });
  const fn = API_FNS[String(body.fn || '')];
  if (!fn) return json_({ ok: false, error: 'Unknown action.' });
  try { return json_({ ok: true, result: fn(Array.isArray(body.args) ? body.args : [], u), email: email }); }
  catch (err) { return json_({ ok: false, error: err && err.message ? err.message : String(err) }); }
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function verifyToken_(tok) {
  if (!tok || tok.length > 4096) throw new Error('Silakan login.');
  const clientId = props_().getProperty('OAUTH_CLIENT_ID');
  if (!clientId) throw new Error('Server belum disiapkan: script property OAUTH_CLIENT_ID belum diisi.');
  const key = 'tok:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, tok));
  const cache = CacheService.getScriptCache(), hit = cache.get(key);
  if (hit) return hit;
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(tok), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Login sudah kedaluwarsa. Silakan login lagi.');
  const t = JSON.parse(res.getContentText()), now = Math.floor(Date.now() / 1000), exp = Number(t.exp) || 0;
  if (t.aud !== clientId) throw new Error('Login untuk aplikasi lain.');
  if (['accounts.google.com', 'https://accounts.google.com'].indexOf(t.iss) < 0) throw new Error('Login tidak valid.');
  if (String(t.email_verified) !== 'true' || !t.email) throw new Error('Email Google belum terverifikasi.');
  if (exp <= now + 30) throw new Error('Login sudah kedaluwarsa. Silakan login lagi.');
  const email = String(t.email).toLowerCase();
  cache.put(key, email, Math.min(exp - now - 30, 3000));
  return email;
}

function testSetup() {
  const out = [];
  const cid = props_().getProperty('OAUTH_CLIENT_ID');
  out.push('OAUTH_CLIENT_ID: ' + (cid ? 'OK' : 'BELUM DIISI'));
  try { const ss = ss_(); out.push('Spreadsheet: OK ' + ss.getUrl()); } catch (e) { out.push('Spreadsheet: ' + e.message); }
  try { out.push('Mesin: ' + machines_(false).length + ' titik'); } catch (e) { out.push('Mesin: GAGAL ' + e.message); }
  try { out.push('Log: ' + Math.max(tab_('Log').getLastRow() - 1, 0) + ' catatan'); } catch (e) { out.push('Log: GAGAL ' + e.message); }
  try { out.push('Slot sekarang: ' + JSON.stringify(nowSlot_())); } catch (e) { out.push('Slot: GAGAL ' + e.message); }
  out.push('Pemilik (Admin): ' + Session.getEffectiveUser().getEmail());
  Logger.log(out.join('\n'));
  return out.join('\n');
}
