# Kodomo — Pencatat Amalan (Google Apps Script)

Web app GAS tanpa build step: teman-teman mencatat Pahala/Dosa dan transfer; Google Sheet
jadi basis datanya. Disinkronkan lewat clasp; GitHub Actions auto-`clasp push -f` pada
setiap push ke `main`.

Detail arsitektur & alasan desain: **[PROJECT.md](PROJECT.md)**.
Kelemahan yang diketahui (keamanan, utang teknis): **[GAPS.md](GAPS.md)** — baca sebelum
menyentuh `submitAmalan` atau apa pun soal roster.

## Alur wajib — GIT SUMBER KEBENARAN, BUKAN GAS

Repo ini diedit dari banyak tempat. Actions men-deploy setiap push ke `main`, jadi
**perubahan yang hanya di-`clasp push` tanpa di-commit akan tertimpa deploy berikutnya**
(pernah terjadi: modul logo 3D hilang dari produksi).

1. Sebelum edit: `git fetch origin` lalu rekonsiliasi dengan `origin/main`.
2. Setelah edit: commit + `git push origin main`. Actions men-deploy sendiri.
3. `clasp push -f` manual hanya SETELAH langkah 2, tidak pernah menggantikannya.

## Peta berkas — buka yang relevan saja, jangan semuanya

**Server (`.js` → `.gs`).** Semua berbagi satu namespace global; tidak ada import.

| Berkas | Isi |
|---|---|
| `Code.js` | konstanta bersama, `doGet` + `include`, `setupSheets`, `getSheet_`, `getAnggota`, helper foto & nominal |
| `Amalan.js` | `submitAmalan`, `submitAmalanBatch`, baris infaq KAS otomatis |
| `Dasbor.js` | `getDashboardData` + `deretHarian_` (deret grafik) |
| `Resto.js` | deteksi nama resto, statistik harga (80% terbaru → 80% tengah), cache sheet `Resto`, `refreshResto`/`adminHitungResto`/`tambahResto`/`hapusResto`/`debugResto` |
| `Struk.js` | baca struk/bukti transfer via Gemini + alias nama OCR |
| `Laporan.js` | `getLaporanBulanan` |
| `Kopdos.js` | katalog belanja (`KATALOG_KOPDOS`) + `submitBelanja` |
| `Infaq.js` | `getInfaqMap_` / `saveInfaqMap` (kolom C sheet Anggota) |
| `Pesanan.js` | invoice GrabFood → sheet `Pesanan` → dibagi per orang dengan rumus Grab (`parseInvoiceGrab`, `simpanPesanan`, `abaikanPesanan`, `hitungBagiPesanan_`) |
| `WaBot.js` | `doPost` ber-token untuk bot WhatsApp `wa-bukti-transfer`: nomor WA (kolom D Anggota) → nama, bukti dibaca `parseStruk`, Pahala langsung masuk; setiap kiriman dicatat di sheet `WA Log` (terbaru di atas) |
| `PesananGofood.js` | unggah struk GoFood (1–3 screenshot) → `parseStrukGofood` → pesanan `menunggu` yang sama dengan Grab; ID cadangan `GF-…` bila ID pesanan tak terlihat |
| `PesananEmail.js` | penjemputan invoice dari Gmail, Sen–Kam 15.00 WIB + tombol "Ambil invoice Grab" (`jemputInvoiceGmail`, `jemputInvoiceSekarang`, `pasangPemicuInvoice`) |
| `TopUp.js` | verifikasi top-up: bukti TF dicocokkan dengan notifikasi dana masuk bank di Gmail (`ajukanTopUp`, `prosesTopUpMenunggu`, `pasangPemicuTopUp`), sheet `TopUp` & `Mutasi`; mode admin ber-PIN (`adminDaftarTopUp`, `adminPutuskanTopUp`) |

**Frontend.** `Index.html` cuma kerangka berisi `<?!= include('...') ?>`.

| Berkas | Isi |
|---|---|
| `StyleBase` | reset + variabel `:root` (tema gelap) |
| `StyleTema` | tema terang, tema Merah Putih, hujan bendera |
| `StyleUi` | header, tombol, kartu statistik, grid, form, tabs, modal Rekening & Kopdos |
| `StyleBoard` | leaderboard, riwayat, modal statistik/grafik |
| `StyleEfek` | koin perayaan, loader, toast, kutipan ayat, responsif |
| `StyleTutorial` / `StyleLaporan` | tur, review struk + halaman A4 |
| `BodyUtama` | markup aplikasi (termasuk semua modal) |
| `JsInti` | state global, `fmt`/`esc`, animasi angka, input nominal, toggle tipe, modal Rekening |
| `JsPapan` | tabs, toast, baris riwayat, avatar, panel expand, papan Leaderboard/Gold/Kas/Resto, modal statistik |
| `JsGrafik` | grafik garis saldo harian (SVG) |
| `JsGelembung` + `StyleGelembung` | leaderboard gelembung ala cryptobubbles (fisika DOM sendiri, seret/ketuk), pemilih mode 🫧 Gelembung / ☰ Daftar |
| `JsAplikasi` | `render(data)` + submit form |
| `JsKopdos` / `JsStruk` / `JsLaporan` | katalog belanja, upload & review struk, penyusunan PDF |
| `JsPesanan` + `StylePesanan` | Pesanan Masuk: unggah invoice Grab / struk GoFood, layar bagi (ketuk orang → ketuk menu) |
| `JsAdmin` + `StyleAdmin` | Mode Admin (🔐 di header): daftar top-up 30 hari, tandai terkonfirmasi email, Setujui/Tolak, tombol hitung ulang harga resto |
| `JsTema` | siklus tema + hujan bendera |
| `JsEfek` | trail kursor, hujan uang, pemutar suara (`playSfx`; `SFX_ALIAS` untuk ganti klip musiman, kini kosong) |
| `JsAyat` / `JsMuatAwal` / `JsTutorial` / `JsLogo3D` | pita ayat, panggilan dasbor pertama, tur, logo 3D |

Peta visual (alur `doGet` + siapa memanggil siapa):
<https://claude.ai/code/artifact/e8153830-e77b-4cfe-a08f-735a6c20a904>

## Verifikasi tanpa deploy

```bash
node tools/render.cjs [keluar.html]   # jahit Index + include jadi satu dokumen
node tools/smoke.cjs                  # jalankan halaman itu di Chromium (butuh playwright)
node tools/uji-bagi.cjs               # rumus bagi pesanan Grab: klien = server, order nyata, 2000 acak
```

`smoke.cjs` memalsukan `google.script.run`, jadi UI bisa diuji tanpa Google: halaman
termuat tanpa galat, leaderboard & tab resto ter-render, siklus tema, grafik saldo, dan
payload checkout Kopdos. Jalankan setiap kali menyentuh berkas frontend. Untuk perubahan
server, checklist manualnya ada di [PROJECT.md](PROJECT.md#manual-qa-checklist).

Perintah clasp lengkap juga di [PROJECT.md](PROJECT.md#perintah-clasp). Tidak ada lint;
samakan gaya dengan kode sekitarnya secara manual.

## Konvensi

- **Kosakata domain dalam Bahasa Indonesia**, idiom kode dalam Inggris. `nama`, `tipe`,
  `nominal`, `keterangan`, `tujuan` adalah kontrak antara skema sheet, fungsi server, dan
  klien — **jangan diterjemahkan**. Field baru ikut pola yang sama.
- **Akhiran garis bawah = helper internal** (`getSheet_`, `parseNominal_`), tidak dipanggil
  dari klien.
- **Fungsi server yang mengubah data selalu mengembalikan dasbor penuh**
  (`return getDashboardData();`), supaya klien cukup `render(data)` sekali.
- **Error = `Error` biasa dengan pesan Indonesia siap tampil** (mis. `'Nominal harus angka
  lebih dari 0.'`); klien menampilkannya apa adanya lewat `toast(err.message, 'err')`.
- **Semua akses sheet lewat `getSheet_(name)`**, bukan `ss.getSheetByName` langsung (tapi
  baca GAPS.md #5 — perilaku auto-heal-nya sendiri adalah jebakan).
- **`LockService.getScriptLock()`** membungkus setiap read-modify-write ke sheet
  `Transaksi` (`waitLock(10000)` / `try … finally releaseLock()`). Wajib untuk fungsi baru
  yang menulis.
- **Tanpa framework, tanpa build step.** Menambah berkas frontend = tambah satu baris
  `include` di `Index.html` pada urutan yang benar (urutan include = urutan eksekusi).

## Jebakan — hal yang tampak bekerja padahal tidak

- **`include()` WAJIB `createTemplateFromFile(...).getRawContent()`.** Pola lazim
  `createHtmlOutputFromFile(...).getContent()` mem-parsing isi sebagai HTML; potongan di
  sini berisi CSS/JS mentah, sehingga `a < b` dibaca sebagai tag rusak dan seluruh aplikasi
  mati ("Malformed HTML content"). Sudah pernah terjadi.
- **Semua potongan CSS dijahit dalam SATU `<style>`, semua JS dalam SATU `<script>`.** JS-nya
  tidak dibungkus IIFE dan berbagi variabel tingkat atas.
- **Pemecahan berkas server aman**, kecuali pernyataan tingkat atas yang merujuk konstanta
  berkas lain (urutan evaluasi tak dijamin). Satu-satunya yang ada, `KET_INFAQ_LAMA` yang
  memakai `KAS_NAMA`, sengaja sebekas di `Code.js`.
- **Dropdown nama TIDAK membatasi apa yang diterima server.** `submitAmalan` mempercayai
  `data.nama`/`data.tujuan` apa adanya (GAPS.md #2).
- **Roster diedit di Sheet, bukan di kode.** `DEFAULT_ANGGOTA` hanya menyemai sheet `Anggota`
  saat pertama dibuat.
- **Sheet yang hilang tidak error — ia dibuat ulang diam-diam** oleh `setupSheets()`, dan
  `Anggota` kembali ke daftar bawaan. Tidak ada konfirmasi, tidak ada cadangan.
- **Foto profil** dari kolom B `Anggota`, harus URL gambar langsung atau link share Google
  Drive (dikonversi `normalizeFotoUrl_`). Link halaman (mis. post Instagram) tidak akan tampil.
- **Transfer bukan tipe baris tersendiri**: selalu ditulis sebagai Dosa (pengirim) + Pahala
  (penerima), dibedakan hanya lewat prefiks `Keterangan`.
- **Transfer > Rp500.000 diblokir HANYA di klien** (`BATAS_TRANSFER_ADMIN` di `JsAplikasi`),
  bukan di `submitAmalan`. Ini kebijakan operasional (admin mencatat manual ke sheet), bukan
  pengaman keamanan — jangan bingung dengan validasi nominal yang memang server-side.
- **Panggilan Gemini (`parseStruk`) tahan server sibuk** lewat `panggilGemini_` di `Struk.js`:
  429/5xx dicoba ulang dengan jeda bertahap, lalu pindah ke `GEMINI_MODEL_CADANGAN` (bisa
  ditimpa via Script Property `GEMINI_MODEL_CADANGAN`, dipisah koma). Batas total 90 dtk per
  gambar. 401/403 langsung gagal — itu masalah API key, bukan beban server. `parseStruk`
  memakai `thinkingLevel: 'low'` (cepat); model yang menolaknya (HTTP 400) diulang tanpa opsi
  itu. Klien mengecilkan gambar jadi JPEG dulu (`siapkanGambar_` di JsStruk, dipakai juga
  unggah invoice manual).
- **Rumus bagi pesanan Grab ada DUA salinan**: `Pesanan.js` (penentu) dan `JsPesanan.html`
  (pratinjau), diapit penanda `<bagi-pesanan>`. Ubah keduanya, lalu `node tools/uji-bagi.cjs`.
  Diskon `untuk: 'biaya'` (mis. diskon ongkir) mengurangi biaya bersama yang dibagi RATA;
  diskon lain dibagi PRORATA harga menu. Admin ditetapkan sebagai `__SAYA__`: ikut dihitung
  sebagai pemesan (supaya biaya dibagi sama seperti Grab) tapi tidak ditulis sebagai Dosa.
- **Jangan kirim objek berkunci `__…__` lewat `google.script.run`.** Ringkasan bagi pesanan
  dulu dikirim `{__SAYA__: …}` dan kunci itu tidak sampai ke server, sehingga setiap pesanan
  yang melibatkan "Saya" ditolak "berbeda dengan server". Sekarang dikirim sebagai pasangan
  `[[slot, bayar], …]`; nilai string `__SAYA__` di dalam array aman.
- **GoFood memakai jalur Pesanan Grab apa adanya**: `bacaInvoiceGemini_(parts, {prompt, sumber,
  idCadangan})` + rumus bagi yang sama. Bedanya hanya prompt (`PROMPT_STRUK_GOFOOD`), label
  `sumber: 'gofood'` di detail, dan ID cadangan sidik SHA-1 kalau "ID pesanan" tak ter-screenshot.
- **Titipan = slot `nama#k`** (`dita#2`, `__SAYA__#2`): teman di luar roster yang nitip lewat
  anggota. Tiap slot dihitung sebagai pemesan terpisah (ikut menanggung ongkir), tapi
  `simpanPesanan` menjumlahkan semua slot satu nama jadi SATU baris Dosa (`namaDasarSlot_`).
- **Jadwal invoice punya versi** (`INVOICE_JADWAL_VERSI`): ubah `INVOICE_JADWAL` → naikkan
  versinya, dan pemicu lama memasang ulang jadwal sendiri saat berjalan berikutnya.
- **Verifikasi top-up mati sampai Script Property `ADMIN_PIN` atau `MUTASI_GMAIL_KUERI`
  diisi** — sebelum itu `ajukanTopUp` langsung menulis Pahala seperti dulu. Hanya `ADMIN_PIN`
  → semua top-up menunggu persetujuan admin. Cocok email = nominal sama persis + nama pengirim
  mirip + belum dipakai; ragu → menunggu. Keputusan manual: Mode Admin (🔐) atau kolom Status
  sheet `TopUp`.
- **Mode Admin hanya dilindungi PIN yang diperiksa di SERVER** (`cekPinAdmin_`, 5× salah →
  terkunci 10 menit). Fungsi admin baru WAJIB memanggil `cekPinAdmin_(pin)` di baris pertama —
  menyembunyikan tombol di klien tidak melindungi apa pun (tanpa login). PIN di klien hanya di
  `sessionStorage`.
- **Invoice email hanya diambil di jam kerja** (`INVOICE_JAM_KERJA` 07.00–15.00 WIB, hari
  `INVOICE_JADWAL`, menurut waktu email tiba) supaya order pribadi malam/akhir pekan tidak
  masuk. Di luar jam → ditandai terproses tanpa memanggil Gemini; pengecualian = unggah manual.
- **Penjemputan Gmail hanya membaca**, mengambil email setelah `INVOICE_GMAIL_MULAI` (diset
  saat `pasangPemicuInvoice()` pertama kali). Email yang gagal dibaca (tidak seimbang, dll)
  tidak dicoba lagi tapi tampil sebagai peringatan di Kodomo (`INVOICE_GMAIL_GAGAL`, + tombol
  "↻ Baca ulang" → `cobaLagiInvoiceGagal`); yang gagal karena Gemini penuh dicoba ulang di jalan
  berikutnya. Hasil baca yang tidak seimbang dibaca ulang SEKALI dengan umpan balik selisihnya
  (`bacaInvoiceGemini_`) — pemeriksaan keseimbangan tetap penentu akhir.
- **`tulisBarisBatch_` (Amalan.js) mengandaikan lock SUDAH dipegang pemanggil** — dipakai
  `submitAmalanBatch` dan `simpanPesanan` supaya menulis baris + menandai pesanan "tercatat"
  terjadi di bawah satu lock (mencegah satu order tercatat dua kali).
- **Belanja Kopdos tidak lewat `submitAmalan`.** Harga hidup di server; `submitBelanja` hanya
  menerima `{id, qty}` dan menulis baris Dosa **tanpa** infaq KAS — disengaja.
- **Tema ada dua, berputar**: `dark` (default) → `light`. Tema `mp` (Merah Putih / kemerdekaan)
  dinonaktifkan karena sudah lewat Agustus. Kuncinya `kodomoTema` di localStorage.
- **Leaderboard punya dua mode** (`modePapan`, localStorage `kodomoPapan`): 🫧 Gelembung
  (default) dan ☰ Daftar. Keduanya memakai `lbItemHtml_` yang sama — di mode Gelembung baris itu
  jadi kartu rincian saat gelembung diketuk. Luas gelembung ∝ |saldo|; posisi disimpan per papan
  (`gbPosisi`) supaya tidak meloncat saat `render(data)` membangun ulang DOM.
- **Top-up menunggu tampil di riwayat** (`menunggu: true`, ditandai ⏳) lewat `sisipMenunggu_`
  (Dasbor.js), tapi BUKAN baris `Transaksi`: tidak masuk saldo/total/jumlah transaksi.
- **Modal Total Pahala/Dosa punya dua wujud**: ≥900px grafik garis saldo harian (dari `deret`,
  bukan `leaderboard`), di bawah itu daftar peringkat berhalaman.
- **Daftar resto adalah cache, tidak dihitung ulang tiap load.** Diperbarui hanya saat ada
  transaksi Dosa yang cocok dengan resto yang SUDAH terdaftar, atau `refreshResto()` manual.
  Resto baru (<10 transaksi) sengaja tidak muncul sendiri. Hitung ulang manual: tombol di
  Mode Admin (`adminHitungResto`) atau `refreshResto()`. Harga = 80% transaksi TERBARU (urutan baris
  sheet = kronologis), lalu rata-rata 80% tengahnya (`RESTO_PORSI_TENGAH`, buang ujung termurah &
  termahal sama banyak); `debugResto()` untuk
  melihat sebarannya. Nama resto ditebak dari `Keterangan` — salah
  tangkap itu wajar, buang dengan `hapusResto('nama')`.
- **Web app berjalan sebagai pemilik deployment untuk SEMUA pengunjung**
  (`executeAs: USER_DEPLOYING` + `access: ANYONE_ANONYMOUS`). Tidak ada login; tidak ada
  konsep "pengguna saat ini" di server.

## Jangan diubah tanpa berpikir

- **Urutan kolom sheet `Transaksi`** (`Timestamp, Nama, Tipe Amalan, Nominal, Keterangan`)
  adalah skema tak tertulis yang dipakai `setupSheets`, penulis baris, dan pembaca dasbor.
  Mengubahnya menuntut ketiganya berubah serentak — tidak ada migrasi.
- **`appsscript.json` → `webapp.access`/`executeAs`**: itu keseluruhan model keamanan, bukan
  sekadar konfigurasi.
- **`.clasp.json` → `scriptId`**: mengikat folder ini ke satu proyek Apps Script tertentu.
- **`.claspignore`**: menjaga `tools/` tidak ikut ter-push. Skrip Node punya `require()` di
  tingkat atas, dan di GAS itu dijalankan saat proyek dimuat — aplikasi gagal start.
- **Jangan gabungkan lagi berkas server jadi satu.** Fitur baru yang berdiri sendiri sebaiknya
  jadi berkas `.js` sendiri.
