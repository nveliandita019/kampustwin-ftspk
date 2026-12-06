/**
 * Konstanta proyek. Semua yang perlu disesuaikan per mesin atau per data
 * ada di file ini, supaya modul lain tidak perlu diubah.
 */

import { projectedUnitsPerMeter } from './mercator.js';

/**
 * Base GeoServer, lewat proxy Apache -- BUKAN langsung ke port 8080.
 *
 * Dulu halaman ini memanggil http://localhost:8080/geoserver langsung.
 * Itu lintas origin, dan GeoServer di sini tidak mengirim header
 * Access-Control-Allow-Origin, jadi setiap ubin raster ditolak peramban
 * sebelum sempat digambar. Menyalakan CORS di GeoServer juga buntu:
 * blok CORS bawaan di web.xml memakai kelas milik Tomcat, sedangkan
 * GeoServer ini berbasis Jetty, dan web.xml-nya ada di Program Files
 * yang tidak bisa ditulis tanpa hak administrator.
 *
 * Jalan keluarnya satu baris di httpd.conf: Apache meneruskan
 * /geoserver ke port 8080, jadi bagi peramban semuanya satu origin dan
 * tidak ada CORS sama sekali.
 *
 *     <IfModule mod_proxy.c>
 *         ProxyPreserveHost Off
 *         ProxyPass        /geoserver http://localhost:8080/geoserver
 *         ProxyPassReverse /geoserver http://localhost:8080/geoserver
 *     </IfModule>
 *
 * Blok itu SUDAH ditambahkan ke httpd.conf XAMPP (salinan sebelumnya
 * ada di httpd.conf.sebelum-geoserver-proxy, dan `httpd -t` bilang
 * Syntax OK). Tapi Apache harus di-restart sekali dari XAMPP Control
 * Panel supaya berlaku. Sebelum itu, /geoserver menjawab 404 dan layer
 * rasternya tidak muncul.
 *
 * ProxyPass tidak bisa ditaruh di .htaccess; harus di httpd.conf.
 */
export const GEOSERVER = '/geoserver';

/** Workspace GeoServer. */
export const WORKSPACE = 'ftspk';

/**
 * Titik awal kamera: tengah liputan orthofoto, dibaca dari bbox yang
 * dilaporkan GeoServer untuk ftspk:ortho (112,791144..112,796844 dan
 * -7,283134..-7,278932). Sebelumnya di sini ada angka kira-kira yang
 * meleset sekitar 120 m ke tenggara.
 */
export const PUSAT = [112.7940, -7.2810];
export const ZOOM_AWAL = 16.5;
export const PITCH_AWAL = 55;
export const BEARING_AWAL = -20;

/**
 * Rotasi ENU -> frame dunia plugin.
 *
 * Frame plugin adalah +X barat, +Y selatan, +Z atas, jadi dari ENU
 * (timur, utara, atas) cukup diputar 180 derajat di sumbu Z.
 * Penurunannya ada di js/mercator.js.
 *
 * PENTING: [0,0,0] bukan "tanpa rotasi". Array yang truthy membuat
 * plugin MELEWATI rotasi default-nya sendiri (rotateX 90, rotateY 180),
 * jadi [0,0,0] tetap sebuah pilihan frame, bukan netral.
 *
 * Plugin memakai Euler XYZ (rotateX lalu rotateY lalu rotateZ, lokal),
 * sementara `splat-transform -r` memakai ZYX. Dua alat, dua urutan.
 * Jangan menyalin triple dari satu ke yang lain tanpa dikonversi.
 */
export const ROTASI_ENU = [0, 0, 180];

/**
 * Posisi splat di peta. SUDAH FIX — jangan diubah tanpa mengukur ulang.
 *
 * Angka ini hasil kalibrasi manual di atas peta, 25 November 2026,
 * metode `kalibrasi_manual_di_peta`. Dulu dibaca saat jalan dari
 * data/georef.json yang ditulis panel "Posisi splat"; panel itu, berkas
 * itu, dan endpoint PHP penyimpannya sudah dicabut sekarang karena
 * posisinya tidak berubah lagi. Nilainya dipindah ke sini apa adanya,
 * jadi tampilannya persis sama dengan sebelum pencabutan.
 *
 * Yang perlu diingat kalau suatu saat diutak-atik lagi:
 *
 *   rotation  derajat, Euler XYZ milik plugin — BUKAN ZYX milik
 *             `splat-transform -r`. Jangan menyalin triple dari satu
 *             alat ke alat lain tanpa dikonversi.
 *   scale     bukan meter. Karena bug di plugin v0.2.9, scale s berarti
 *             sekitar s x 38,78 m per unit model di lintang ini.
 *             Penjelasannya di js/mercator.js.
 *   altitude  meter, negatif berarti splat diturunkan supaya permukaan
 *             tanahnya duduk di bidang nol, menyamai blok gedung.
 *
 * Cara mengukur ulangnya ada di tools/README.md. Jangan memakai
 * means.mins/maxs di meta.json untuk menebak ukuran — itu rentang
 * pendekodean domain-log, bukan posisi linear.
 */
export const GEOREF = Object.freeze({
  longitude: 112.7940232242725,
  latitude: -7.28065136184962,
  altitude: -22.5,
  rotation: Object.freeze([-91.5, -96, 0]),
  scale: 1.1831,
});

/**
 * Berkas splat. Cuma satu, dan selalu kualitas penuh.
 *
 * Dulu ada dua: penuh dan versi decimate 800 ribu gaussian yang bisa
 * dipilih di panel. Pilihan itu dicabut — yang tampil sekarang selalu
 * yang penuh, jumlah dan susunan gaussian-nya persis sama dengan hasil
 * export SuperSplat di splatftspk.html, jadi tampilannya juga sama.
 * Berat gambarnya tidak ditentukan oleh jumlah gaussian melainkan oleh
 * jumlah piksel yang harus dibayar tiap bingkai; itu diurus di
 * js/map.js, bukan dengan membuang data.
 *
 * Hasil konversi splatftspk.sog ke SOG v2, tanpa decimate dan tanpa
 * filter:
 *
 *   npx @playcanvas/splat-transform@3.12.0 splatftspk.sog \
 *       data/splat/ftspk-penuh.sog --sog-version 2 -w
 *
 * Versi 2 wajib. Berkas asli adalah SOG v3, dan spark 0.1.10 -- yang
 * dipakai maplibre-gl-splat 0.2.9 -- menolaknya dengan "Invalid PC SOGS
 * zip file" karena hanya mengenali versi 1 dan 2. `-w` juga wajib: tanpa
 * itu splat-transform menolak menimpa berkas lama sambil tetap keluar
 * dengan kode 0, jadi konversinya gagal tanpa kelihatan gagal.
 *
 * Berkas ini satu-satunya .sog yang ikut git, supaya siapa pun yang
 * clone langsung melihat splat yang sama di posisi yang sama. Sumbernya,
 * splatftspk.sog, tetap di drive kelompok. Lihat .gitignore.
 */
export const SPLAT = {
  url: 'data/splat/ftspk-penuh.sog',
  jumlah: 2253073,
  ukuran: '~30 MB',
};

/**
 * Tempelkan cap versi ke URL berkas splat.
 *
 * Berkas .sog disajikan dengan `Cache-Control: immutable` selama setahun
 * (lihat .htaccess), dan itu disengaja: ukurannya puluhan megabita dan
 * itulah yang membuat ganti kualitas terasa instan. Tapi namanya tidak
 * ikut berubah waktu modelnya dilatih ulang, jadi tanpa cap versi
 * peramban terus menyajikan salinan lama -- dan menekan refresh tidak
 * menolong, karena "immutable" justru berarti jangan diperiksa lagi.
 *
 * Capnya dibaca dari ETag atau Last-Modified pada balasan HEAD yang
 * memang sudah dilakukan sebelum memuat, jadi tidak ada permintaan
 * tambahan. Berkas diganti, cap berubah, URL berubah, unduhan barunya
 * jalan sendiri. Berkas sama, URL sama, cache panjangnya tetap bekerja.
 *
 * @param {string} url      path berkas .sog
 * @param {Response} balasan hasil fetch HEAD atas url itu
 */
export function urlBerversi(url, balasan) {
  const cap = balasan.headers.get('etag') || balasan.headers.get('last-modified');
  if (!cap) return url;
  /* ETag datang berkutip dan Last-Modified penuh spasi serta koma;
     keduanya tidak aman ditaruh mentah-mentah di query. */
  const bersih = cap.replace(/[^A-Za-z0-9]/g, '').slice(-20);
  return bersih ? `${url}?v=${bersih}` : url;
}

/**
 * Layer dari GeoServer.
 *
 * `bangunan` tidak ada di daftar ini karena ditangani khusus oleh
 * js/buildings.js, yang membacanya dari berkas statis -- lihat kepala
 * berkas itu. Genangan juga tidak, karena digambar js/banjir.js
 * langsung dari DTM.
 *
 * Layer yang belum dipublikasikan di GeoServer akan gagal dimuat dan
 * checkbox-nya otomatis dinonaktifkan, bukan membuat error di console.
 *
 * TIGA JENIS SUMBER
 *   wmts  ubin yang sudah disimpan GeoWebCache. Ini yang dipakai untuk
 *         raster besar: ubin yang sama hanya dihitung sekali seumur
 *         hidup cache, bukan tiap kali ada yang menggeser peta.
 *   wms   satu gambar per permintaan, dihitung ulang tiap kali.
 *         Disisakan untuk layer yang belum punya tile layer di GWC.
 *   wfs   GeoJSON.
 */

/**
 * Liputan data drone, [barat, selatan, timur, utara].
 *
 * Dibaca dari latLonBoundingBox yang dilaporkan GeoServer untuk
 * ftspk:ortho dan ftspk:dtm; keduanya sama sampai lima angka di
 * belakang koma, dan sama pula dengan `batas` di data/tile/tile.json.
 * Dipakai membatasi permintaan ubin, supaya MapLibre tidak pernah
 * meminta ubin yang memang tidak ada.
 */
export const BATAS_KAMPUS = [112.79114, -7.28314, 112.79686, -7.27893];

export const LAYERS = [
  /*
   * Permukaan kampus: orthofoto drone, tile statis yang ikut repo.
   *
   * KENAPA TIDAK LEWAT GEOSERVER LAGI
   * ---------------------------------
   * GeoServer tetap ada dan tetap benar; yang jadi soal adalah apa yang
   * dituntutnya dari setiap orang yang clone repo ini. Untuk satu layer
   * permukaan mereka harus memasang Java dan GeoServer, memasang
   * rasterio, mengunduh 312 MB raster lewat drive, menerbitkan ulang,
   * lalu menyunting httpd.conf dan me-restart Apache. Dua langkah
   * terakhir ada di luar repo, jadi `git pull` tidak akan pernah bisa
   * membawanya.
   *
   * Tile statisnya 2,9 MB untuk zoom 15-20. Dengan itu halamannya
   * lengkap begitu selesai clone, tanpa pasang apa pun. Lihat kepala
   * tools/panggang-tile.py untuk alasan zoom, format dan ukurannya.
   *
   * Jalur GeoServer tidak dicabut: tools/terbitkan-geoserver.py dan SLD
   * di geoserver/ tetap jalan, dan tetap jadi sumber kebenaran kalau
   * datanya berubah. Yang berubah cuma satu: halaman ini tidak lagi
   * bergantung padanya untuk bisa dilihat orang lain.
   *
   * KENAPA DTM TIDAK IKUT
   * ---------------------
   * Dulu ini dua layer bertumpuk, DTM di bawah orthofoto. Diukur
   * kemudian: luasan DTM.tif dan ORTHO.tif sama sampai dalam 1 meter,
   * jadi tidak ada satu piksel DTM pun yang pernah terlihat di bawah
   * orthofoto yang buram. Dua layer untuk satu permukaan yang terlihat.
   *
   * Di tepi jalur terbang drone orthofoto-nya memang bolong, dan di
   * situ dulu DTM menyembul. Sekarang yang menyembul peta dasarnya --
   * lebih terbaca daripada semburat kelabu tanpa keterangan.
   *
   * DTM tetap dipakai, tapi tidak pernah lewat ubin: data/dtm.png
   * dibaca shader di js/banjir.js untuk menghitung bentuk genangan.
   */
  {
    id: 'permukaan',
    nama: 'Permukaan kampus',
    tipe: 'tile',
    url: 'data/tile/{z}/{x}/{y}.webp',
    // Angka-angka ini ditulis tools/panggang-tile.py ke
    // data/tile/tile.json. Kalau tile-nya dipanggang ulang dengan
    // rentang lain, samakan di sini.
    minzoom: 15,
    maxzoom: 20,
    opasitas: 1,
    batas: BATAS_KAMPUS,
    aktif: true,
    warna: '#8a7f6d',
    catatan: 'orthofoto 10 cm, tile statis di repo',
  },
  {
    id: 'jalan',
    nama: 'Jalan',
    tipe: 'wfs',
    typeName: `${WORKSPACE}:jalan`,
    geom: 'line',
    warna: '#f5a524',
    lebar: 2,
    aktif: false,
  },
  {
    id: 'sungai',
    nama: 'Sungai',
    tipe: 'wfs',
    typeName: `${WORKSPACE}:sungai`,
    geom: 'line',
    warna: '#3b9eff',
    lebar: 3,
    aktif: false,
  },
  {
    id: 'elevasi',
    nama: 'Titik elevasi',
    tipe: 'wfs',
    typeName: `${WORKSPACE}:elevasi`,
    geom: 'circle',
    warna: '#22c55e',
    aktif: false,
  },
];

/**
 * Transform runtime yang dikirim ke loadSplat().
 *
 * Dipisahkan dari GEOREF supaya aturan "mentah vs sudah di-bake" ada
 * di satu tempat, bukan tersebar di pemanggilan.
 */
export function transformSplat() {
  return {
    longitude: GEOREF.longitude,
    latitude: GEOREF.latitude,
    altitude: GEOREF.altitude,
    rotation: [...GEOREF.rotation],
    scale: GEOREF.scale,
  };
}

/**
 * Skala runtime seandainya file .sog sudah di-bake ke meter ENU lewat
 * tools/bake.ps1. Tidak dipakai jalur kalibrasi manual, tapi disimpan
 * di sini supaya jalur COLMAP tetap terdokumentasi.
 */
export function skalaUntukSplatMetrik() {
  return projectedUnitsPerMeter(GEOREF.latitude);
}

/** URL WFS GeoJSON untuk satu typeName. */
export function urlWfs(typeName) {
  const q = new URLSearchParams({
    service: 'WFS',
    version: '1.0.0',
    request: 'GetFeature',
    typeName,
    outputFormat: 'application/json',
    srsName: 'EPSG:4326',
  });
  return `${GEOSERVER}/${WORKSPACE}/ows?${q}`;
}

/**
 * Template ubin WMTS lewat GeoWebCache.
 *
 * Bedanya dengan urlWms di bawah: yang ini meminta ubin dari cache, dan
 * GeoServer hanya menggambar ubin yang belum pernah diminta. Untuk
 * orthofoto 6346 x 4716 itu bedanya besar -- lewat WMS tiap geseran
 * peta menyuruhnya membaca dan mengecilkan piksel yang sama lagi.
 *
 * Gridset EPSG:900913 titik asalnya di kiri atas dan kelipatan duanya
 * sama dengan skema XYZ, jadi TileCol dan TileRow bisa diisi {x} dan
 * {y} milik MapLibre apa adanya, tanpa dibalik.
 */
export function urlWmts(typeName) {
  const q = new URLSearchParams({
    Service: 'WMTS',
    Request: 'GetTile',
    Version: '1.0.0',
    layer: typeName,
    style: '',
    tilematrixset: 'EPSG:900913',
    Format: 'image/png',
  });
  return `${GEOSERVER}/gwc/service/wmts?${q}` +
    '&TileMatrix=EPSG:900913:{z}&TileCol={x}&TileRow={y}';
}

/** Template tile WMS untuk satu typeName. */
export function urlWms(typeName) {
  const q = new URLSearchParams({
    service: 'WMS',
    version: '1.1.1',
    request: 'GetMap',
    layers: typeName,
    format: 'image/png',
    transparent: 'true',
    srs: 'EPSG:3857',
    width: '256',
    height: '256',
  });
  return `${GEOSERVER}/${WORKSPACE}/wms?${q}&bbox={bbox-epsg-3857}`;
}
