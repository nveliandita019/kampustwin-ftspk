/**
 * Jala segitiga LOD2 dan kotak pembatas 3D, digambar langsung dengan
 * WebGL sebagai satu custom layer MapLibre.
 *
 * KENAPA WEBGL SENDIRI, BUKAN LAYER MAPLIBRE
 * ------------------------------------------
 * MapLibre tidak punya tipe layer untuk jala segitiga sembarang.
 * fill-extrusion hanya bisa mengangkat poligon datar jadi prisma beratap
 * rata -- itu persis LOD1, dan memang itu yang dipakai mode LOD1. Atap
 * pelana, atap limas dan teras bertingkat di lod2.shp tidak bisa
 * dinyatakan begitu. Jadi jalanya digambar sendiri.
 *
 * Datanya dari data/lod2.bin, lihat tools/siapkan-lod2.py untuk bentuk
 * berkasnya. Tingginya sudah relatif tanah tiap gedung, jadi jala ini
 * duduk di bidang nol yang sama dengan fill-extrusion -- blok LOD1 dan
 * jala LOD2 berdiri di ketinggian yang sama persis.
 *
 * KOTAK PEMBATAS 3D
 * -----------------
 * Dua belas rusuk per gedung, digambar sebagai gl.LINES. Dulu kotaknya
 * berupa persegi datar dari tapak shapefile yang diekstrusi; yang ini
 * kotak sesungguhnya, dihitung dari simpul 3D LOD2, jadi tingginya
 * mengikuti bentuk atap dan bukan satu angka yang ditebak dari tapak.
 *
 * Rusuknya 1 piksel dan tidak bisa lebih: gl.lineWidth di atas 1 tidak
 * dijalankan peramban mana pun sejak lama. Untuk sebuah kotak pembatas
 * itu justru pas -- yang dicari memang garis tipis yang tidak menutupi
 * apa pun di belakangnya.
 *
 * Kotak ini BUKAN sasaran klik. Mengenai garis setebal 1 piksel dengan
 * tetikus hampir mustahil, jadi yang menangkap klik adalah layer
 * fill-extrusion tak kasatmata di js/buildings.js, yang memakai kotak
 * yang sama persis dan karena itu selalu sejajar dengan garis ini.
 *
 * SATU LINTASAN LAGI SESUDAH SPLAT
 * --------------------------------
 * Sama persis dengan yang dilakukan js/banjir.js, dan alasannya sama:
 * plugin splat menumpang event `render`, yang dipancarkan sesudah SELURUH
 * layer peta selesai digambar. Tanpa lintasan kedua, di mode splat
 * kotaknya tertutup rapat. Keterangan panjangnya ada di
 * _pasangLintasanSplat() milik js/banjir.js.
 */

const SUMBU = 'lod2-jala';

/* Warna jala, sebagai pecahan 0..1 supaya tidak perlu dibagi tiap
   bingkai. Gedung terpilih dan yang sedang ditunjuk dibedakan warna,
   bukan opasitas -- lebih terbaca di atas orthofoto yang ramai. */
const WARNA_JALA = [0.231, 0.482, 0.816];
const WARNA_SOROT = [1.0, 0.820, 0.400];
const WARNA_PILIH = [1.0, 0.698, 0.251];

const WARNA_KOTAK = [0.424, 0.737, 1.0];

/*
 * Rusuk kotak selalu setebal 1 piksel: gl.lineWidth di atas 1 sudah lama
 * tidak dijalankan peramban mana pun. Jadi yang bisa diatur cuma
 * opasitasnya, dan di atas orthofoto yang ramai garis setipis itu perlu
 * cukup pekat untuk terbaca -- diuji di layar, 0,16 praktis tak terlihat.
 */
const ALFA_KOTAK_DIAM = 0.38;
const ALFA_KOTAK_SOROT = 1.0;

/*
 * Gedung yang ditunjuk atau terpilih dapat tambahan: keenam bidang
 * kotaknya ikut diisi, sangat tipis.
 *
 * Alasannya sama seperti di atas. Rusuk 1 piksel yang menyala sudah
 * benar tapi masih mudah terlewat di antara 63 kotak lain; bidang isi
 * yang tipis memberi massa pada kotaknya tanpa menutupi splat
 * fotorealistik atau jala LOD2 di dalamnya. Hanya satu atau dua kotak
 * yang pernah terisi sekaligus, jadi tidak ada risiko kampus tertutup
 * kabut -- yang persis jadi masalah pada rancangan sebelumnya, waktu
 * ke-63 kotaknya diisi fill-extrusion translusen.
 */
const ALFA_ISI_SOROT = 0.1;

/* Seberapa banyak warna sorot dicampurkan ke jala bertekstur. 0,35
   cukup untuk menandai gedung yang ditunjuk di antara 33 gedung
   berfoto lain, dan masih menyisakan jendela dan atapnya terbaca. */
const CAMPUR_SOROT = 0.35;

const VERT_JALA = `
precision highp float;
attribute vec3 a_pos;
attribute vec3 a_normal;
uniform mat4 u_matrix;
varying vec3 v_normal;
void main() {
  v_normal = a_normal;
  gl_Position = u_matrix * vec4(a_pos, 1.0);
}`;

/*
 * Dua cahaya, bukan satu.
 *
 * Dengan satu cahaya arah, bidang yang membelakanginya jadi hitam rata
 * dan seluruh sisi selatan gedung lenyap jadi siluet. Cahaya kedua yang
 * jauh lebih lemah dari arah berlawanan mengembalikan bentuknya tanpa
 * membuat semuanya sama terang -- ini peniruan kasar cahaya langit yang
 * memantul, dan untuk model massa gedung sudah cukup.
 */
const FRAG_JALA = `
precision highp float;
uniform vec3 u_warna;
uniform float u_opasitas;
varying vec3 v_normal;
void main() {
  vec3 n = normalize(v_normal);
  float utama = max(dot(n, normalize(vec3(-0.45, -0.60, 0.66))), 0.0);
  float isi   = max(dot(n, normalize(vec3(0.40, 0.55, 0.20))), 0.0);
  vec3 warna = u_warna * (0.42 + 0.52 * utama + 0.16 * isi);
  gl_FragColor = vec4(warna * u_opasitas, u_opasitas);
}`;

/*
 * Jala bertekstur foto. Tidak ada normal dan tidak ada pencahayaan di
 * sini, dan itu disengaja: teksturnya foto udara, jadi bayangan dan
 * arah cahaya sudah terpanggang di dalam pikselnya. Menyalakan lampu
 * arah di atasnya berarti menerangi gedung dua kali -- sisi yang di
 * foto sudah gelap jadi hitam pekat, yang sudah terang jadi hangus.
 *
 * u_campur dipakai waktu gedungnya ditunjuk atau terpilih: mencampur
 * sedikit warna sorot ke dalam fotonya, bukan menggantinya. Mengganti
 * warnanya akan menghapus satu-satunya hal yang membuat jala ini
 * berharga.
 */
const VERT_TEKSTUR = `
precision highp float;
attribute vec3 a_pos;
attribute vec2 a_uv;
uniform mat4 u_matrix;
varying vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = u_matrix * vec4(a_pos, 1.0);
}`;

const FRAG_TEKSTUR = `
precision highp float;
uniform sampler2D u_atlas;
uniform vec3 u_warna;
uniform float u_campur;
varying vec2 v_uv;
void main() {
  vec3 foto = texture2D(u_atlas, v_uv).rgb;
  gl_FragColor = vec4(mix(foto, u_warna, u_campur), 1.0);
}`;

const VERT_KOTAK = `
precision highp float;
attribute vec3 a_pos;
uniform mat4 u_matrix;
void main() { gl_Position = u_matrix * vec4(a_pos, 1.0); }`;

const FRAG_KOTAK = `
precision highp float;
uniform vec3 u_warna;
uniform float u_alfa;
void main() { gl_FragColor = vec4(u_warna * u_alfa, u_alfa); }`;

/* Dua belas rusuk kubus sebagai pasangan indeks sudut. Sudutnya
   dinomori dengan bit: bit 0 = x, bit 1 = y, bit 2 = z. */
const RUSUK = [
  [0, 1], [1, 3], [3, 2], [2, 0],   // alas
  [4, 5], [5, 7], [7, 6], [6, 4],   // tutup
  [0, 4], [1, 5], [2, 6], [3, 7],   // tiang
];

/* Keenam bidang sisi kubus, penomoran sudut yang sama. Dipakai dua kali:
   mengisi kotak yang disorot, dan menguji klik di cariDiTitik(). */
const BIDANG = [
  [0, 1, 3, 2], [4, 5, 7, 6],
  [0, 1, 5, 4], [2, 3, 7, 6],
  [0, 2, 6, 4], [1, 3, 7, 5],
];

export class Lod2 {
  /**
   * @param {maplibregl.Map} map
   * @param {() => void} bangunkanGambar dari gambarSeperlunya()
   */
  constructor(map, bangunkanGambar) {
    this.map = map;
    this.bangunkan = bangunkanGambar || (() => map.triggerRepaint());

    this.siap = false;
    this.meta = null;
    this.gedung = new Map();      // id -> keterangan dari lod2.json

    this._jalaTampil = false;
    this._kotakTampil = true;
    this._diAtasSplat = false;
    this._pascaTerpasang = false;

    this._sorot = null;
    this._pilih = null;

    this._matriks = null;
    /* Matriks yang sama, sudah digeser ke asal lokal. Ini yang dipakai
       menggambar dan memproyeksikan; _matriks mentahnya disimpan hanya
       sebagai bahan untuk menghitungnya tiap bingkai. */
    this._matriksLokal = null;
    this._asalMerc = null;
    this._gl = null;
    this._progJala = null;
    this._progKotak = null;
    this._bufJala = null;
    this._bufNormal = null;
    this._bufKotak = null;
    this._bufKotakIsi = null;
    this._lok = {};

    /* Jala bertekstur. Melengkapi jala polos, tidak menggantikannya:
       29 dari 63 gedung tidak punya versi berfoto dan tetap digambar
       dari lod2.bin. Lihat kepala tools/siapkan-lod2-tekstur.py. */
    this.metaTekstur = null;
    this.bertekstur = new Set();   // id gedung yang punya foto
    this._tekPosisi = null;
    this._tekUv = null;
    this._tekGambar = null;
    this._progTekstur = null;
    this._bufTekstur = null;
    this._bufTekUv = null;
    this._atlas = [];
  }

  /**
   * Unduh dan siapkan jala. Aman dipanggil dua kali.
   * @returns {Promise<boolean>}
   */
  async siapkan() {
    if (this.siap) return true;
    try {
      const [resMeta, resBin] = await Promise.all([
        fetch('data/lod2.json'),
        fetch('data/lod2.bin'),
      ]);
      if (!resMeta.ok) throw new Error(`lod2.json HTTP ${resMeta.status}`);
      if (!resBin.ok) throw new Error(`lod2.bin HTTP ${resBin.status}`);

      this.meta = await resMeta.json();
      const mentah = new Uint16Array(await resBin.arrayBuffer());

      const diharap = this.meta.jumlah_simpul * 3;
      if (mentah.length !== diharap) {
        throw new Error(
          `lod2.bin berisi ${mentah.length} angka, lod2.json menjanjikan ${diharap}`
        );
      }

      for (const g of this.meta.gedung) this.gedung.set(g.id, g);

      this._posisi = this._keMercator(mentah);
      this._normal = this._hitungNormal(this._posisi);

      /* Sebelum _susunKotak(): kotak pembatas gedung yang berfoto
         diambil dari jala berfotonya, yang tingginya sedikit berbeda
         dari jala polos. Kalau dibalik urutannya, kotaknya akan
         memotong atap yang digambar. */
      await this._muatTekstur();

      this._kotakTitik = this._susunKotak();

      this._pasangLayer();
      this.siap = true;
      return true;
    } catch (err) {
      console.warn('[lod2] tidak bisa disiapkan:', err.message);
      console.warn('[lod2] jalankan: python tools/siapkan-lod2.py');
      return false;
    }
  }

  /* ------------------------------------------------------- geometri -- */

  /**
   * Unduh jala bertekstur foto kalau ada.
   *
   * Sengaja tidak menggagalkan siapkan(): berkas ini pelengkap. Yang
   * tidak punya -- misalnya yang baru clone dan belum menjalankan
   * tools/siapkan-lod2-tekstur.py -- tetap mendapat mode LOD 2 lengkap
   * 63 gedung, hanya tanpa foto. Karena itu kegagalan di sini cuma
   * dicatat, tidak dilempar.
   *
   * @returns {Promise<boolean>}
   */
  async _muatTekstur() {
    try {
      const [resMeta, resBin] = await Promise.all([
        fetch('data/lod2-tekstur.json'),
        fetch('data/lod2-tekstur.bin'),
      ]);
      if (!resMeta.ok || !resBin.ok) return false;

      const meta = await resMeta.json();
      const buf = await resBin.arrayBuffer();
      const n = meta.jumlah_simpul;

      /* Satu berkas, dua susunan berurutan: posisi dulu (3 Uint16 per
         simpul), lalu koordinat tekstur (2 Uint16). Dua permintaan HTTP
         untuk data yang selalu dipakai bersama tidak ada untungnya. */
      const diharap = n * 3 * 2 + n * 2 * 2;
      if (buf.byteLength !== diharap) {
        throw new Error(
          `lod2-tekstur.bin ${buf.byteLength} bait, lod2-tekstur.json menjanjikan ${diharap}`
        );
      }

      this._tekPosisi = this._keMercator(new Uint16Array(buf, 0, n * 3), meta);

      const q = new Uint16Array(buf, n * 3 * 2, n * 2);
      const uv = new Float32Array(n * 2);
      for (let i = 0; i < q.length; i++) uv[i] = q[i] / 65535;
      this._tekUv = uv;

      /* Atlasnya ditunggu di sini, bukan diunggah belakangan waktu
         sudah termuat. Kalau layernya dipasang lebih dulu, gedung
         berfoto akan tergambar hitam sampai gambarnya datang, dan
         itu lebih buruk daripada menunggu sebentar. */
      this._tekGambar = await Promise.all(
        meta.atlas.map((nama) => muatGambar(`data/${nama}`))
      );

      /* Baru sesudah semuanya ada: pindahkan kotak pembatas gedung
         berfoto ke ukuran jala berfotonya. Kalau salah satu atlas
         gagal diunduh, kotaknya tidak jadi dipindah dan semuanya
         tetap sepadan dengan jala polos yang digambar. */
      for (const g of meta.gedung) {
        const lama = this.gedung.get(g.id);
        if (!lama) continue;
        lama.kotak = g.kotak;
        lama.z0 = g.z0;
        lama.z1 = g.z1;
        this.bertekstur.add(g.id);
      }

      this.metaTekstur = meta;
      return true;
    } catch (err) {
      console.warn('[lod2] jala bertekstur dilewati:', err.message);
      console.warn('[lod2] jalankan: python tools/siapkan-lod2-tekstur.py');
      this.metaTekstur = null;
      this._tekPosisi = null;
      this._tekUv = null;
      this._tekGambar = null;
      this.bertekstur.clear();
      return false;
    }
  }

  /**
   * Uint16 terkuantisasi -> Float32 koordinat Mercator MapLibre.
   *
   * Rumus Mercator-nya ditulis langsung, bukan lewat
   * MercatorCoordinate.fromLngLat: yang itu mengembalikan sebuah objek
   * per panggilan, dan di sini panggilannya 54 ribu kali. Rumusnya
   * sendiri definisi MapLibre apa adanya -- x dari bujur linear, y dari
   * lintang lewat Mercator, keduanya 0..1 untuk seluruh dunia.
   */
  _keMercator(q, meta = this.meta) {
    const { asal, rentang } = meta;
    const n = meta.jumlah_simpul;
    const keluar = new Float32Array(n * 3);

    const [ax, ay] = this._asalLokal();

    const SKALA = 1 / 65535;
    for (let i = 0; i < n; i++) {
      const lon = asal[0] + q[i * 3] * SKALA * rentang[0];
      const lat = asal[1] + q[i * 3 + 1] * SKALA * rentang[1];
      const z = asal[2] + q[i * 3 + 2] * SKALA * rentang[2];
      keluar[i * 3] = (180 + lon) / 360 - ax;
      keluar[i * 3 + 1] =
        (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) / 360
        - ay;
      keluar[i * 3 + 2] = z * this._unitPerMeter;
    }
    return keluar;
  }

  /**
   * Asal lokal: satu titik Mercator di tengah kampus, presisi ganda,
   * dihitung sekali dan dipakai semua buffer di kelas ini.
   *
   * INI YANG MEMBUAT MODELNYA TIDAK RUSAK, dan alasannya aritmetika,
   * bukan selera. Koordinat Mercator MapLibre berjalan 0..1 untuk
   * seluruh dunia, jadi di FTSPK nilainya x = 0,8133 dan y = 0,5203.
   * Buffer WebGL berisi Float32, yang mantissanya 24 bit; satu langkah
   * terkecil di sekitar 0,81 karena itu 2^-24 = 5,96e-08 satuan, dan
   * satu satuan Mercator di lintang ini 39,8 juta meter. Satu langkah
   * terkecil = 2,369 m di tanah.
   *
   * Akibatnya, ditulis mutlak, ke-16.773 simpul jala bertekstur hanya
   * menempati 175 nilai x yang berbeda: seluruh model dipaksa berdiri
   * di kisi 2,369 m. Terukur, tiap simpul bergeser sampai 1,658 m
   * (rata-rata 0,921 m) dari tempatnya. Dinding yang seharusnya rata
   * jadi bergerigi, segitiga yang tipis runtuh jadi serpih, dan
   * teksturnya terentang di atas serpih itu. Serpih mana yang menang
   * uji kedalaman berubah menurut sudut pandang, jadi rupa rusaknya
   * ikut berubah tiap kali kamera diorbit -- itulah "glitch saat
   * diorbit" yang terlihat di layar.
   *
   * Digeser ke asal ini lebih dulu, simpulnya tinggal berkisar 1,2e-05
   * satuan, dan di sana langkah terkecil Float32 adalah 1e-12 satuan.
   * Galat terbesar jadi 0,024 mm. Pergeserannya dikembalikan di
   * matriks, dalam presisi ganda, lihat geserMatriks().
   *
   * LOD 1 tidak pernah kena ini karena ia fill-extrusion milik
   * MapLibre, yang menggambar dari koordinat lokal per tile dengan
   * matriks per tile -- persis gagasan yang sama, hanya sudah
   * dikerjakan MapLibre di dalam.
   *
   * _unitPerMeter dihitung di sini juga, dari titik yang sama: satu
   * meter dalam satuan Mercator, dipakai untuk sumbu tegak supaya
   * ruangnya isotropik. Setelah itu satu meter mendatar dan satu meter
   * tegak sama panjang, dan normal yang dihitung di ruang ini benar
   * secara geometri.
   */
  _asalLokal() {
    if (!this._asalMerc) {
      const { asal, rentang } = this.meta;
      const tengah = [asal[0] + rentang[0] / 2, asal[1] + rentang[1] / 2];
      const m = maplibregl.MercatorCoordinate.fromLngLat(tengah, 0);
      this._asalMerc = [m.x, m.y];
      this._unitPerMeter = m.meterInMercatorCoordinateUnits();
    }
    return this._asalMerc;
  }

  /** Normal bidang per segitiga, disalin ke ketiga simpulnya. */
  _hitungNormal(pos) {
    const n = new Float32Array(pos.length);
    for (let t = 0; t < pos.length; t += 9) {
      const ax = pos[t], ay = pos[t + 1], az = pos[t + 2];
      const bx = pos[t + 3] - ax, by = pos[t + 4] - ay, bz = pos[t + 5] - az;
      const cx = pos[t + 6] - ax, cy = pos[t + 7] - ay, cz = pos[t + 8] - az;

      let nx = by * cz - bz * cy;
      let ny = bz * cx - bx * cz;
      let nz = bx * cy - by * cx;

      /* Normal menghadap ke bawah dibalik. Arah putaran segitiga di
         MultiPatch tidak seragam, dan tanpa ini sebagian atap tergambar
         gelap sementara tetangganya terang. Untuk model massa yang
         selalu dilihat dari luar, memaksa normalnya ke atas jauh lebih
         baik daripada mempercayai arah putarannya. */
      if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }

      const panjang = Math.hypot(nx, ny, nz) || 1;
      nx /= panjang; ny /= panjang; nz /= panjang;
      for (let k = 0; k < 9; k += 3) {
        n[t + k] = nx; n[t + k + 1] = ny; n[t + k + 2] = nz;
      }
    }
    return n;
  }

  /**
   * Simpul kotak tiap gedung: 24 untuk rusuknya (12 garis) dan 36 untuk
   * bidang isinya (12 segitiga). Urutannya menurut nomor gedung, jadi
   * gedung ke-i selalu ada di offset i * 24 dan i * 36.
   */
  _susunKotak() {
    this._urutanKotak = [...this.gedung.keys()].sort((a, b) => a - b);
    const n = this._urutanKotak.length;
    const garis = new Float32Array(n * RUSUK.length * 2 * 3);
    const isi = new Float32Array(n * BIDANG.length * 6 * 3);
    let tg = 0;
    let ti = 0;

    for (const id of this._urutanKotak) {
      const g = this.gedung.get(id);
      const [lon0, lat0, lon1, lat1] = g.kotak;
      const sudut = [];
      for (let b = 0; b < 8; b++) {
        const lon = (b & 1) ? lon1 : lon0;
        const lat = (b & 2) ? lat1 : lat0;
        sudut.push(this._titik(lon, lat, (b & 4) ? g.z1 : g.z0));
      }
      for (const [a, b] of RUSUK) {
        for (const s of [sudut[a], sudut[b]]) {
          garis[tg++] = s[0]; garis[tg++] = s[1]; garis[tg++] = s[2];
        }
      }
      for (const [a, b, c, d] of BIDANG) {
        for (const k of [a, b, c, a, c, d]) {
          const s = sudut[k];
          isi[ti++] = s[0]; isi[ti++] = s[1]; isi[ti++] = s[2];
        }
      }
    }
    this._kotakIsiTitik = isi;
    return garis;
  }

  /**
   * Satu titik bujur/lintang/meter -> Mercator, relatif asal lokal.
   *
   * Lokal, bukan mutlak, supaya seluruh berkas ini memakai satu ruang
   * koordinat saja: buffer kotak pembatas, buffer jala, dan proyeksi
   * yang dihitung di JS semuanya di ruang yang sama, dan semuanya
   * dipasangkan dengan _matriksLokal. Mencampur keduanya akan
   * menggeser kotak pembatas 0,8 m dari gedungnya tanpa pesan galat
   * apa pun.
   */
  _titik(lon, lat, meter) {
    const [ax, ay] = this._asalLokal();
    const m = maplibregl.MercatorCoordinate.fromLngLat([lon, lat], 0);
    return [m.x - ax, m.y - ay, meter * this._unitPerMeter];
  }

  /* ---------------------------------------------------------- layer -- */

  _pasangLayer() {
    const diri = this;

    this.map.addLayer({
      id: SUMBU,
      type: 'custom',
      renderingMode: '3d',

      onAdd(_map, gl) {
        diri._gl = gl;
        diri._progJala = program(gl, VERT_JALA, FRAG_JALA);
        diri._progKotak = program(gl, VERT_KOTAK, FRAG_KOTAK);

        diri._lok = {
          jalaPos: gl.getAttribLocation(diri._progJala, 'a_pos'),
          jalaNormal: gl.getAttribLocation(diri._progJala, 'a_normal'),
          jalaMatriks: gl.getUniformLocation(diri._progJala, 'u_matrix'),
          jalaWarna: gl.getUniformLocation(diri._progJala, 'u_warna'),
          jalaOpasitas: gl.getUniformLocation(diri._progJala, 'u_opasitas'),
          kotakPos: gl.getAttribLocation(diri._progKotak, 'a_pos'),
          kotakMatriks: gl.getUniformLocation(diri._progKotak, 'u_matrix'),
          kotakWarna: gl.getUniformLocation(diri._progKotak, 'u_warna'),
          kotakAlfa: gl.getUniformLocation(diri._progKotak, 'u_alfa'),
        };

        diri._bufJala = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, diri._bufJala);
        gl.bufferData(gl.ARRAY_BUFFER, diri._posisi, gl.STATIC_DRAW);

        diri._bufNormal = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, diri._bufNormal);
        gl.bufferData(gl.ARRAY_BUFFER, diri._normal, gl.STATIC_DRAW);

        diri._bufKotak = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, diri._bufKotak);
        gl.bufferData(gl.ARRAY_BUFFER, diri._kotakTitik, gl.STATIC_DRAW);

        diri._bufKotakIsi = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, diri._bufKotakIsi);
        gl.bufferData(gl.ARRAY_BUFFER, diri._kotakIsiTitik, gl.STATIC_DRAW);

        /* Ketiganya tidak dipakai lagi sesudah masuk GPU; sekitar 1,3 MB
           di heap JS kalau dibiarkan menetap sampai halaman ditutup.
           Sudut kotak untuk penanda (i) dan untuk uji klik dihitung
           ulang dari lod2.json, bukan dibaca dari buffer ini. */
        if (diri._tekPosisi) {
          diri._progTekstur = program(gl, VERT_TEKSTUR, FRAG_TEKSTUR);
          Object.assign(diri._lok, {
            tekPos: gl.getAttribLocation(diri._progTekstur, 'a_pos'),
            tekUv: gl.getAttribLocation(diri._progTekstur, 'a_uv'),
            tekMatriks: gl.getUniformLocation(diri._progTekstur, 'u_matrix'),
            tekAtlas: gl.getUniformLocation(diri._progTekstur, 'u_atlas'),
            tekWarna: gl.getUniformLocation(diri._progTekstur, 'u_warna'),
            tekCampur: gl.getUniformLocation(diri._progTekstur, 'u_campur'),
          });

          diri._bufTekstur = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, diri._bufTekstur);
          gl.bufferData(gl.ARRAY_BUFFER, diri._tekPosisi, gl.STATIC_DRAW);

          diri._bufTekUv = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, diri._bufTekUv);
          gl.bufferData(gl.ARRAY_BUFFER, diri._tekUv, gl.STATIC_DRAW);

          diri._atlas = diri._tekGambar.map((im) => buatTekstur(gl, im));
          diri._tekPosisi = null;
          diri._tekUv = null;
          diri._tekGambar = null;
        }

        diri._posisi = null;
        diri._normal = null;
        diri._kotakTitik = null;
        diri._kotakIsiTitik = null;
      },

      render(gl, args) {
        diri._gl = gl;
        /* Matriks disimpan walau tidak dipakai menggambar di sini:
           lintasan sesudah splat memerlukannya, dan di sana MapLibre
           tidak memberikan apa-apa. Penanda (i) juga membacanya. */
        diri._matriks = args?.defaultProjectionData?.mainMatrix || args;
        /* MapLibre memberikan matriksnya sebagai Array JS biasa, jadi
           isinya presisi ganda penuh (diperiksa saat runtime: bukan
           Float32Array). Pergeseran ke asal lokal karena itu bisa
           dilipat ke dalamnya tanpa kehilangan apa pun; yang hilang
           cuma satu pembulatan Float32 waktu diunggah sebagai uniform,
           dan itu menggeser semuanya sama rata, bukan per simpul. */
        diri._matriksLokal = diri.meta
          ? geserMatriks(diri._matriks, ...diri._asalLokal(), 0)
          : null;
        if (diri._diAtasSplat) return;
        diri._gambar(gl);
      },

      onRemove(_map, gl) {
        gl.deleteProgram(diri._progJala);
        gl.deleteProgram(diri._progKotak);
        gl.deleteBuffer(diri._bufJala);
        gl.deleteBuffer(diri._bufNormal);
        gl.deleteBuffer(diri._bufKotak);
        gl.deleteBuffer(diri._bufKotakIsi);
        if (diri._progTekstur) {
          gl.deleteProgram(diri._progTekstur);
          gl.deleteBuffer(diri._bufTekstur);
          gl.deleteBuffer(diri._bufTekUv);
          for (const t of diri._atlas) gl.deleteTexture(t);
          diri._atlas = [];
          diri._progTekstur = null;
        }
        diri._progJala = null;
        diri._progKotak = null;
      },
    }, this._sebelum());
  }

  /**
   * Di bawah layer gedung, di atas raster dasar.
   *
   * Biasanya modul ini disiapkan SEBELUM js/buildings.js, jadi tidak
   * ada satu pun nama di daftar ini yang sudah ada dan layernya masuk
   * di puncak tumpukan saat itu -- yang hasilnya sama saja, karena
   * tumpukan saat itu cuma basemap dan sekat dasar, dan layer gedung
   * menyusul di atasnya. Daftarnya tetap ada supaya urutannya benar
   * juga kalau suatu saat urutan penyiapannya dibalik.
   */
  _sebelum() {
    for (const id of ['bangunan-3d', 'pilih-sorot']) {
      if (this.map.getLayer(id)) return id;
    }
    return undefined;
  }

  /**
   * Lintasan kedua, sesudah splat. Dipasang belakangan dan sekali saja:
   * pendengar `render` dipanggil menurut urutan pendaftaran, jadi ini
   * baru boleh didaftarkan setelah plugin splat mendaftarkan miliknya.
   */
  pasangLintasanSplat() {
    if (this._pascaTerpasang) return;
    this._pascaTerpasang = true;
    this.map.on('render', () => {
      if (!this._diAtasSplat || !this._progJala || !this._matriksLokal) return;
      this._gambar(this._gl);
      this.map.painter?.context?.setDirty?.();
    });
  }

  /* -------------------------------------------------------- menggambar -- */

  _gambar(gl) {
    if (!gl || !this._matriksLokal) return;
    if (this._jalaTampil) {
      this._gambarJala(gl);
      this._gambarTekstur(gl);
    }
    if (this._kotakTampil) this._gambarKotak(gl);
  }

  /**
   * Jala polos dari lod2.bin, 63 gedung, tanpa foto.
   *
   * TIDAK digambar sama sekali kalau jala bertekstur ada, dan itu bukan
   * soal selera. Kedua jala berasal dari dua survei yang berbeda --
   * lod2.shp dan LOD2_BARU -- dan diukur, keduanya berselisih sampai
   * 5 m mendatar dan 6 m tegak pada gedung yang sama. Digambar
   * bersamaan, blok polos menembus dinding dan atap gedung berfoto di
   * sebelahnya; itulah rupa "hancur" yang muncul di layar, bukan
   * kerusakan pada salah satu modelnya.
   *
   * Akibatnya 29 gedung tidak punya bentuk 3D di mode LOD 2. Kotak
   * pembatasnya tetap digambar, jadi ketiganya tetap bisa diklik,
   * bernomor, dan membuka pop-up. Bentuk 3D-nya ada di mode LOD 1 dan
   * di splatting.
   *
   * Kalau jala berteksturnya tidak ada -- misalnya baru clone dan
   * belum menjalankan tools/siapkan-lod2-tekstur.py -- yang polos
   * digambar seperti dulu, lengkap 63 gedung. Jadi halaman ini tidak
   * pernah kehilangan mode LOD 2 sama sekali.
   */
  _gambarJala(gl) {
    if (this.metaTekstur) return;
    const lok = this._lok;
    gl.useProgram(this._progJala);
    gl.uniformMatrix4fv(lok.jalaMatriks, false, this._matriksLokal);
    gl.uniform1f(lok.jalaOpasitas, 1.0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._bufJala);
    gl.enableVertexAttribArray(lok.jalaPos);
    gl.vertexAttribPointer(lok.jalaPos, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._bufNormal);
    gl.enableVertexAttribArray(lok.jalaNormal);
    gl.vertexAttribPointer(lok.jalaNormal, 3, gl.FLOAT, false, 0, 0);

    /* Jala buram, jadi tidak ada blending dan kedalaman ditulis penuh.
       CULL_FACE dimatikan karena arah putaran segitiga di MultiPatch
       tidak seragam -- separuh dinding akan hilang kalau dibuang. */
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);

    for (const id of this._urutanKotak) {
      const g = this.gedung.get(id);
      if (!g.jumlah) continue;
      gl.uniform3fv(lok.jalaWarna, this._warna(id));
      gl.drawArrays(gl.TRIANGLES, g.mulai, g.jumlah);
    }
  }

  /**
   * Jala berfoto, satu drawArrays per (gedung, atlas).
   *
   * Enam puluh rentang untuk 34 gedung, karena satu gedung bisa memakai
   * kedua atlas. Enam puluh panggilan gambar per bingkai tidak terukur
   * di samping splat, jadi tidak ada gunanya menggabungkannya dan
   * kehilangan kemampuan menyorot satu gedung.
   */
  _gambarTekstur(gl) {
    if (!this._progTekstur || !this.metaTekstur) return;
    const lok = this._lok;

    gl.useProgram(this._progTekstur);
    gl.uniformMatrix4fv(lok.tekMatriks, false, this._matriksLokal);
    gl.uniform1i(lok.tekAtlas, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._bufTekstur);
    gl.enableVertexAttribArray(lok.tekPos);
    gl.vertexAttribPointer(lok.tekPos, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._bufTekUv);
    gl.enableVertexAttribArray(lok.tekUv);
    gl.vertexAttribPointer(lok.tekUv, 2, gl.FLOAT, false, 0, 0);

    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.activeTexture(gl.TEXTURE0);

    let terpasang = -1;
    for (const b of this.metaTekstur.bagian) {
      if (b.atlas !== terpasang) {
        gl.bindTexture(gl.TEXTURE_2D, this._atlas[b.atlas]);
        terpasang = b.atlas;
      }
      const disorot = b.id === this._pilih || b.id === this._sorot;
      gl.uniform3fv(lok.tekWarna, this._warna(b.id));
      gl.uniform1f(lok.tekCampur, disorot ? CAMPUR_SOROT : 0.0);
      gl.drawArrays(gl.TRIANGLES, b.mulai, b.jumlah);
    }
  }

  _warna(id) {
    if (id === this._pilih) return WARNA_PILIH;
    if (id === this._sorot) return WARNA_SOROT;
    return WARNA_JALA;
  }

  _gambarKotak(gl) {
    const lok = this._lok;
    gl.useProgram(this._progKotak);
    gl.uniformMatrix4fv(lok.kotakMatriks, false, this._matriksLokal);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    /* Tidak menulis kedalaman, baik untuk isi maupun untuk rusuk: kalau
       menulis, sisi jauh sebuah kotak akan menutupi sisi dekatnya
       sendiri, dan kotak yang seharusnya tembus pandang jadi balok. */
    gl.depthMask(false);

    /* Bidang isi lebih dulu, hanya untuk yang disorot. */
    const disorot = [this._pilih, this._sorot].filter((v) => v != null);
    if (disorot.length) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this._bufKotakIsi);
      gl.enableVertexAttribArray(lok.kotakPos);
      gl.vertexAttribPointer(lok.kotakPos, 3, gl.FLOAT, false, 0, 0);
      const SIMPUL_ISI = BIDANG.length * 6;
      for (const id of new Set(disorot)) {
        const i = this._urutanKotak.indexOf(id);
        if (i < 0) continue;
        gl.uniform3fv(lok.kotakWarna, this._warna(id));
        gl.uniform1f(lok.kotakAlfa, ALFA_ISI_SOROT);
        gl.drawArrays(gl.TRIANGLES, i * SIMPUL_ISI, SIMPUL_ISI);
      }
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, this._bufKotak);
    gl.enableVertexAttribArray(lok.kotakPos);
    gl.vertexAttribPointer(lok.kotakPos, 3, gl.FLOAT, false, 0, 0);

    const SIMPUL = RUSUK.length * 2;
    for (let i = 0; i < this._urutanKotak.length; i++) {
      const id = this._urutanKotak[i];
      const terang = id === this._pilih || id === this._sorot;
      gl.uniform3fv(lok.kotakWarna, terang ? this._warna(id) : WARNA_KOTAK);
      gl.uniform1f(lok.kotakAlfa, terang ? ALFA_KOTAK_SOROT : ALFA_KOTAK_DIAM);
      gl.drawArrays(gl.LINES, i * SIMPUL, SIMPUL);
    }
  }

  /* ----------------------------------------------------------- setel -- */

  /** Tampilkan atau sembunyikan jala 3D-nya (mode LOD2). */
  setJala(tampil) {
    tampil = Boolean(tampil);
    if (tampil === this._jalaTampil) return;
    this._jalaTampil = tampil;
    this.bangunkan();
  }

  /** Tampilkan atau sembunyikan kotak pembatasnya. */
  setKotak(tampil) {
    tampil = Boolean(tampil);
    if (tampil === this._kotakTampil) return;
    this._kotakTampil = tampil;
    this.bangunkan();
  }

  /** Di mode splat, gambarnya pindah ke lintasan sesudah splat. */
  setDiAtasSplat(ya) {
    this._diAtasSplat = Boolean(ya);
    this.bangunkan();
  }

  setSorot(id) {
    if (id === this._sorot) return;
    this._sorot = id ?? null;
    this.bangunkan();
  }

  setPilih(id) {
    if (id === this._pilih) return;
    this._pilih = id ?? null;
    this.bangunkan();
  }

  /* --------------------------------------------------------- proyeksi -- */

  /**
   * Titik tengah atap sebuah gedung dalam piksel layar, atau null kalau
   * di belakang kamera.
   *
   * map.project() tidak bisa dipakai: ia hanya menerima bujur-lintang
   * dan selalu menjawab titik di permukaan tanah, jadi penanda akan
   * menempel di kaki gedung setiap kali kamera dimiringkan. Yang ini
   * memakai matriks yang sama persis dengan yang dipakai menggambar
   * jalanya, jadi penandanya selalu pas di puncak kotak.
   */
  proyeksiPuncak(id, naik = 2) {
    const g = this.gedung.get(id);
    const m = this._matriksLokal;
    if (!g || !m) return null;

    const lon = (g.kotak[0] + g.kotak[2]) / 2;
    const lat = (g.kotak[1] + g.kotak[3]) / 2;
    const [x, y, z] = this._titik(lon, lat, g.z1 + naik);

    /* Matriks WebGL tersimpan per kolom: m[0..3] kolom pertama. */
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (!(w > 0)) return null;
    const ndcX = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
    const ndcY = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;

    const kanvas = this.map.getCanvas();
    return {
      x: (ndcX * 0.5 + 0.5) * kanvas.clientWidth,
      y: (0.5 - ndcY * 0.5) * kanvas.clientHeight,
      /* w sebanding dengan jarak ke kamera, jadi bisa dipakai apa adanya
         untuk mengurutkan penanda dari yang paling dekat. */
      jarak: w,
      diLayar: ndcX > -1.2 && ndcX < 1.2 && ndcY > -1.2 && ndcY < 1.2,
    };
  }

  /** Kotak pembatas 3D satu gedung, apa adanya dari lod2.json. */
  kotak(id) {
    return this.gedung.get(id) || null;
  }

  /* ---------------------------------------------------------- klik -- */

  /**
   * Delapan sudut kotak sebuah gedung dalam piksel layar.
   * @returns {Array<{x:number,y:number,w:number}>|null}
   */
  _sudutLayar(id) {
    const g = this.gedung.get(id);
    const m = this._matriksLokal;
    if (!g || !m) return null;

    const kanvas = this.map.getCanvas();
    const lebar = kanvas.clientWidth;
    const tinggi = kanvas.clientHeight;
    const keluar = [];

    for (let b = 0; b < 8; b++) {
      const lon = (b & 1) ? g.kotak[2] : g.kotak[0];
      const lat = (b & 2) ? g.kotak[3] : g.kotak[1];
      const [x, y, z] = this._titik(lon, lat, (b & 4) ? g.z1 : g.z0);
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      /* Satu sudut saja di belakang kamera sudah membuat seluruh kotak
         tidak bisa diproyeksikan dengan benar: titik di belakang bidang
         dekat terlempar ke seberang layar. Lebih baik kotaknya dianggap
         tidak bisa diklik untuk bingkai ini. */
      if (!(w > 0)) return null;
      keluar.push({
        x: ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5) * lebar,
        y: (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 0.5) * tinggi,
        w,
      });
    }
    return keluar;
  }

  /**
   * Gedung mana yang kotak 3D-nya kena titik layar ini.
   *
   * Yang diuji bukan garis rusuknya -- mengenai garis 1 piksel dengan
   * tetikus mustahil -- melainkan siluet kotaknya: keenam bidang sisi
   * diproyeksikan ke layar dan dites satu per satu. Hasilnya tepat sama
   * dengan bayangan kotak itu di layar, berapa pun kemiringan kamera,
   * tanpa perlu menghitung lambung cembung.
   *
   * Kalau beberapa kotak bertindih, yang dipilih yang paling dekat
   * kamera. Tanpa itu, gedung di latar belakang bisa merebut klik dari
   * gedung di depannya yang kotaknya lebih kecil di layar.
   *
   * @returns {number|null} nomor gedung
   */
  cariDiTitik(px, py) {
    let pilihan = null;
    let terdekat = Infinity;

    for (const id of this._urutanKotak || []) {
      const s = this._sudutLayar(id);
      if (!s) continue;
      if (!kenaSiluet(s, px, py)) continue;
      const jarak = (s[0].w + s[7].w) / 2;
      if (jarak < terdekat) {
        terdekat = jarak;
        pilihan = id;
      }
    }
    return pilihan;
  }
}

function kenaSiluet(s, px, py) {
  for (const [a, b, c, d] of BIDANG) {
    if (kenaSegitiga(s[a], s[b], s[c], px, py)) return true;
    if (kenaSegitiga(s[a], s[c], s[d], px, py)) return true;
  }
  return false;
}

function kenaSegitiga(a, b, c, px, py) {
  const d1 = (px - b.x) * (a.y - b.y) - (a.x - b.x) * (py - b.y);
  const d2 = (px - c.x) * (b.y - c.y) - (b.x - c.x) * (py - c.y);
  const d3 = (px - a.x) * (c.y - a.y) - (c.x - a.x) * (py - a.y);
  const negatif = d1 < 0 || d2 < 0 || d3 < 0;
  const positif = d1 > 0 || d2 > 0 || d3 > 0;
  return !(negatif && positif);
}

function program(gl, sumberVert, sumberFrag) {
  const p = gl.createProgram();
  gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, sumberVert));
  gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, sumberFrag));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(p) || 'program gagal di-link');
  }
  return p;
}

function shader(gl, jenis, sumber) {
  const s = gl.createShader(jenis);
  gl.shaderSource(s, sumber);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(s) || 'shader gagal dikompilasi');
  }
  return s;
}

/** Unduh satu gambar, selesai waktu piksel-nya siap dipakai GPU. */
function muatGambar(url) {
  return new Promise((selesai, gagal) => {
    const im = new Image();
    im.onload = () => selesai(im);
    im.onerror = () => gagal(new Error(`${url} gagal diunduh`));
    im.src = url;
  });
}

/**
 * Unggah satu atlas ke GPU.
 *
 * UNPACK_FLIP_Y disetel tegas, tidak dibiarkan apa adanya: MapLibre
 * menyalakannya untuk teksturnya sendiri, dan nilainya menetap pada
 * konteks. Tanpa baris itu, atlas ini kadang terbalik tegak tergantung
 * tekstur mana yang kebetulan diunggah MapLibre terakhir -- bug yang
 * muncul-hilang dan nyaris mustahil dilacak.
 *
 * Mipmap hanya kalau konteksnya WebGL2. Atlasnya 4096x4014 dan
 * 4096x3110, bukan pangkat dua, dan WebGL1 menolak mipmap untuk ukuran
 * begitu (teksturnya jadi hitam, tanpa pesan). WebGL2 tidak punya batas
 * itu. Tanpa mipmap gambarnya tetap benar, hanya berkerlip waktu peta
 * dizoom keluar -- dan MapLibre 4 memang meminta WebGL2 lebih dulu,
 * jadi jalur tanpa mipmap praktis tidak pernah terpakai.
 */
function buatTekstur(gl, gambar) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, gambar);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const webgl2 = typeof WebGL2RenderingContext !== 'undefined'
    && gl instanceof WebGL2RenderingContext;
  if (webgl2) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
  return t;
}

/**
 * m yang digeser: hasilnya memetakan koordinat yang dihitung relatif
 * terhadap (tx, ty, tz) persis seperti m memetakan koordinat mutlak.
 *
 * Matriks WebGL tersimpan per kolom, jadi tiga kolom pertama -- bagian
 * putar dan skalanya -- disalin apa adanya, dan hanya kolom keempat
 * (terjemahannya) yang dihitung ulang: kolom itu jadi tempat asal
 * lokalnya dipetakan. Perkaliannya dalam angka JS biasa, yaitu presisi
 * ganda, dan itu memang perlu: suku-sukunya berukuran 1e+08 sementara
 * hasilnya harus benar sampai 1e-07, dan hanya 53 bit mantissa yang
 * sanggup menanggung pengurangan sebesar itu.
 */
function geserMatriks(m, tx, ty, tz) {
  const o = [
    m[0], m[1], m[2], m[3],
    m[4], m[5], m[6], m[7],
    m[8], m[9], m[10], m[11],
    0, 0, 0, 0,
  ];
  for (let r = 0; r < 4; r++) {
    o[12 + r] = m[r] * tx + m[4 + r] * ty + m[8 + r] * tz + m[12 + r];
  }
  return o;
}
