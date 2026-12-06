/**
 * KODOMO — invoice GrabFood dari Gmail pemilik skrip.
 *
 * Tombol "Ambil invoice Grab" = SCREENING (screeningInvoice): ringkasan receipt
 * "Your Grab E-Receipt" tanpa Gemini; admin memilih Abaikan atau Detail (urai
 * regex → InvoiceRegex.js, Gemini hanya bila tak seimbang). Hasilnya pesanan
 * 'menunggu' — sama seperti unggah screenshot manual, termasuk pemeriksaan
 * keseimbangan dan penolakan Pesanan ID ganda.
 *
 * Impor otomatis terjadwal (Sen–Kam 15.00) DIMATIKAN sejak Des 2026; pemicu lama
 * melepas diri sendiri (lihat jemputInvoiceGmail). jemputInvoiceGmail tanpa
 * pemicu masih dipakai tombol "Baca ulang" invoice yang gagal dibaca.
 * Email yang datang sebelum INVOICE_GMAIL_MULAI tidak pernah diambil.
 *
 * Hanya MEMBACA Gmail. Email tidak diberi label, dipindah, atau dihapus;
 * yang sudah diproses dicatat (ID pesan) di Script Properties.
 *
 * Bagian dari proyek Kodomo — semua berkas .gs berbagi satu namespace global.
 */

// Asli dari Grab ATAU terusan ("Fwd: Your Grab E-Receipt" dari akun lain, yang
// isinya memuat alamat no-reply@grab.com). {a b} = OR di pencarian Gmail.
const INVOICE_GMAIL_KUERI = 'subject:"Your Grab E-Receipt" {from:no-reply@grab.com "no-reply@grab.com"} newer_than:7d';
const INVOICE_PROP_MULAI = 'INVOICE_GMAIL_MULAI';          // ISO: email sebelum ini diabaikan
const INVOICE_PROP_TERPROSES = 'INVOICE_GMAIL_TERPROSES';  // JSON: ID pesan Gmail yang selesai
const INVOICE_PROP_GAGAL = 'INVOICE_GMAIL_GAGAL';          // JSON: catatan gagal baca untuk UI
const INVOICE_SIMPAN_TERPROSES = 300;  // Script Property maks ~9 KB → simpan 300 ID terakhir
/** Batas kasar email per jalan. Dulu 5 (wajar saat jadwal tiap 10 menit); dengan
 *  jadwal sekali sehari, 5 membuat receipt ke-6 dst. tertunda sampai jadwal
 *  BERIKUTNYA (Kamis sore → Senin). Pengaman sesungguhnya INVOICE_BATAS_JALAN_MS. */
const INVOICE_MAKS_PER_JALAN = 30;
/** Jangan MULAI email baru setelah sekian lama berjalan. Saat Gemini penuh, satu
 *  email bisa makan ±100 dtk (coba ulang + cadangan); pemicu GAS dipotong paksa
 *  di 6 menit, dan eksekusi yang terpotong tidak sempat menyimpan daftar email
 *  yang sudah diproses. */
const INVOICE_BATAS_JALAN_MS = 4 * 60 * 1000;

/**
 * Jadwal otomatis: hari kerja kantor (Senin–Kamis) pukul 15.00 WIB — setelah
 * order makan siang selesai dan email receipt-nya pasti sudah datang. Order di
 * luar jadwal bisa diambil kapan saja lewat tombol "Ambil invoice Grab".
 * (GAS menjalankan pemicu harian "sekitar" jam itu, bisa meleset ±15 menit.)
 */
const INVOICE_JADWAL = { hari: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'], jam: 15, zona: 'Asia/Jakarta' };

/**
 * Hanya order JAM KERJA yang diambil otomatis: email receipt yang masuk pada
 * hari INVOICE_JADWAL.hari, pukul [mulai, selesai) WIB. Order kantor paling
 * lambat sekitar 14.00 dan receipt-nya datang setelah makanan diantar, jadi
 * batas 15.00 masih menangkapnya — sementara order pribadi malam hari / akhir
 * pekan TIDAK ikut (dan tidak menghabiskan kuota Gemini). Order di luar jam ini
 * tetap bisa dicatat lewat unggah screenshot manual.
 */
const INVOICE_JAM_KERJA = { mulai: 7, selesai: 15 };

/**
 * Email terusan: di-forward manual (pengirim bukan Grab / subjek "Fwd:") atau
 * oleh aturan penerusan Gmail (header X-Forwarded-For). Waktunya = waktu
 * diteruskan, bukan waktu order, dan meneruskan adalah tindakan sengaja admin —
 * jadi terusan TIDAK disaring jam kerja.
 */
function emailTerusan_(msg) {
  return !/no-reply@grab\.com/i.test(msg.getFrom()) || /^\s*(fwd?|fw)\s*:/i.test(msg.getSubject()) ||
    !!msg.getHeader('X-Forwarded-For');
}

/** Email ini masuk di jam kerja (hari & jam menurut zona WIB)? */
function dalamJamKerja_(tanggal) {
  const [hari, jam] = Utilities.formatDate(tanggal, INVOICE_JADWAL.zona, 'u H').split(' ').map(Number);
  const NAMA_HARI = ['', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
  return INVOICE_JADWAL.hari.indexOf(NAMA_HARI[hari]) >= 0 &&
    jam >= INVOICE_JAM_KERJA.mulai && jam < INVOICE_JAM_KERJA.selesai;
}
/** Naikkan angka ini setiap INVOICE_JADWAL diubah: pemicu lama yang masih
 *  terpasang akan memasang ulang jadwal sendiri saat berjalan berikutnya. */
const INVOICE_JADWAL_VERSI = '2';
const INVOICE_PROP_JADWAL = 'INVOICE_GMAIL_JADWAL_VERSI';
/** Jeda minimum antar-pengambilan manual dari tombol di Kodomo (detik). */
const INVOICE_JEDA_MANUAL_DTK = 60;

/** Jalankan dari editor Apps Script. Aman diulang (tidak menggandakan pemicu). */
function pasangPemicuInvoice() {
  lepasPemicuInvoice();
  INVOICE_JADWAL.hari.forEach(hari => {
    ScriptApp.newTrigger('jemputInvoiceGmail').timeBased()
      .onWeekDay(ScriptApp.WeekDay[hari]).atHour(INVOICE_JADWAL.jam).nearMinute(0)
      .inTimezone(INVOICE_JADWAL.zona).create();
  });
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty(INVOICE_PROP_MULAI)) {
    props.setProperty(INVOICE_PROP_MULAI, new Date().toISOString());
  }
  props.setProperty(INVOICE_PROP_JADWAL, INVOICE_JADWAL_VERSI);
  const pesan = 'Pemicu terpasang: invoice Grab dicek Senin–Kamis pukul ' + INVOICE_JADWAL.jam +
    '.00 WIB, mulai email setelah ' + props.getProperty(INVOICE_PROP_MULAI) + '.';
  console.log(pesan);
  return pesan;
}

/* ===========================================================================
 * Tombol "Ambil invoice Grab": SCREENING dulu, urai belakangan.
 * Tidak semua receipt dipakai (sebagian sudah dicatat lewat unggah struk), jadi
 * tombol hanya menampilkan ringkasan (resto, total, waktu) dari teks email —
 * tanpa Gemini, hitungan detik. Admin memilih Abaikan atau Detail; Detail
 * mengurai dengan regex (InvoiceRegex.js) dan baru menawarkan Gemini kalau
 * hasilnya tidak seimbang.
 * ======================================================================== */

function bacaTerprosesInvoice_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(INVOICE_PROP_TERPROSES) || '[]'); }
  catch (e) { return []; }
}
function tandaiInvoiceSelesai_(ids) {
  const terproses = bacaTerprosesInvoice_();
  ids.forEach(id => { if (terproses.indexOf(id) < 0) terproses.push(id); });
  PropertiesService.getScriptProperties()
    .setProperty(INVOICE_PROP_TERPROSES, JSON.stringify(terproses.slice(-INVOICE_SIMPAN_TERPROSES)));
}

/** Email receipt Grab milik Gmail ini (bukan sembarang ID pesan dari klien anonim). */
function emailReceiptGrab_(id) {
  let msg = null;
  try { msg = GmailApp.getMessageById(String(id || '')); } catch (e) {}
  if (!msg || !/Your Grab E-Receipt/i.test(msg.getSubject())) throw new Error('Email receipt tidak ditemukan.');
  return msg;
}

/**
 * Daftar receipt GrabFood 7 hari terakhir yang belum diputuskan. Yang Pesanan
 * ID-nya sudah ada di sheet Pesanan (sudah diunggah/diambil) dan email non-pesanan
 * (mis. tip pengemudi) ditandai selesai dan tidak tampil lagi.
 * Balikan { kandidat: [{ id, pesananId, resto, total, waktu, luarJam }] } terbaru dulu.
 */
function screeningInvoice() {
  const cache = CacheService.getScriptCache();
  if (cache.get('INVOICE_SCREENING')) throw new Error('Email baru saja dicek. Coba lagi beberapa detik lagi.');
  cache.put('INVOICE_SCREENING', '1', 10);

  const props = PropertiesService.getScriptProperties();
  const mulaiStr = props.getProperty(INVOICE_PROP_MULAI);
  const mulai = mulaiStr ? new Date(mulaiStr) : new Date(0);
  const sudah = {};
  bacaTerprosesInvoice_().forEach(id => { sudah[id] = true; });
  const sheet = getSheet_(SHEET_PESANAN);
  const ada = {};
  if (sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues().forEach(r => { ada[String(r[0]).trim()] = true; });
  }

  const threads = GmailApp.search(INVOICE_GMAIL_KUERI, 0, 30);
  const kandidat = [], selesai = [];
  (threads.length ? GmailApp.getMessagesForThreads(threads) : []).forEach(list => list.forEach(msg => {
    const id = msg.getId();
    if (sudah[id] || msg.getDate() < mulai) return;
    const r = ringkasReceiptGrab_(msg.getPlainBody());
    if (!r || ada[r.pesananId]) { selesai.push(id); return; } // bukan pesanan / sudah tercatat
    kandidat.push({ id: id, pesananId: r.pesananId, resto: r.resto, total: r.total,
      waktu: r.waktu || Utilities.formatDate(msg.getDate(), INVOICE_JADWAL.zona, 'dd MMM yy HH:mm'),
      t: msg.getDate().getTime(), luarJam: !dalamJamKerja_(msg.getDate()) && !emailTerusan_(msg) });
  }));
  if (selesai.length) tandaiInvoiceSelesai_(selesai);
  kandidat.sort((a, b) => b.t - a.t);
  return { kandidat: kandidat };
}

/** Admin tidak memakai receipt ini → sembunyikan dari screening seterusnya. */
function abaikanInvoiceEmail(id) {
  emailReceiptGrab_(id);
  tandaiInvoiceSelesai_([String(id)]);
  return { ok: true };
}

/**
 * Urai satu receipt lalu simpan sebagai pesanan 'menunggu' (siap dibagi).
 * pakaiGemini=false → regex; tidak seimbang → { ok:false, masalah } supaya admin
 * bisa memilih Gemini. pakaiGemini=true → Gemini (dengan baca ulang otomatis).
 * Berhasil → { ok:true, pesanan, data }.
 */
function detailInvoiceEmail(id, pakaiGemini) {
  const msg = emailReceiptGrab_(id);
  const teks = String(msg.getPlainBody() || '');
  let detail;
  if (pakaiGemini) {
    detail = bacaInvoiceGemini_([{ text: 'Teks email e-receipt:\n\n' + teks.slice(0, 20000) }]);
  } else {
    detail = uraiReceiptGrab_(teks);
    if (!detail) throw new Error('Email ini bukan receipt pesanan GrabFood.');
    const masalah = periksaPesanan_(detail);
    if (masalah.length) return { ok: false, masalah: masalah };
    detail.sumber = 'grab';
  }
  const pesanan = simpanPesananMenunggu_(detail);
  tandaiInvoiceSelesai_([msg.getId()]);
  return { ok: true, pesanan: pesanan, data: getDashboardData() };
}

/**
 * Penjemputan penuh lama (semua receipt jam kerja langsung dibaca Gemini).
 * Kini hanya dipakai "Baca ulang" invoice gagal; tombol memakai screeningInvoice.
 * Dibatasi sekali per menit — web app ini bisa dibuka siapa saja tanpa login,
 * jadi jangan biarkan dipakai menghabiskan kuota Gemini.
 */
function jemputInvoiceSekarang() {
  return jemputManual_(false);
}

/** selaluDasbor: true bila pemanggil sudah mengubah data lain (mis. menghapus catatan gagal). */
function jemputManual_(selaluDasbor) {
  const cache = CacheService.getScriptCache();
  if (cache.get('INVOICE_JEMPUT_MANUAL')) {
    throw new Error('Email baru saja dicek. Coba lagi sebentar lagi.');
  }
  cache.put('INVOICE_JEMPUT_MANUAL', '1', INVOICE_JEDA_MANUAL_DTK);
  const ringkas = jemputInvoiceGmail();
  // Dasbor hanya dihitung ulang kalau ada yang berubah — klik "tidak ada yang
  // baru" (paling sering) jadi jauh lebih cepat. Klien me-render bila ada data.
  const berubah = selaluDasbor || ringkas.baru || ringkas.gagal;
  return { ringkas: ringkas, data: berubah ? getDashboardData() : null };
}

/**
 * Tombol "Baca ulang" di peringatan gagal: lepas tanda "sudah diproses" dari
 * email yang gagal, hapus peringatannya, lalu jemput lagi. Catatan lama tanpa
 * ID pesan dicocokkan lewat waktu email (sampai menit).
 */
function cobaLagiInvoiceGagal() {
  if (CacheService.getScriptCache().get('INVOICE_JEMPUT_MANUAL')) {
    throw new Error('Email baru saja dicek. Coba lagi sebentar lagi.');
  }
  const props = PropertiesService.getScriptProperties();
  const gagal = daftarInvoiceGagal_();
  const lepas = {}, waktuLama = {};
  gagal.forEach(g => { if (g.id) lepas[g.id] = true; else waktuLama[g.waktu] = true; });
  if (Object.keys(waktuLama).length) {
    const tz = Session.getScriptTimeZone();
    GmailApp.search(INVOICE_GMAIL_KUERI, 0, 30).forEach(th => th.getMessages().forEach(m => {
      if (waktuLama[Utilities.formatDate(m.getDate(), tz, 'dd MMM yyyy • HH:mm')]) lepas[m.getId()] = true;
    }));
  }
  let terproses = [];
  try { terproses = JSON.parse(props.getProperty(INVOICE_PROP_TERPROSES) || '[]'); } catch (e) {}
  props.setProperty(INVOICE_PROP_TERPROSES, JSON.stringify(terproses.filter(id => !lepas[id])));
  props.deleteProperty(INVOICE_PROP_GAGAL);
  return jemputManual_(true); // catatan gagal sudah dihapus → dasbor wajib dikirim ulang
}

/** Hentikan penjemputan otomatis (unggah manual tetap bisa dipakai). */
function lepasPemicuInvoice() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'jemputInvoiceGmail')
    .forEach(t => ScriptApp.deleteTrigger(t));
}

/**
 * Dipanggil pemicu (atau manual dari editor untuk mencoba). Balikan ringkasan
 * { baru, dilewati, gagal, ditunda, luarJam } — juga tercatat di log Executions.
 */
function jemputInvoiceGmail(e) {
  // Impor otomatis terjadwal DIMATIKAN (Des 2026): semua receipt kini lewat
  // screening + Abaikan/Detail di tombol "Ambil invoice Grab". Pemicu lama yang
  // masih terpasang melepas dirinya sendiri di sini tanpa mengimpor apa pun.
  // (Migrasi "pasang ulang jadwal" lama sengaja dibuang — ia akan menghidupkannya lagi.)
  if (e && e.triggerUid) {
    lepasPemicuInvoice();
    console.log('jemputInvoiceGmail: pemicu terjadwal dilepas, impor otomatis dimatikan.');
    return { baru: 0, dilewati: 0, gagal: 0, ditunda: 0, luarJam: 0 };
  }
  const props = PropertiesService.getScriptProperties();
  const mulaiStr = props.getProperty(INVOICE_PROP_MULAI);
  const mulai = mulaiStr ? new Date(mulaiStr) : new Date();
  let terproses = [];
  try { terproses = JSON.parse(props.getProperty(INVOICE_PROP_TERPROSES) || '[]'); } catch (e) {}
  const sudah = {};
  terproses.forEach(id => { sudah[id] = true; });
  const tandai = id => { if (!sudah[id]) { sudah[id] = true; terproses.push(id); } };

  // luarJam = email Grab 7 hari terakhir di luar jam kerja: TIDAK ditandai
  // selesai (cek tanggalnya murah), supaya tiap klik tetap bisa memberi tahu
  // admin bahwa order itu ada tapi harus dicatat lewat unggah screenshot.
  const ringkas = { baru: 0, dilewati: 0, gagal: 0, ditunda: 0, luarJam: 0 };
  let dikerjakan = 0;
  const mulaiJalan = Date.now();

  const threads = GmailApp.search(INVOICE_GMAIL_KUERI, 0, 30);
  // SATU panggilan Gmail untuk semua thread — dulu getMessages() per thread
  // (hingga 30 panggilan terpisah) padahal hampir semuanya sudah diproses.
  const pesanPerThread = threads.length ? GmailApp.getMessagesForThreads(threads) : [];
  luar:
  for (let t = 0; t < pesanPerThread.length; t++) {
    const pesanList = pesanPerThread[t];
    for (let m = 0; m < pesanList.length; m++) {
      const msg = pesanList[m];
      const id = msg.getId();
      if (sudah[id]) continue;
      if (msg.getDate() < mulai) { tandai(id); continue; } // sebelum fitur dipasang
      if (!dalamJamKerja_(msg.getDate()) && !emailTerusan_(msg)) { ringkas.luarJam++; continue; } // order pribadi / di luar jam kerja
      const teks = String(msg.getPlainBody() || '');
      if (!/GrabFood/i.test(teks)) { tandai(id); ringkas.dilewati++; continue; } // GrabCar, GrabBike, dll
      // sisanya di jalan berikutnya (10 menit lagi)
      if (dikerjakan >= INVOICE_MAKS_PER_JALAN || Date.now() - mulaiJalan > INVOICE_BATAS_JALAN_MS) break luar;
      dikerjakan++;

      try {
        const detail = bacaInvoiceGemini_([{ text: 'Teks email e-receipt:\n\n' + teks.slice(0, 20000) }]);
        simpanPesananMenunggu_(detail);
        tandai(id);
        ringkas.baru++;
      } catch (e) {
        const alasan = String((e && e.message) || e);
        if (/sudah tercatat/.test(alasan)) {
          tandai(id); ringkas.dilewati++;               // sudah dicatat lewat unggah manual
        } else if (/sedang penuh|GEMINI_API_KEY/.test(alasan)) {
          ringkas.ditunda++;                            // sementara: coba lagi 10 menit lagi
        } else {
          tandai(id); ringkas.gagal++;                  // permanen: beri tahu admin di UI
          catatInvoiceGagal_(msg.getDate(), alasan, id);
          console.warn('Invoice email gagal dibaca (' + id + '): ' + alasan);
        }
      }
    }
  }

  props.setProperty(INVOICE_PROP_TERPROSES, JSON.stringify(terproses.slice(-INVOICE_SIMPAN_TERPROSES)));
  console.log('jemputInvoiceGmail: ' + JSON.stringify(ringkas));
  return ringkas;
}

/** Simpan 10 kegagalan terakhir supaya tampil di Kodomo, bukan hilang di log. */
function catatInvoiceGagal_(tanggal, alasan, id) {
  const props = PropertiesService.getScriptProperties();
  let daftar = [];
  try { daftar = JSON.parse(props.getProperty(INVOICE_PROP_GAGAL) || '[]'); } catch (e) {}
  daftar.push({
    waktu: Utilities.formatDate(tanggal, Session.getScriptTimeZone(), 'dd MMM yyyy • HH:mm'),
    alasan: alasan.replace(/\s*\[[^\]]*\]\s*$/, '').slice(0, 200),
    id: id || ''   // ID pesan Gmail, untuk tombol "Baca ulang"
  });
  props.setProperty(INVOICE_PROP_GAGAL, JSON.stringify(daftar.slice(-10)));
}

/** Untuk dasbor: daftar invoice email yang gagal dibaca otomatis. */
function daftarInvoiceGagal_() {
  try {
    return JSON.parse(PropertiesService.getScriptProperties().getProperty(INVOICE_PROP_GAGAL) || '[]');
  } catch (e) {
    return [];
  }
}

/** Dipanggil klien saat admin menutup peringatan (sudah diunggah manual). */
function hapusCatatanInvoiceGagal() {
  PropertiesService.getScriptProperties().deleteProperty(INVOICE_PROP_GAGAL);
  return getDashboardData();
}
