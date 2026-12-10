/**
 * Smoke test frontend Kodomo tanpa deploy dan tanpa Google.
 *
 * Menjalankan halaman hasil tools/render.cjs di Chromium, dengan
 * google.script.run dipalsukan supaya memakai data contoh. Yang diperiksa:
 * halaman termuat tanpa galat, dasbor ter-render, ketiga tema berputar,
 * grafik saldo terbentuk, checkout Kopdos mengirim payload yang benar, dan
 * pembagian invoice Grab (Pesanan Masuk) sampai ke simpanPesanan.
 *
 *   npm i -D playwright        (sekali; Chromium biasanya sudah ada di CI)
 *   node tools/smoke.cjs       → deretan baris OK/GAGAL + kode keluar
 *
 * Berkas ini TIDAK ikut ke Apps Script (ekstensi .cjs, lihat .claspignore).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { render } = require('./render.cjs');

const DATA = {
  totalPahala: 1200000, totalDosa: 800000, totalTransaksi: 42,
  leaderboard: [
    { nama: 'Ochi',   foto: '', pahala: 400000, dosa: 25299,  saldo: 374701,  recent: [] },
    { nama: 'Jana',   foto: '', pahala: 350000, dosa: 16547,  saldo: 333453,  recent: [] },
    { nama: 'Kumala', foto: '', pahala: 10000,  dosa: 175215, saldo: -165215, recent: [] }
  ],
  history: [{ waktu: '05 Aug 2026 • 09:00', nama: 'Jana', tipe: 'Pahala', nominal: 50000,
              keterangan: 'Melalui BCA', menunggu: true },
            { waktu: '04 Aug 2026 • 20:00', nama: 'Ochi', tipe: 'Dosa', nominal: 35000,
              keterangan: 'Kopdos — Tissue x1' }],
  kas: { saldo: 125000, history: [], leaderboard: [{ nama: 'Ochi', foto: '', total: 5000 }] },
  infaqMap: { Ochi: 500 },
  strukAlias: {},
  anggota: ['Ochi', 'Jana', 'Kumala', 'KAS'],
  bulanList: [{ key: '2026-08', label: 'Agustus 2026' }],
  deret: {
    hari: ['01/08', '02/08', '03/08'], tanggal: ['2026-08-01', '2026-08-02', '2026-08-03'],
    orang: [{ nama: 'Ochi', foto: '', nilai: [360000, 370000, 374701] },
            { nama: 'Kumala', foto: '', nilai: [-150000, -160000, -165215] }]
  },
  katalog: [{ id: 'tissue', nama: 'Tissue', harga: 35000, emoji: '🧻' }],
  resto: [{ nama: 'Ayam Ternate', kunci: 'ayam ternate', varian: 'ayam ternate',
            jumlah: 13, dipakai: 10, rata: 8707, min: 5682, max: 11142, update: '04 Aug 2026' }],
  topupMenunggu: [{ nama: 'Jana', nominal: 120000, waktu: '28 Oct • 14:02' }],
  // Invoice Grab nyata (28 Okt 2026) yang menunggu dibagi
  pesanan: [{ id: 'A-AWRBEG3WX9C9AV', resto: 'RM Sari Minang', waktu: '28 Oct 26 11:02', total: 86740,
    detail: { pesananId: 'A-AWRBEG3WX9C9AV', resto: 'RM Sari Minang', waktu: '28 Oct 26 11:02',
      subtotal: 221500, total: 86740,
      items: [['nasi gulai ayam', 30500], ['Nasi Gembung goreng', 30500], ['Nasi Ayam +telor', 37500],
              ['nasi ayam bakar', 30500], ['rendang ati', 22000], ['goreng jengkol', 17000],
              ['Nasi Ayam Cabe ijo', 30500], ['rendang daging', 23000]].map(([nama, harga]) => ({ nama, qty: 1, harga })),
      biaya: [{ label: 'Biaya Pengiriman', nominal: 15000 }, { label: 'Biaya Pemesanan', nominal: 2000 }],
      diskon: [{ label: 'Promo', nominal: 99675, untuk: 'menu' }, { label: 'Group', nominal: 19935, untuk: 'menu' },
               { label: 'Diskon ongkir', nominal: 10000, untuk: 'biaya' }, { label: '10%', nominal: 22150, untuk: 'menu' }] } }]
};

const STUB = `<script>
window.google = { script: { run: new Proxy({}, { get(t, k) {
  if (k === 'withSuccessHandler') return fn => (window.__ok = fn, google.script.run);
  if (k === 'withFailureHandler') return fn => (window.__err = fn, google.script.run);
  return (...a) => { window.__rpc = { fn: k, args: a }; (window.__rpcs = window.__rpcs || []).push(k);
    const balas = window.__balas && k in window.__balas ? window.__balas[k] : ${JSON.stringify(DATA)};
    const ok = window.__ok; // handler milik panggilan INI (panggilan berikutnya boleh menggantinya)
    setTimeout(() => ok && ok(balas), window.__tunda || 20); };
}})}};
</script>`;

let gagal = 0;
const cek = (nama, syarat, detail) => {
  console.log(`${syarat ? 'OK   ' : 'GAGAL'} ${nama}${detail ? '  — ' + detail : ''}`);
  if (!syarat) gagal++;
};

(async () => {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (e) { console.error('playwright belum terpasang: npm i -D playwright'); process.exit(2); }

  const berkas = path.join(os.tmpdir(), 'kodomo-smoke.html');
  fs.writeFileSync(berkas, STUB + render().html);

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const galat = [];
  page.on('pageerror', e => galat.push(String(e)));

  await page.goto('file://' + berkas);
  await page.evaluate(() => {
    try {
      localStorage.setItem('kodomo_tutorial_seen', 'true');
      localStorage.setItem('kodomoTutorialDone', 'true');
    } catch (e) {}
  });
  await page.reload();
  await page.waitForTimeout(2000);
  cek('form catat manual terlipat secara default', !(await page.isVisible('#submitBtn')));
  await page.click('#catatLipat summary');

  cek('halaman termuat tanpa galat JS', galat.length === 0, galat[0]);
  cek('dasbor pertama dipanggil',
    await page.evaluate(() => !!window.__rpc || !!document.querySelector('.lb-item')));
  // Leaderboard default = gelembung (JsGelembung)
  cek('leaderboard gelembung ter-render',
    (await page.locator('#viewLeaderboard .bb').count()) === 3);
  cek('gelembung dosa ditandai .neg & saldo disingkat',
    (await page.locator('#viewLeaderboard .bb.neg').count()) === 1 &&
    (await page.textContent('#viewLeaderboard .bb.neg .bb-nilai')) === '−165K');
  const luas = await page.$$eval('#viewLeaderboard .bb', els => els.map(e => e.getBoundingClientRect().width));
  cek('gelembung terbesar = saldo terbesar', luas[0] > luas[1] && luas[1] > luas[2], luas.join(' '));
  // Gelembung tak pernah diam (fisika jalan terus) → lewati cek "stabil" Playwright.
  await page.locator('#viewLeaderboard .bb').first().click({ force: true });
  await page.waitForTimeout(150);
  cek('ketuk gelembung → kartu rincian terbuka',
    (await page.locator('#viewLeaderboard .bb-detail .lb-item.open').count()) === 1 &&
    /Ochi/.test(await page.textContent('#viewLeaderboard .bb-detail .lb-name')));
  const bb = await page.locator('#viewLeaderboard .bb').nth(1).boundingBox();
  await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await page.mouse.down();
  await page.mouse.move(bb.x + bb.width / 2 + 60, bb.y + bb.height / 2 + 5, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  cek('seret gelembung tidak mengganti pilihan',
    /Ochi/.test(await page.textContent('#viewLeaderboard .bb-detail .lb-name')));
  await page.click('#viewLeaderboard .papan-mode [data-mode="daftar"]');
  cek('mode Daftar: leaderboard baris ter-render',
    (await page.locator('#viewLeaderboard .lb-item').count()) === 3);
  cek('baris dosa ditandai .neg',
    (await page.locator('#viewLeaderboard .lb-item.neg').count()) === 1);
  await page.click('#viewLeaderboard .papan-mode [data-mode="gelembung"]');
  cek('kembali ke mode Gelembung', (await page.locator('#viewLeaderboard .bb').count()) === 3);
  cek('riwayat: top-up menunggu bertanda',
    (await page.locator('#viewRiwayat .hx-row.menunggu .hx-tunda').count()) === 1);
  cek('tab resto terisi', (await page.locator('#viewResto .resto-item').count()) === 1);
  // Filter & urutan tab Resto (urut jumlah = transaksi TOTAL, bukan yang dipakai)
  const urutanResto = () => page.$$eval('#viewResto .resto-item', els => els.map(e => e.dataset.nama).join());
  await page.evaluate(() => {
    dataResto = [
      { nama: 'Bakso', rata: 15000, jumlah: 12, dipakai: 9, min: 1, max: 2 },
      { nama: 'Ayam', rata: 25000, jumlah: 40, dipakai: 30, min: 1, max: 2 },
      { nama: 'Kopi', rata: 8000, jumlah: 20, dipakai: 15, min: 1, max: 2 }];
    restoUrut = 'murah'; restoFilter = ''; renderRestoBoard();
  });
  cek('resto: urut harga termurah', (await urutanResto()) === 'Kopi,Bakso,Ayam', await urutanResto());
  await page.evaluate(() => { const s = document.getElementById('restoUrut'); s.value = 'ramai'; s.dispatchEvent(new Event('change')); });
  cek('resto: urut transaksi total terbanyak', (await urutanResto()) === 'Ayam,Kopi,Bakso', await urutanResto());
  await page.evaluate(() => { const s = document.getElementById('restoUrut'); s.value = 'mahal'; s.dispatchEvent(new Event('change')); });
  cek('resto: urut harga termahal', (await urutanResto()) === 'Ayam,Bakso,Kopi', await urutanResto());
  await page.evaluate(() => { const s = document.getElementById('restoFilter'); s.value = 'Bakso'; s.dispatchEvent(new Event('change')); });
  cek('resto: filter satu resto → hanya itu, rincian terbuka',
    (await urutanResto()) === 'Bakso' && (await page.locator('#viewResto .resto-item.open').count()) === 1);
  await page.evaluate(() => { const s = document.getElementById('restoFilter'); s.value = ''; s.dispatchEvent(new Event('change')); });
  cek('resto: kembali ke semua resto', (await page.locator('#viewResto .resto-item').count()) === 3);

  // Tema: default Gelap, lalu berputar dua langkah kembali ke awal.
  const kelas = () => page.evaluate(() =>
    [...document.body.classList].sort().join(' ') || '(gelap)');
  const tema = [await kelas()];
  for (let i = 0; i < 2; i++) {
    await page.click('#themeBtn');
    await page.waitForTimeout(80);
    tema.push(await kelas());
  }
  cek('tema default Gelap', tema[0] === '(gelap)', tema[0]);
  cek('siklus tema dua langkah kembali ke awal',
    tema[2] === tema[0] && new Set(tema.slice(0, 2)).size === 2, tema.join(' → '));

  // Grafik saldo harian (hanya di layar lebar).
  await page.click('.stat[data-metric="pahala"]');
  await page.waitForTimeout(300);
  const garis = await page.locator('#modalList .grafik-garis').count();
  const label = await page.locator('#modalList .grafik-ujung').count();
  cek('grafik saldo tergambar', garis > 0, garis + ' garis');
  cek('tiap garis punya label ujung', garis === label, `${garis} garis / ${label} label`);
  await page.click('#modalClose');

  // Checkout Kopdos: klien hanya boleh mengirim id + qty, tanpa harga.
  await page.click('#kopdosBtn');
  await page.waitForTimeout(200);
  await page.selectOption('#kopdosNama', 'Ochi');
  await page.click('.kop-row [data-aksi="tambah"]');
  await page.click('.kop-row [data-aksi="tambah"]');
  cek('total keranjang 2 unit', (await page.textContent('#kopdosTotal')) === '70.000');
  await page.click('#kopdosCheckout');
  await page.waitForTimeout(400);
  const rpc = await page.evaluate(() => window.__rpc);
  cek('checkout memanggil submitBelanja', rpc && rpc.fn === 'submitBelanja', JSON.stringify(rpc));
  cek('payload tanpa harga',
    rpc && JSON.stringify(rpc.args[0]) === '{"nama":"Ochi","items":[{"id":"tissue","qty":2}]}',
    JSON.stringify(rpc && rpc.args[0]));

  // Top-up yang menunggu notifikasi bank tampil (hanya info, tanpa tombol setujui).
  const teksTopup = (await page.textContent('#topupMenunggu')).replace(/\s+/g, ' ').trim();
  cek('top-up menunggu verifikasi tampil', await page.isVisible('#topupMenunggu') &&
    teksTopup.includes('Jana') && teksTopup.includes('120.000'), teksTopup.slice(0, 60));

  // Pesanan Masuk: bagi invoice Grab per orang lalu simpan.
  cek('banner pesanan menunggu tampil', await page.isVisible('#pesananBanner'),
    (await page.textContent('#pesananBanner')).replace(/\s+/g, ' ').trim());
  await page.click('#pesananBanner');
  await page.waitForTimeout(200);
  cek('1 pesanan → langsung ke layar bagi', await page.isVisible('#psnBagi'));
  await page.click('.psn-unit[data-i="0"]');
  cek('ketuk menu tanpa memilih orang → diingatkan',
    (await page.textContent('#toast')).includes('Pilih orangnya dulu'));
  cek('tombol simpan nonaktif sebelum semua terbagi', await page.isDisabled('#psnSimpan'));
  const tetapkan = async (nama, unit) => {
    if (nama === 'Saya') await page.click('.psn-chip[data-nama="__SAYA__"]');
    else await page.selectOption('#psnTambah', nama);
    for (const i of unit) await page.click(`.psn-unit[data-i="${i}"]`);
  };
  await tetapkan('Ochi', [0, 1]);
  await tetapkan('Jana', [2]);
  await tetapkan('Jana', [3]);       // Jana dipilih lagi → slot TITIPAN baru (Jana#2)
  await tetapkan('Saya', [4, 5]);
  await tetapkan('Kumala', [6, 7]);
  const chipJana = await page.$$eval('.psn-chip', cs => cs
    .filter(c => c.dataset.nama.replace(/#\d+$/, '') === 'Jana')
    .map(c => ({ label: c.textContent.replace(/\s+/g, ' ').trim(), warna: c.style.getPropertyValue('--w') })));
  cek('titipan: Jana punya 2 chip dengan warna berbeda',
    chipJana.length === 2 && chipJana[0].warna !== chipJana[1].warna,
    chipJana.map(c => `${c.label} [${c.warna}]`).join(' | '));
  const status = await page.textContent('#psnStatus');
  cek('semua terbagi → status hijau & jumlah = total', status.includes('✓') && status.includes('86.740'), status);
  cek('tombol simpan aktif untuk 3 orang (Saya tidak dicatat)',
    !(await page.isDisabled('#psnSimpan')) && (await page.textContent('#psnSimpan')).includes('3 orang'));
  await page.click('#psnSimpan');
  await page.waitForTimeout(300);
  const rpcPsn = await page.evaluate(() => window.__rpc);
  // Ringkas = pasangan [slot, bayar]: kunci objek '__SAYA__' hilang di google.script.run.
  const rk = rpcPsn && Array.isArray(rpcPsn.args[2]) ? rpcPsn.args[2].reduce((a, x) => a + x[1], 0) : 0;
  cek('simpan memanggil simpanPesanan dengan penugasan & ringkas',
    rpcPsn && rpcPsn.fn === 'simpanPesanan' && rpcPsn.args[1].length === 8 && rk === 86740,
    rpcPsn && JSON.stringify(rpcPsn.args[2]));
  cek('titipan dikirim sebagai slot tersendiri (Jana#2)',
    rpcPsn && rpcPsn.args[1][3] === 'Jana#2' && rpcPsn.args[2].some(x => x[0] === 'Jana#2'));

  // Invoice email yang gagal dibaca otomatis harus terlihat, bukan hilang senyap.
  await page.evaluate(() => {
    dataPesanan = [];
    dataInvoiceGagal = [{ waktu: '28 Oct 2026 • 11:02', alasan: 'Hasil baca invoice tidak seimbang' }];
    renderBannerPesanan();
  });
  const teksBanner = (await page.textContent('#pesananBanner')).replace(/\s+/g, ' ').trim();
  cek('invoice email gagal → banner peringatan tampil', await page.isVisible('#pesananBanner') &&
    teksBanner.includes('gagal dibaca'), teksBanner);
  await page.click('#pesananBanner');
  await page.waitForTimeout(200);
  cek('daftar menampilkan rincian kegagalan', await page.isVisible('.psn-gagal'));
  await page.evaluate(() => { window.__balas = { cobaLagiInvoiceGagal: { ringkas: { baru: 0 }, data: null } }; });
  await page.evaluate(() => { window.__rpc = null; window.__render0 = render; window.render = () => {}; });
  await page.click('#psnBacaUlang');
  await page.waitForTimeout(100);
  cek('tombol "Baca ulang" memanggil cobaLagiInvoiceGagal',
    (await page.evaluate(() => window.__rpc && window.__rpc.fn)) === 'cobaLagiInvoiceGagal');
  await page.evaluate(() => { window.__balas = {}; window.render = window.__render0; });
  await page.click('#psnTutupGagal');
  await page.waitForTimeout(200);
  cek('modal punya jalan cadangan unggah screenshot manual', await page.isVisible('#psnUnggahManual'));
  cek('tutup peringatan memanggil hapusCatatanInvoiceGagal',
    (await page.evaluate(() => window.__rpc && window.__rpc.fn)) === 'hapusCatatanInvoiceGagal');

  await page.click('#pesananClose');
  // Struk GoFood: 2 screenshot satu pesanan → parseStrukGofood([{base64, mime}, …])
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.evaluate(() => { window.__rpc = null; window.__render0 = render; });
  await page.setInputFiles('#gofoodFile', [
    { name: 'gf1.png', mimeType: 'image/png', buffer: PNG }, { name: 'gf2.png', mimeType: 'image/png', buffer: PNG }]);
  await page.waitForTimeout(400);
  const rpcGf = await page.evaluate(() => window.__rpc);
  cek('upload struk GoFood memanggil parseStrukGofood dengan 2 gambar',
    rpcGf && rpcGf.fn === 'parseStrukGofood' && Array.isArray(rpcGf.args[0]) && rpcGf.args[0].length === 2 &&
    rpcGf.args[0].every(g => g.base64 && /^image\//.test(g.mime)), rpcGf && rpcGf.fn);
  await page.evaluate(() => document.getElementById('pesananModal').classList.remove('show'));
  // Ambil invoice Grab: SCREENING dulu (tanpa Gemini) → Abaikan / Detail (regex) → Gemini bila tak seimbang.
  const KANDIDAT = [
    { id: 'm1', pesananId: 'A-X1', resto: 'Fore Coffee - Ciledug', total: 80680, waktu: '05 Dec 26 09:10', luarJam: false },
    { id: 'm2', pesananId: 'A-X2', resto: 'Sambel Judes', total: 43720, waktu: '05 Dec 26 19:02', luarJam: true }];
  await page.evaluate(k => { window.__balas = { screeningInvoice: { kandidat: k } }; window.__rpcs = []; }, KANDIDAT);
  await page.click('#tagihanBtn');
  await page.click('#ambilInvoiceBtn');
  await page.waitForTimeout(300);
  cek('Ambil invoice → screening (bukan baca penuh), daftar receipt tampil',
    (await page.evaluate(() => window.__rpcs.join())) === 'screeningInvoice' &&
    (await page.locator('.psn-email').count()) === 2 && /Receipt Grab/.test(await page.textContent('#pesananJudul')));
  cek('order luar jam kerja diberi label', /luar jam kerja/.test(await page.textContent('.psn-email[data-id="m2"]')));
  await page.click('.psn-email[data-id="m2"] [data-aksi="abaikan"]');
  await page.waitForTimeout(100);
  const rpcAbai = await page.evaluate(() => window.__rpc);
  cek('Abaikan → abaikanInvoiceEmail(id) & langsung hilang dari daftar',
    rpcAbai.fn === 'abaikanInvoiceEmail' && rpcAbai.args[0] === 'm2' && (await page.locator('.psn-email').count()) === 1);
  await page.evaluate(() => { window.__balas = { detailInvoiceEmail: { ok: false, masalah: ['menu + biaya − diskon = 1, padahal total 2'] } }; });
  await page.click('.psn-email[data-id="m1"] [data-aksi="detail"]');
  await page.waitForTimeout(200);
  const rpcDet = await page.evaluate(() => window.__rpc);
  cek('Detail → urai regex dulu (pakaiGemini=false)', rpcDet.fn === 'detailInvoiceEmail' && rpcDet.args.join() === 'm1,false');
  cek('regex tak seimbang → masalah ditampilkan + opsi Gemini',
    /tidak seimbang/.test(await page.textContent('.psn-email[data-id="m1"]')) &&
    /Gemini/.test(await page.textContent('.psn-email[data-id="m1"] [data-aksi="detail"]')));
  await page.evaluate(([p, data]) => { window.__balas = { detailInvoiceEmail: { ok: true, pesanan: p, data } }; },
    [DATA.pesanan[0], DATA]);
  await page.click('.psn-email[data-id="m1"] [data-aksi="detail"]');
  await page.waitForTimeout(300);
  const rpcGem = await page.evaluate(() => window.__rpc);
  cek('opsi Gemini → detailInvoiceEmail(id, true)', rpcGem.fn === 'detailInvoiceEmail' && rpcGem.args.join() === 'm1,true');
  cek('berhasil → langsung ke layar bagi pesanan', await page.isVisible('#psnBagi'));
  cek('alur screening tanpa galat JS', galat.length === 0, galat[0]);
  await page.evaluate(() => {
    window.__balas = {}; window.__tunda = 0;
    document.getElementById('pesananModal').classList.remove('show');
  });

  // Mode admin: daftar top-up ber-PIN (TopUp.js adminDaftarTopUp / adminPutuskanTopUp)
  const ADM = [
    { id: 'T1', waktu: '28 Oct 2026 • 10:00', nama: 'Jana', nominal: 50000, status: 'menunggu', pengirim: 'JANA P', keterangan: '', notifikasi: null },
    { id: 'T2', waktu: '28 Oct 2026 • 09:00', nama: 'Ochi', nominal: 75000, status: 'email', pengirim: 'Ochi', keterangan: 'Melalui BCA',
      notifikasi: { pengirim: 'OCHI W', bank: 'BCA', waktu: '28 Oct • 09:01' } }
  ];
  await page.evaluate(a => { window.__balas = { adminDaftarTopUp: a }; }, ADM);
  await page.click('#adminBtn');
  cek('🔐 membuka modal admin dengan form PIN', await page.isVisible('#admPin'));
  await page.fill('#admPin', '246810');
  await page.click('#admMasukBtn');
  await page.waitForTimeout(200);
  const rpcAdm = await page.evaluate(() => window.__rpc);
  cek('PIN dikirim ke adminDaftarTopUp', rpcAdm.fn === 'adminDaftarTopUp' && rpcAdm.args[0] === '246810');
  cek('tab Menunggu: hanya yang menunggu, jumlah benar',
    (await page.$$eval('.adm-item', el => el.length)) === 1 && (await page.textContent('#admJmlMenunggu')) === '1');
  await page.click('.adm-filter [data-filter="semua"]');
  cek('tab Semua: yang terkonfirmasi email ditandai + notifikasi bank',
    /Terkonfirmasi email/.test(await page.textContent('.adm-item.ok')) && /OCHI W/.test(await page.textContent('.adm-item.ok')));
  await page.click('.adm-filter [data-filter="menunggu"]');
  await page.evaluate(() => { window.__rpc = null; });
  await page.click('.adm-tolak');
  cek('Tolak butuh dua ketukan', (await page.evaluate(() => window.__rpc)) === null && /Yakin/.test(await page.textContent('.adm-tolak')));
  // Server lambat (600 ms): status harus berubah SEBELUM server membalas (optimistis).
  await page.evaluate(() => {
    window.__balas = { adminPutuskanTopUp: { id: 'T1', status: 'manual' } };
    window.__rpcs = []; window.__tunda = 600;
  });
  await page.click('.adm-setujui');
  const rpcPut = await page.evaluate(() => window.__rpc);
  cek('Setujui memanggil adminPutuskanTopUp(pin, id, "setujui")',
    rpcPut && rpcPut.fn === 'adminPutuskanTopUp' && rpcPut.args.join() === '246810,T1,setujui', JSON.stringify(rpcPut));
  cek('optimistis: antrean langsung kosong sebelum server membalas',
    (await page.textContent('#admJmlMenunggu')) === '0' && await page.isVisible('.adm-kosong'));
  await page.click('.adm-filter [data-filter="semua"]');
  cek('selama menyimpan: item bertanda "Menyimpan…"', /Menyimpan/.test(await page.textContent('#admDaftar')));
  await page.waitForTimeout(1500);
  const rpcs = await page.evaluate(() => window.__rpcs.join());
  cek('setelah server membalas: dasbor dimuat ulang sekali',
    rpcs === 'adminPutuskanTopUp,getDashboardData', rpcs);
  cek('tanda "Menyimpan…" hilang & status disetujui manual',
    !/Menyimpan/.test(await page.textContent('#admDaftar')) && /Disetujui manual/.test(await page.textContent('#admDaftar')));
  await page.evaluate(() => { window.__tunda = 0; });
  // Hitung ulang harga resto dari Mode Admin (Resto.js → adminHitungResto)
  await page.evaluate(data => { window.__rpc = null; window.__balas = { adminHitungResto: { jumlah: 1, data } }; }, DATA);
  await page.click('#admResto');
  await page.waitForTimeout(200);
  const rpcResto = await page.evaluate(() => window.__rpc);
  cek('tombol "Hitung ulang" harga resto memanggil adminHitungResto(pin)',
    rpcResto && rpcResto.fn === 'adminHitungResto' && rpcResto.args[0] === '246810', JSON.stringify(rpcResto));

  // Traktir: chip nama (tanpa yang traktir & KAS), nominal sama + ubah per orang,
  // satu submitAmalanBatch: Dosa tiap yang ditraktir + Pahala total yang traktir.
  await page.evaluate(() => { document.querySelectorAll('.show[id$="Modal"]').forEach(m => m.classList.remove('show')); window.__balas = {}; });
  await page.click('#toggle [data-tipe="Traktir"]');
  await page.selectOption('#nama', 'Ochi');
  await page.dispatchEvent('#nama', 'change');
  const chipTraktir = await page.$$eval('#traktirChips .traktir-chip', b => b.map(x => x.dataset.nama).join());
  cek('traktir: chip tanpa yang traktir & KAS', chipTraktir === 'Jana,Kumala,Mako', chipTraktir);
  cek('traktir: grup terlipat, ringkasan jumlah orang tampil', !(await page.isVisible('#traktirChips .traktir-chip')) &&
    (await page.textContent('#traktirChips summary')).includes('3 orang'));
  await page.click('#traktirChips summary');
  await page.fill('#traktirSama', '20000');
  await page.click('#traktirChips [data-nama="Jana"]');
  await page.click('#traktirChips [data-nama="Kumala"]');
  await page.fill('#traktirBaris input[data-nama="Kumala"]', '15000');
  await page.click('#traktirChips [data-nama="Mako"]');
  await page.fill('#traktirBaris input[data-nama="Mako"]', '10000');
  await page.fill('#keterangan', 'kopi');
  await page.click('#submitBtn');
  const rpcTr = await page.evaluate(() => window.__rpc);
  const harap = [
    { nama: 'Jana', tipe: 'Dosa', nominal: 20000, tanpaInfaq: true, keterangan: 'Ditraktir Ochi: kopi' },
    { nama: 'Kumala', tipe: 'Dosa', nominal: 15000, tanpaInfaq: true, keterangan: 'Ditraktir Ochi: kopi' },
    { nama: 'Ochi', tipe: 'Pahala', nominal: 45000, keterangan: 'Traktir Jana, Kumala, Mako: kopi' }];
  cek('traktir: satu submitAmalanBatch (Dosa tanpa infaq, admin tanpa Dosa, Pahala total)',
    rpcTr && rpcTr.fn === 'submitAmalanBatch' && JSON.stringify(rpcTr.args[0]) === JSON.stringify(harap), JSON.stringify(rpcTr && rpcTr.args));
  await page.waitForTimeout(300);
  cek('traktir: pilihan dikosongkan setelah tersimpan', (await page.$$('#traktirBaris input')).length === 0);
  // Mako (admin) sebagai yang traktir: tiap yang ditraktir dapat Dosa, tanpa baris Pahala admin.
  await page.selectOption('#nama', 'Mako');
  await page.dispatchEvent('#nama', 'change');
  if (!(await page.isVisible('#traktirChips .traktir-chip'))) await page.click('#traktirChips summary');
  await page.fill('#traktirSama', '12000');
  await page.click('#traktirChips [data-nama="Ochi"]');
  await page.click('#submitBtn');
  const rpcMk = await page.evaluate(() => window.__rpc);
  cek('traktir: Mako mentraktir → hanya Dosa yang ditraktir',
    rpcMk.fn === 'submitAmalanBatch' && JSON.stringify(rpcMk.args[0]) ===
    JSON.stringify([{ nama: 'Ochi', tipe: 'Dosa', nominal: 12000, tanpaInfaq: true, keterangan: 'Ditraktir Mako: kopi' }]), JSON.stringify(rpcMk.args));
  await page.waitForTimeout(300);
  // Nama halaman di-set SETELAH masuk mode Traktir → langsung jadi yang traktir.
  await page.selectOption('#nama', '');
  await page.selectOption('#sayaPilih', 'Jana');
  cek('traktir: nama di kartu "Saldo kamu" langsung jadi yang traktir', (await page.inputValue('#nama')) === 'Jana' &&
    !(await page.$$eval('#traktirChips .traktir-chip', b => b.some(x => x.dataset.nama === 'Jana'))));

  await browser.close();
  console.log(gagal ? `\n${gagal} pemeriksaan GAGAL` : '\nsemua pemeriksaan lolos');
  process.exit(gagal ? 1 : 0);
})();
