/**
 * Entry point. Merangkai peta, layer GeoServer, splat, dan panel.
 *
 * Urutan boot dibuat supaya tiap bagian bisa gagal sendiri tanpa
 * menjatuhkan yang lain: kalau GeoServer mati, splat tetap tampil;
 * kalau CDN splat tidak bisa diakses, peta dan layer tetap jalan.
 */

import { PUSAT, ZOOM_AWAL, PITCH_AWAL, BEARING_AWAL } from './config.js';
import { buatPeta, gantiBasemap, gambarSeperlunya } from './map.js';
import { Layers } from './layers.js';
import { Lod2 } from './lod2.js';
import { Buildings } from './buildings.js';
import { InfoGedung } from './infogedung.js';
import { Banjir } from './banjir.js';
import { Splat } from './splat.js';
import { initPanel } from './panel.js';

const CATATAN_MODE = {
  lod1: 'Blok beratap rata dari tapak LOD0, tinggi diukur dari bentuk 3D LOD2.',
  lod2: 'Bentuk 3D LOD2 bertekstur foto drone, 34 gedung. Arahkan kursor untuk menyorot satu gedung.',
  splat: 'Gaussian splatting hasil pemotretan drone FTSPK.',
};

const map = buatPeta('map');

/* Dipasang sebelum apa pun yang menggambar, supaya tidak ada gelung
   gambar yang sempat terpasang di luar kendalinya. */
const bangunkanGambar = gambarSeperlunya(map);

const layers = new Layers(map);
const lod2 = new Lod2(map, bangunkanGambar);
const buildings = new Buildings(map, { bangunkanGambar, lod2 });
const banjir = new Banjir(map, bangunkanGambar);
const splat = new Splat(map);
const infoGedung = new InfoGedung(map, lod2, buildings);

buildings.banjir = banjir;

let mode = 'splat';

// Dideklarasikan terpisah dari penugasan: handler panel bisa terpanggil
// saat initPanel masih berjalan, dan `const` akan melempar TDZ di situ,
// bukan sekadar memberi undefined.
let ui;
ui = initPanel({
  onMode: (v) => setMode(v),
  onBasemap: (v) => gantiBasemap(map, v),
  onLayer: async (id, aktif) => {
    const def = layers.def(id);
    if (aktif) {
      ui.setStatusLayer(id, 'memuat', 'memuat...');
      /* Ubin raster pertama kali harus digambar GeoServer dulu, dan
         untuk orthofoto 6346 x 4716 itu bisa beberapa detik. Tanpa
         penanda, layar cuma diam. */
      if (def?.tipe !== 'wfs') ui.setLoading(true, `Memuat ${def?.nama || id}`, 'ubin dari GeoServer');
    }
    const hasil = await layers.setAktif(id, aktif);
    if (aktif) tungguUbin(() => ui.setLoading(false));
    ui.setStatusLayer(
      id,
      hasil,
      hasil === 'galat' ? 'tidak tersedia di GeoServer' : def?.catatan || def?.typeName
    );
  },

  onBanjir: async (nyala, tinggi) => {
    if (nyala && !banjir.siap) {
      ui.setLoading(true, 'Menyiapkan genangan', 'membaca DTM kampus');
      const ok = await banjir.siapkan();
      ui.setLoading(false);
      if (!ok) {
        ui.setBanjirTersedia(false, 'data/dtm.png belum dibuat');
        return;
      }
    }
    banjir.setTinggi(tinggi);
    banjir.setNyala(nyala);
    perbaruiBanjir();
  },

  onTinggiBanjir: (tinggi) => {
    banjir.setTinggi(tinggi);
    perbaruiBanjir();
  },

  onApi: (nyala) => {
    buildings.setApi(nyala);
  },

  onSorotGedung: () => {
    if (buildings.terpilih != null) buildings.sorotKamera(buildings.terpilih);
  },

  onInfoGedung: () => infoGedung.buka(),

  onNomor: (nyala) => infoGedung.setNomor(nyala),

  onOpacity: (v) => {
    /* Opasitas tidak memancarkan event peta apa pun, jadi kalau peta
       sedang diam tidak ada yang membangunkannya. */
    bangunkanGambar();
    if (!splat.setOpacity(v)) {
      ui.matikanOpasitas('Plugin splat v0.2.9 tidak menyediakan pengatur opasitas.');
    }
  },
});

/* -------------------------------------------------------------- banjir -- */

/**
 * Tunggu sampai peta selesai memuat ubin, lalu jalankan fn.
 *
 * `idle` dipancarkan waktu tidak ada lagi ubin yang ditunggu dan tidak
 * ada animasi berjalan. Diberi batas waktu karena satu ubin yang gagal
 * bisa membuat `idle` tidak pernah datang, dan penanda muat yang tidak
 * mau hilang lebih buruk daripada penanda yang hilang kecepatan.
 */
function tungguUbin(fn, batas = 20000) {
  let selesai = false;
  const sekali = () => {
    if (selesai) return;
    selesai = true;
    map.off('idle', sekali);
    fn();
  };
  map.once('idle', sekali);
  setTimeout(sekali, batas);
}

/* Koma desimal, seperti angka lain di halaman ini. */
const meter = (v) => Number(v).toLocaleString('id-ID', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});

/** Perbarui semua teks dan layer yang bergantung pada muka air. */
function perbaruiBanjir() {
  buildings.perbaruiBanjir();

  if (!banjir.nyala || !banjir.meta) {
    ui.setRingkasBanjir('—');
  } else {
    let kena = 0;
    let terdalam = 0;
    for (const p of buildings.indeks?.values() || []) {
      const { tergenang, dalam } = banjir.periksaGedung(p);
      if (tergenang) {
        kena++;
        terdalam = Math.max(terdalam, dalam);
      }
    }
    const total = buildings.indeks?.size || 0;
    ui.setRingkasBanjir(
      kena === 0
        ? `Belum ada gedung yang tergenang. Muka air ${meter(banjir.meta.acuan + banjir.tinggi)} m dpl.`
        : `${kena} dari ${total} gedung tergenang, terdalam ${meter(terdalam)} m.`
    );
  }

  tulisBanjirGedung();
}

function tulisBanjirGedung() {
  const p = buildings.terpilih == null ? null : buildings.indeks.get(buildings.terpilih);
  if (!p) return;
  if (!banjir.nyala) {
    ui.setBanjirGedung('Simulasi banjir mati.');
    return;
  }
  const { tergenang, dalam } = banjir.periksaGedung(p);
  ui.setBanjirGedung(
    tergenang
      ? `Tergenang ${meter(dalam)} m di lantai dasar.`
      : `Aman: tanahnya ${meter(p.tanah - (banjir.meta.acuan + banjir.tinggi))} m di atas muka air.`
  );
}

/* ---------------------------------------------------------------- mode -- */

function setMode(v) {
  mode = v;
  /* Ganti mode membuang atau memasang mesh, tanpa event peta. */
  bangunkanGambar(3000);
  ui?.setCatatanMode(CATATAN_MODE[v] || '');
  buildings.setMode(v);
  splat.setTampil(v === 'splat');

  /* Di mode splat, air dan sorotan gedung digambar di lintasan sesudah
     splat; kalau tidak, keduanya tertutup rapat. Keterangan panjangnya
     ada di _pasangLintasanSplat() milik js/banjir.js. */
  banjir.setDiAtasSplat(v === 'splat');
  lod2.setDiAtasSplat(v === 'splat');

  // Ketiga mode sama-sama 3D, jadi kamera yang datar tidak masuk akal.
  if (map.getPitch() < 10) map.easeTo({ pitch: PITCH_AWAL, duration: 400 });
}

/* ---------------------------------------------------------------- boot -- */

splat.on('mulai', ({ def }) => {
  ui.setLoading(true, 'Memuat splat', `Kualitas penuh · ${def.ukuran}`);
  ui.setStatus('Memuat', 'memuat');
});

splat.on('selesai', ({ def, detik }) => {
  /* Mesh baru masuk adegan tanpa event peta, dan spark masih menyusun
     urutan gaussian beberapa bingkai sesudahnya. */
  bangunkanGambar(4000);
  ui.setLoading(false);
  ui.setStatus('Siap', 'siap');
  ui.setInfoSplat(
    `${def.jumlah.toLocaleString('id-ID')} splat, ${def.ukuran}, ${detik.toFixed(1)} s`
  );
});

splat.on('galat', (pesan) => {
  ui.setLoading(false);
  ui.setStatus('Splat gagal', 'galat');
  ui.setInfoSplat(pesan);
});

/*
 * Ubin raster yang gagal tidak terdeteksi addSource().
 *
 * Untuk layer vektor, _tambahWfs() menunggu fetch-nya dan tahu kalau
 * gagal. Untuk raster tidak ada yang ditunggu: addSource() langsung
 * berhasil, dan kegagalan ubinnya baru datang belakangan sebagai event
 * `error` milik peta. Tanpa pendengar ini, panel akan terus bilang
 * "siap" untuk layer yang di layar tidak pernah muncul.
 */
map.on('error', (e) => {
  const id = layers.idDariSource(e?.sourceId);
  if (!id) return;
  layers.status.set(id, 'galat');
  ui.setStatusLayer(id, 'galat', alasanGagal(layers.def(id)));
});

/**
 * Kenapa satu layer gagal, dikatakan menurut asal datanya.
 *
 * Sejak permukaan kampus memakai tile statis di dalam repo,
 * "GeoServer jalan?" jadi saran yang salah untuknya: GeoServer tidak
 * ada hubungannya, dan yang menolong justru memanggang ulang ubinnya.
 * Saran itu masih benar untuk tiga layer vektor yang memang dibaca
 * dari GeoServer.
 */
function alasanGagal(def) {
  if (def?.tipe === 'tile') return 'ubin lokal hilang — jalankan panggang-tile.py';
  if (def?.tipe === 'wfs') return 'tidak terbaca — GeoServer jalan?';
  return 'ubin ditolak — GeoServer jalan?';
}

buildings.onPilih((g) => {
  ui.setGedung(g);
  ui.setApiAktif(buildings.apiMenyala);
  infoGedung.setGedung(g);
  if (g) tulisBanjirGedung();
});

map.on('load', async () => {
  /* Urutannya menentukan urutan layer. lod2 lebih dulu supaya jalanya
     duduk tepat di atas sekat dasar; layer gedung menyusul di atasnya,
     dan raster GeoServer disisipkan di bawah sekat. */
  const adaLod2 = await lod2.siapkan();
  const adaGedung = await buildings.siapkan();

  if (!adaGedung) ui.setStatus('Data gedung?', 'galat');
  if (!adaLod2) ui.setModeTersedia('lod2', false, 'data/lod2.bin belum dibuat');
  ui.setGedung(null);

  /* Baru di sini, bukan di konstruktor: setMode menyentuh buildings,
     banjir dan lod2, dan ketiganya baru ada sesudah siapkan(). */
  setMode(mode);
  if (adaGedung) infoGedung.siapkanNomor();

  // Layer yang ditandai aktif di config.js dinyalakan sekarang.
  for (const d of layers.status.keys()) {
    if (!layers.def(d)?.aktif) continue;
    const def = layers.def(d);
    const asal = def.tipe === 'tile' ? 'ubin dari repo' : 'ubin dari GeoServer';
    if (def.tipe !== 'wfs') ui.setLoading(true, `Memuat ${def.nama}`, asal);
    const hasil = await layers.setAktif(d, true);
    if (def.tipe !== 'wfs') tungguUbin(() => ui.setLoading(false));
    ui.setStatusLayer(d, hasil, hasil === 'galat' ? alasanGagal(def) : undefined);
  }

  if (await splat.siapkan()) {
    /* Harus sesudah addControl milik splat: pendengar `render` dipanggil
       menurut urutan pendaftaran, dan sorotan gedung baru bisa digambar
       di atas splat kalau pendengarnya didaftarkan belakangan. */
    lod2.pasangLintasanSplat();
    await splat.muat();
  }
});

/* Tombol pulang ke tampilan awal, lewat dobel klik pada logo. */
document.querySelector('.app-header__logos').addEventListener('dblclick', () => {
  map.easeTo({ center: PUSAT, zoom: ZOOM_AWAL, pitch: PITCH_AWAL, bearing: BEARING_AWAL });
});

// Memudahkan debug dari console browser.
window.KT = { map, layers, lod2, buildings, infoGedung, banjir, splat };
