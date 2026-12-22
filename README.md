# Jaga.in: Security (web)

Web untuk security PT KPI cabang **Banda Aceh** dan **Lhokseumawe**: patroli setiap jam dengan scan QR di
setiap mesin, lalu catat suhu yang tampil di display. Maintenance melihat laporan per jam dan memberi paraf review.
Cara kerjanya sama seperti Servis.in, Potong.in dan Pantau.in: halaman `index.html` di GitHub Pages,
server `apps-script/Code.gs` di Google Apps Script yang membaca dan menulis Google Sheet.

Alamat web: **https://operationkpi.github.io/jaga/**

## Sudah terpasang (19 Des 2026)
- Apps Script: project **Jaga.in - Server Security** di akun factory.ptkpi (script.google.com/u/1).
- Web app: `https://script.google.com/macros/s/AKfycbwaWO9RYlDG-HIL-Hn9CQYGlZvrqaQfKbSAmE0xCM-ETk6FU-Tzk9baFqRsJyT8SxZY/exec` (sudah diisi di API_URL).
- Sheet: https://docs.google.com/spreadsheets/d/1wMuZF3lqx4jQcqh5qBM4sZBOvxU_GZTzSInu2ONnNxY/edit

## Menu
- **Scan**: buka kamera, scan QR mesin, isi suhu (tanda minus sudah aktif), kondisi, nama petugas. Jam patroli dihitung
  otomatis dari jam server (menit 30 ke atas masuk jam berikutnya), jadi tidak bisa diisi mundur. Panel kanan menunjukkan
  titik yang sudah dan belum dipatroli di jam ini.
- **Laporan suhu**: tabel seperti form Report Suhu kertas (jam x mesin) per cabang per tanggal. Tanggal laporan = jam 09:00
  sampai 08:59 besok (satu shift malam utuh). Merah = di atas batas suhu mesin, kuning = jam wajib patroli yang terlewat.
  Tombol Bagikan ke WhatsApp (teks siap kirim ke grup KPI - Maintenance), Cetak, dan Review maintenance (paraf "Checked").
- **Ringkasan**: kepatuhan patroli per hari, jumlah suhu tinggi, suhu min/maks/rata-rata per mesin (7/14/30 hari).
- **Titik QR** (Admin): label QR per mesin untuk dicetak dan ditempel. QR berisi kode rahasia, jadi suhu hanya bisa
  dicatat setelah scan di tempat. Tombol Buat QR baru membatalkan label lama.

## Aturan isi (22 Des 2026)
- Waktu isi 60 menit: scan 21:00-21:59 masuk jam 21:00. Satu mesin hanya bisa diisi 1x per jam.
- Jam patroli yang sudah lewat tanpa catatan ditulis **Tidak Isi** (web, sheet, WhatsApp).
- Tab **Log BNA** dan **Log LSM**: satu blok per tanggal seperti form Report Suhu kertas (jam x mesin, Petugas,
  Keterangan, CHECKED). Ditulis ulang otomatis setiap ada catatan/review, dan tiap jam oleh pemicu `segarkanLog`
  (pasang sekali dengan menjalankan `pasangJadwal`).
- Tombol **Kirim gambar ke WhatsApp** (menu Laporan suhu): membuat gambar laporan; di HP membuka menu bagikan
  (pilih WhatsApp > grup), di laptop gambar terunduh. **Kirim teks** = versi teks.

## Google Sheet "Jaga.in - Patroli & Suhu Security" (dibuat otomatis oleh fungsi setup)
- **Mesin**: Kode, Cabang, Nama, Jenis, Suhu Maks (°C), Aktif, Token QR. Isi awal dari form kertas: Banda Aceh CT I-V,
  CS I, CS II M I, CS II M II; Lhokseumawe CS I-III. Batas awal 0 °C (harus minus); ubah per mesin kalau perlu.
- **Log**: satu baris per scan (Waktu Scan, Tanggal Laporan, Jam, Cabang, Kode, Mesin, Suhu, Status, Petugas, Email, Keterangan).
- **Review**: paraf maintenance per tanggal dan cabang.
- **Users**: Email, Nama, Peran (Security / Maintenance / Admin), Cabang. Pemilik script selalu Admin.

## Pasang Apps Script (satu kali)
1. https://script.google.com > **New project**, nama `Jaga.in - Server Security`. Tempel isi `apps-script/Code.gs`, simpan.
2. **Project Settings > Script properties**: `OAUTH_CLIENT_ID` = `504185838603-hnatj6j8iaqldfai0uv8p1l3jgrs5v6l.apps.googleusercontent.com`.
3. Pilih fungsi `setup`, **Run**, izinkan akses. Execution log menampilkan alamat sheet baru.
4. **Deploy > New deployment > Web app**: Execute as **Me**, Who has access **Anyone**. Salin URL `/exec`.
5. Isi `API_URL` di `index.html` dengan URL itu.
6. Opsional: jalankan `pasangJadwal` sekali untuk email laporan kemarin ke semua Maintenance/Admin setiap hari sekitar 08:30 WIB.

Perubahan server nanti: tempel Code.gs baru, **Deploy > Manage deployments > pensil > New version > Deploy** (URL tetap).

## Keamanan
- Semua permintaan wajib login Google. Sejak 22 Des 2026 semua akun Google boleh masuk tanpa didaftarkan (dianggap Security: scan, catat, lihat laporan, review). Tab Users hanya untuk nama, cabang default, dan peran Admin (cetak QR).
- Token QR tidak pernah dikirim ke Security; hanya Admin yang bisa melihat dan mencetaknya.
- Catatan hanya bisa dibatalkan oleh orang yang sama dalam 15 menit.
