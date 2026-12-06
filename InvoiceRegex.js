/**
 * KODOMO — baca e-receipt GrabFood dari TEKS email tanpa Gemini.
 *
 * Template email Grab tetap: "Pesanan ID", "Pesanan Dari:", baris menu
 * "2x   Salt Bread   Rp 38000" (baris tanpa harga di bawahnya = pilihan/topping),
 * "Subtotal", lalu biaya ("Biaya Pengiriman   Rp 12000") dan diskon
 * ("FOREHEMAT30 - Rp 44100"), ditutup "TOTAL (INCL. TAX)".
 * Baris "Pajak" SUDAH termasuk di harga menu — tidak dijumlahkan (terbukti dari
 * contoh: subtotal + biaya − diskon = total hanya jika pajak dilewati).
 *
 * Dipakai PesananEmail.js: ringkasReceiptGrab_ untuk screening cepat, dan
 * uraiReceiptGrab_ untuk "Detail" (hasilnya tetap diperiksa periksaPesanan_;
 * kalau tak seimbang, admin bisa memilih baca ulang dengan Gemini).
 * Bagian dari proyek Kodomo — namespace global bersama.
 */

/** 'Rp 80.680' / '80680' → 80680 */
function angkaRp_(s) {
  return Number(String(s || '').replace(/[^\d]/g, '')) || 0;
}

function barisReceipt_(teks) {
  return String(teks || '').replace(/\r/g, '').split('\n').map(s => s.trim()).filter(Boolean);
}

/** Nilai pada baris SETELAH label (mis. "Pesanan ID" → "A-XXXX"). */
function setelahLabel_(baris, re) {
  const i = baris.findIndex(b => re.test(b));
  return i >= 0 && i + 1 < baris.length ? baris[i + 1] : '';
}

/**
 * Data ringkas untuk daftar screening: { pesananId, resto, waktu, total },
 * atau null kalau ini bukan receipt pesanan GrabFood (mis. tip pengemudi).
 */
function ringkasReceiptGrab_(teks) {
  const baris = barisReceipt_(teks);
  const pesananId = setelahLabel_(baris, /^Pesanan ID$/i);
  const resto = setelahLabel_(baris, /^Pesanan Dari:?$/i);
  if (!/^A-[A-Z0-9]+$/.test(pesananId) || !resto) return null;
  const isi = baris.join('\n');
  const mTotal = isi.match(/TOTAL \(INCL\. TAX\)\s+Rp\s*([\d.,]+)/i) || isi.match(/^TOTAL\n+Rp\s*([\d.,]+)/im);
  const mWaktu = isi.match(/(\d{2} [A-Za-z]{3} \d{2} \d{2}:\d{2}) [+-]\d{4}/);
  return { pesananId: pesananId, resto: resto, waktu: mWaktu ? mWaktu[1] : '', total: mTotal ? angkaRp_(mTotal[1]) : 0 };
}

/**
 * Rincian lengkap berbentuk sama dengan hasil Gemini (Pesanan.js):
 * { pesananId, resto, waktu, items:[{nama,qty,harga}], subtotal, total, biaya:[{label,nominal}],
 *   diskon:[{label,nominal,untuk:'menu'|'biaya'}] }, atau null kalau bukan receipt pesanan.
 */
function uraiReceiptGrab_(teks) {
  const ringkas = ringkasReceiptGrab_(teks);
  if (!ringkas) return null;
  const baris = barisReceipt_(teks);
  const iMulai = baris.findIndex(b => /^Detail Pembayaran:\s+Jumlah:$/i.test(b));
  const iSubtotal = baris.findIndex((b, i) => i > iMulai && /^Subtotal\s+Rp/i.test(b));
  const iTotal = baris.findIndex((b, i) => i > iSubtotal && /^TOTAL \(INCL\. TAX\)/i.test(b));
  const d = { pesananId: ringkas.pesananId, resto: ringkas.resto, waktu: ringkas.waktu,
    items: [], subtotal: 0, total: ringkas.total, biaya: [], diskon: [] };
  if (iMulai < 0 || iSubtotal < 0 || iTotal < 0) return d; // template berubah → periksaPesanan_ menolak

  for (let i = iMulai + 1; i < iSubtotal; i++) {
    const m = baris[i].match(/^(\d+)\s*x\s+(.+?)\s+Rp\s*([\d.,]+)$/i);
    if (m) d.items.push({ nama: m[2], qty: Number(m[1]), harga: angkaRp_(m[3]) });
    else if (d.items.length) d.items[d.items.length - 1].nama += ', ' + baris[i]; // pilihan/topping
  }
  d.subtotal = angkaRp_(baris[iSubtotal]);

  for (let i = iSubtotal + 1; i < iTotal; i++) {
    const m = baris[i].match(/^(.+?)\s+(-\s*)?Rp\s*([\d.,]+)$/i);
    if (!m) continue;
    const label = m[1].trim(), nominal = angkaRp_(m[3]);
    if (!nominal || /^(pajak|ppn|tax)\b/i.test(label)) continue; // pajak sudah di harga menu
    if (m[2]) d.diskon.push({ label: label, nominal: nominal,
      untuk: /deliver|pengiriman|ongkir|ongkos|antar|biaya|layanan|service/i.test(label) ? 'biaya' : 'menu' });
    else d.biaya.push({ label: label, nominal: nominal });
  }
  return d;
}
