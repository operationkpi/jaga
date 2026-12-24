/* Jaga.in - teks laporan suhu untuk WhatsApp (dipakai halaman web; bisa diuji di Node). */
(function (root) {
  const ROM = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10 };
  // "CT I" -> "CT1", "CS II - M I" -> "CS2M1"
  function shortName(n) {
    return String(n).replace(/\b(X|IX|VIII|VII|VI|V|IV|III|II|I)\b/g, r => ROM[r]).replace(/[^A-Za-z0-9]/g, '').slice(0, 6);
  }
  function fmt(v) { return (v > 0 ? '+' : '') + Number(v).toFixed(1).replace('.', ','); }
  function pad(s, n) { s = String(s); return s.length >= n ? s : ' '.repeat(n - s.length) + s; }
  const BL = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  function nextIso(iso) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }
  function dmy(iso) { return iso.split('-').reverse().join('/'); }
  const early = h => +h.slice(0, 2) < 9;
  function tglNice(iso) { const p = iso.split('-'); return +p[2] + ' ' + BL[+p[1] - 1] + ' ' + p[0]; }

  /**
   * o = { cabang, tgl (yyyy-mm-dd), mesin:[{kode,nama,jenis}], logs:[{kode,jam,suhu,status,ket,mesin}],
   *       hours:['15:00',...], passed:(jam)=>bool, reviews:[{nama,catatan}], url }
   * Sel: angka suhu, "!" = di atas batas, "TI" = Tidak Isi (jam sudah lewat tanpa catatan), "." = belum waktunya.
   */
  function waReport(o) {
    const L = [];
    L.push('*REPORT SUHU · ' + o.cabang.toUpperCase() + '*');
    L.push('Tanggal ' + tglNice(o.tgl) + ' 15:00 s/d ' + tglNice(nextIso(o.tgl)) + ' 08:00');
    const cell = (k, h) => { const a = o.logs.filter(l => l.kode === k && l.jam === h); return a.length ? a[a.length - 1] : null; };
    const groups = [];
    o.mesin.forEach(m => { let g = groups.find(x => x.jenis === m.jenis); if (!g) groups.push(g = { jenis: m.jenis, ms: [] }); g.ms.push(m); });
    let exp = 0, fill = 0; const ti = [], high = [];
    groups.forEach(g => {
      const w = Math.max(5, ...g.ms.map(m => shortName(m.nama).length)) + 1;
      L.push('', '_' + g.jenis + '_');
      const rows = ['Jam' + g.ms.map(m => pad(shortName(m.nama), w)).join('')];
      let sep = false;
      o.hours.forEach(h => {
        const done = o.passed(h);
        const cs = g.ms.map(m => {
          const c = cell(m.kode, h);
          if (c) { if (done) { exp++; fill++; } if (c.status === 'TINGGI') high.push(c); return c.status === 'OFF' ? 'OFF' : (c.suhu == null ? '' : fmt(c.suhu)) + (c.status === 'TINGGI' ? '!' : c.status === 'DEFROST' ? 'D' : ''); }
          if (done) { exp++; ti.push(m.nama + ' ' + h); return 'TI'; }
          return '.';
        });
        if (cs.every(c => c === '.')) return;
        if (early(h) && !sep) { sep = true; rows.push('-- ' + dmy(nextIso(o.tgl)).slice(0, 5) + ' --'); }
        rows.push(h.slice(0, 2) + ' ' + cs.map(c => pad(c, w)).join(''));
      });
      L.push('```' + rows.join('\n') + '```');
    });
    L.push('', 'Keterangan: ! = di atas batas suhu, D = defrost, OFF = mesin off, TI = Tidak Isi');
    L.push('', '*Ringkasan*');
    L.push('Kepatuhan patroli: ' + (exp ? Math.round(fill / exp * 100) + '% (' + fill + '/' + exp + ')' : '- (jam patroli belum mulai)'));
    L.push('Tidak Isi: ' + ti.length + ' titik-jam');
    L.push('Suhu tinggi: ' + high.length);
    const hm = {};
    high.forEach(x => { const a = hm[x.mesin] = hm[x.mesin] || []; a.push(x); });
    Object.keys(hm).forEach(k => { const a = hm[k], mx = a.reduce((t, x) => x.suhu > t.suhu ? x : t);
      L.push('- ' + k + ': ' + a.length + 'x, tertinggi ' + fmt(mx.suhu) + ' °C jam ' + mx.jam); });
    const notes = o.logs.filter(l => l.ket && l.status !== 'TINGGI');
    if (notes.length) { L.push('', '*Catatan petugas*'); notes.forEach(x => L.push('- ' + x.jam + ' ' + x.mesin + ': ' + x.ket)); }
    const rv = o.reviews || [];
    L.push('', rv.length ? '✅ Checked: ' + rv.map(r => r.nama + (r.catatan ? ' (' + r.catatan + ')' : '')).join('; ') : 'Checked maintenance: belum');
    if (o.url) L.push('', 'Detail: ' + o.url);
    return L.join('\n');
  }
  /**
   * Gambar laporan (seperti form Report Suhu) di canvas, untuk dikirim ke WhatsApp.
   * o sama seperti waReport. Mengembalikan <canvas>.
   */
  function drawReport(o, doc) {
    doc = doc || document;
    const ms = o.mesin, n = ms.length, S = 2;
    const wH = 96, wC = n > 4 ? 78 : 92, wP = 118, wK = 250, rh = 26;
    const W = wH + wC * n + wP + wK + 24, top = 92;
    const notes = [];
    const cell = (k, h) => { const a = o.logs.filter(l => l.kode === k && l.jam === h); return a.length ? a[a.length - 1] : null; };
    const rows = o.hours.map(h => {
      const cs = ms.map(m => cell(m.kode, h));
      const pet = [...new Set(cs.filter(Boolean).map(c => c.petugas).filter(Boolean))].join(', ');
      const ket = cs.filter(c => c && c.ket).map(c => c.mesin + ': ' + c.ket).join('; ');
      return { h, cs, pet, ket, done: o.passed(h) };
    });
    let exp = 0, fill = 0, hi = 0;
    rows.forEach(r => r.cs.forEach(c => { if (r.done) { exp++; if (c) fill++; } if (c && c.status === 'TINGGI') hi++; }));
    const H = top + rh * 2 + rh * rows.length + rh + 70;
    const cv = doc.createElement('canvas'); cv.width = W * S; cv.height = H * S;
    const x = cv.getContext('2d'); x.scale(S, S);
    const F = (w, sz) => w + ' ' + sz + 'px Arial, Helvetica, sans-serif';
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
    // judul
    x.fillStyle = '#e0483b'; x.fillRect(12, 12, W - 24, 38);
    x.fillStyle = '#fff'; x.font = F('bold', 20); x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('REPORT SUHU · ' + o.cabang.toUpperCase(), W / 2, 31);
    x.textAlign = 'left'; x.fillStyle = '#202124'; x.font = F('bold', 14);
    x.fillText('TANGGAL  ' + dmy(o.tgl) + '  s/d  ' + dmy(nextIso(o.tgl)), 14, 68);
    x.font = F('', 12); x.fillStyle = '#5f6368'; x.textAlign = 'right';
    x.fillText('Jaga.in · PT KPI · jam 15:00 s/d 08:00 · isi 1x per jam', W - 14, 68);
    const box = (bx, by, bw, bh, bg, txt, font, col, align) => {
      if (bg) { x.fillStyle = bg; x.fillRect(bx, by, bw, bh); }
      x.strokeStyle = '#d5d9de'; x.lineWidth = 1; x.strokeRect(bx + .5, by + .5, bw, bh);
      if (txt == null || txt === '') return;
      x.fillStyle = col || '#202124'; x.font = font || F('', 13); x.textAlign = align || 'center'; x.textBaseline = 'middle';
      let t = String(txt); const max = bw - 10;
      while (x.measureText(t).width > max && t.length > 3) t = t.slice(0, -2);
      if (t !== String(txt)) t = t.slice(0, -1) + '…';
      x.fillText(t, align === 'left' ? bx + 6 : bx + bw / 2, by + bh / 2 + 1);
    };
    // header
    let cx = 12, y = top - 12;
    box(cx, y, wH, rh * 2, '#f4a7a0', 'WAKTU', F('bold', 13)); cx += wH;
    box(cx, y, wC * n, rh, '#f4a7a0', 'PENYIMPANAN', F('bold', 13));
    ms.forEach((m, i) => box(cx + wC * i, y + rh, wC, rh, '#f8cbc6', m.nama, F('bold', 12)));
    cx += wC * n;
    box(cx, y, wP, rh * 2, '#f4a7a0', 'PETUGAS', F('bold', 13)); cx += wP;
    box(cx, y, wK, rh * 2, '#f4a7a0', 'KETERANGAN', F('bold', 13));
    y += rh * 2;
    rows.forEach(r => {
      cx = 12;
      box(cx, y, wH, rh, (o.rut && !o.rut(r.h)) ? '#eceff1' : early(r.h) ? '#f9d6d2' : '#fce8e6', (early(r.h) ? dmy(nextIso(o.tgl)).slice(0, 5) + ' ' : '') + r.h, F('bold', 13)); cx += wH;
      r.cs.forEach(c => {
        if (c) {
          const bad = c.status === 'TINGGI';
          if (c.status === 'OFF') box(cx, y, wC, rh, '#c9ced6', 'OFF', F('bold', 13), '#3b424c');
          else if (c.status === 'DEFROST') box(cx, y, wC, rh, '#f5d547', (c.suhu == null ? '' : fmt(c.suhu) + ' ') + 'DEF', F('bold', 12), '#4a3b00');
          else box(cx, y, wC, rh, bad ? '#fbe3e0' : null, fmt(c.suhu), F(bad ? 'bold' : '', 14), bad ? '#b3261e' : '#202124');
        } else if (r.done) box(cx, y, wC, rh, '#fff4e0', 'Tidak Isi', F('italic', 11), '#b06000');
        else box(cx, y, wC, rh, null, '');
        cx += wC;
      });
      box(cx, y, wP, rh, null, r.pet, F('', 11)); cx += wP;
      box(cx, y, wK, rh, null, r.ket, F('', 11), '#202124', 'left');
      y += rh;
    });
    // checked
    const rv = o.reviews || [];
    box(12, y, wH, rh, '#1f9a62', 'CHECKED', F('bold', 12), '#fff');
    box(12 + wH, y, W - 24 - wH, rh, null, rv.length ? '✓ ' + rv.map(r => r.nama + (r.waktu ? ' · ' + r.waktu : '') + (r.catatan ? ' · ' + r.catatan : '')).join('; ') : 'Belum direview maintenance',
      F('bold', 12), rv.length ? '#16794a' : '#9ba4ae', 'left');
    y += rh + 22;
    x.textAlign = 'left'; x.font = F('bold', 13); x.fillStyle = '#202124';
    const nlog = rows.reduce((t, r) => t + r.cs.filter(Boolean).length, 0);
    x.fillText('Kepatuhan patroli ' + (exp ? Math.round(fill / exp * 100) + '% (' + fill + '/' + exp + ')' : '- (jam patroli belum mulai)') + '   ·   Catatan ' + nlog + '   ·   Tidak Isi ' + (exp - fill) + '   ·   Suhu tinggi ' + hi, 14, y);
    x.font = F('', 11); x.fillStyle = '#5f6368';
    x.fillText('Jam 00:00 s/d 08:00 = tanggal ' + dmy(nextIso(o.tgl)) + '. Merah = di atas batas suhu, kuning = defrost, abu-abu = mesin off / jam di luar jadwal. Tidak Isi = jam cek rutin lewat tanpa catatan. Dibuat ' + (o.dibuat || ''), 14, y + 20);
    return cv;
  }
  root.JagaWA = { waReport, shortName, drawReport };
  if (typeof module !== 'undefined') module.exports = root.JagaWA;
})(typeof window !== 'undefined' ? window : globalThis);
