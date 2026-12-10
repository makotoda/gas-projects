/**
 * KODOMO — pencatatan amalan: submitAmalan (Pahala/Dosa/Transfer),
 * submitAmalanBatch (hasil upload struk), dan baris infaq KAS otomatis.
 *
 * Bagian dari proyek Kodomo — semua berkas .gs berbagi satu namespace global,
 * jadi fungsi & konstanta di sini bisa dipanggil dari berkas lain apa adanya.
 */

/** Simpan transaksi amalan baru (Pahala / Dosa / Transfer) */
function submitAmalan(data) {
  if (!data || !data.nama) throw new Error('Nama wajib dipilih.');
  const nama = String(data.nama).trim();
  const nominal = parseNominal_(data.nominal);
  const ket = String(data.keterangan || '').trim();

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getSheet_(SHEET_TRANSAKSI);
    const now = new Date();

    if (data.tipe === 'Transfer') {
      const tujuan = String(data.tujuan || '').trim();
      if (!tujuan) throw new Error('Nama tujuan transfer wajib dipilih.');
      if (tujuan === nama) throw new Error('Tidak bisa transfer pahala ke diri sendiri.');

      const ketPengirim = 'Transfer pahala ke ' + tujuan + (ket ? ' — ' + ket : '');
      const ketPenerima = 'Transfer pahala dari ' + nama + (ket ? ' — ' + ket : '');

      sheet.getRange(sheet.getLastRow() + 1, 1, 2, 5).setValues([
        [now, nama, 'Dosa', nominal, ketPengirim],
        [now, tujuan, 'Pahala', nominal, ketPenerima]
      ]);
    } else {
      const tipe = data.tipe === 'Dosa' ? 'Dosa' : 'Pahala';
      sheet.appendRow([now, nama, tipe, nominal, ket]);
      const infaqRows = barisInfaqOtomatis_(now, nama, tipe, ket);
      if (infaqRows.length) {
        sheet.getRange(sheet.getLastRow() + 1, 1, infaqRows.length, 5).setValues(infaqRows);
      }
    }
  } finally {
    lock.releaseLock();
  }
  // Di luar lock: perbarui harga rata-rata resto kalau keterangan ini cocok
  // dengan resto yang sudah terdaftar (resto baru → refreshResto() manual).
  if (data.tipe === 'Dosa') perbaruiRestoOtomatis_([ket]);
  return getDashboardData();
}

/** Baris infaq otomatis (Dosa + Pahala KAS) kalau nominal infaq nama ini > 0,
 *  else array kosong. Dipakai submitAmalan (single) & submitAmalanBatch. */
function barisInfaqOtomatis_(now, nama, tipe, ket) {
  const infaqNominal = tipe === 'Dosa' && nama !== KAS_NAMA
    ? (getInfaqMap_()[nama] || 0) : 0;
  if (infaqNominal <= 0) return [];
  const ketDosaKet = ket || 'infaq otomatis';
  return [
    [now, nama, 'Dosa', infaqNominal, KET_INFAQ_BARU + ketDosaKet],
    [now, KAS_NAMA, 'Pahala', infaqNominal, nama + ' - ' + ketDosaKet]
  ];
}

/**
 * Simpan banyak transaksi (Pahala/Dosa saja — bukan Transfer) dalam SATU
 * write ke sheet & SATU lock, dipakai review upload struk supaya semua baris
 * (termasuk baris "yang traktir") masuk sekali jalan alih-alih satu request
 * per baris. Mengembalikan dashboard hasil akhir seperti submitAmalan.
 */
function submitAmalanBatch(items) {
  if (!Array.isArray(items) || !items.length) throw new Error('Tidak ada transaksi untuk disimpan.');

  let ketResto;
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    ketResto = tulisBarisBatch_(items);
  } finally {
    lock.releaseLock();
  }
  perbaruiRestoOtomatis_(ketResto);
  return getDashboardData();
}

/**
 * Tulis banyak transaksi (+ baris infaq otomatisnya) ke sheet Transaksi dalam
 * SATU setValues (Dosa "ditraktir" juga dipotong infaq, sama seperti alur struk).
 * PEMANGGIL WAJIB SUDAH MEMEGANG script lock — dipisah dari
 * submitAmalanBatch supaya simpanPesanan (Pesanan.js) bisa menulis baris DAN
 * menandai pesanan "tercatat" di bawah satu lock yang sama.
 * Balikan keterangan baris Dosa, untuk perbaruiRestoOtomatis_ — panggil itu
 * SETELAH lock dilepas (memindai seluruh sheet; jangan menahan pemakai lain).
 */
function tulisBarisBatch_(items) {
  const sheet = getSheet_(SHEET_TRANSAKSI);
  const now = new Date();
  const rows = [];
  const ketResto = [];
  items.forEach(it => {
    const nama = String(it && it.nama || '').trim();
    if (!nama) throw new Error('Nama wajib dipilih.');
    const nominal = parseNominal_(it.nominal);
    const tipe = it.tipe === 'Dosa' ? 'Dosa' : 'Pahala';
    const ket = String(it.keterangan || '').trim();
    rows.push([now, nama, tipe, nominal, ket]);
    if (tipe === 'Dosa') ketResto.push(ket);
    rows.push.apply(rows, barisInfaqOtomatis_(now, nama, tipe, ket));
  });
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 5).setValues(rows);
  return ketResto;
}

/**
 * SEKALI JALAN (Des 2026): traktir 7–10 Des tersimpan tanpa potongan infaq.
 * Susulkan baris infaq (Dosa orangnya + Pahala KAS, cap waktu = transaksi asal)
 * untuk tiap Dosa "Ditraktir …" yang belum punya pasangan infaq. Dipanggil doGet;
 * flag Script Properties mencegah jalan dua kali. Hapus fungsi ini setelah jalan.
 */
function infaqTraktirSusulan_() {
  const FLAG = 'infaqTraktirSusulan';
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(FLAG)) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (props.getProperty(FLAG)) return;
    const sheet = getSheet_(SHEET_TRANSAKSI);
    const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues();
    const kunci = (t, nama, ket) => +new Date(t) + '|' + String(nama).trim() + '|' + ket;
    const sudah = new Set(data.filter(r => String(r[4]).indexOf(KET_INFAQ_BARU) === 0)
      .map(r => kunci(r[0], r[1], String(r[4]).slice(KET_INFAQ_BARU.length))));
    const rows = [];
    data.forEach(r => {
      const ket = String(r[4]);
      if (r[2] !== 'Dosa' || ket.indexOf('Ditraktir ') !== 0 || sudah.has(kunci(r[0], r[1], ket))) return;
      rows.push.apply(rows, barisInfaqOtomatis_(r[0], String(r[1]).trim(), 'Dosa', ket));
    });
    if (rows.length) sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 5).setValues(rows);
    props.setProperty(FLAG, JSON.stringify({ waktu: new Date().toISOString(), orang: rows.length / 2,
      total: rows.filter(r => r[1] === KAS_NAMA).reduce((a, r) => a + r[3], 0) }));
  } finally {
    lock.releaseLock();
  }
}
