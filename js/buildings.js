/**
 * Gedung: tiga tingkat detail, kotak pembatas 3D sebagai tombol, dan dua
 * simulasi yang menempel pada gedung terpilih.
 *
 * DARI MANA DATANYA
 * -----------------
 * data/gedung.geojson      tapak LOD0 + tinggi + elevasi tanah,
 *                          dirakit tools/siapkan-gedung.py
 * data/lod2.json + .bin    jala segitiga LOD2 + kotak pembatas 3D,
 *                          dirakit tools/siapkan-lod2.py, digambar
 *                          js/lod2.js
 * data/gedung-info.json    nama, departemen, foto -- diisi tangan
 *
 * Tiga berkas, tiga umur. gedung.geojson dan lod2.bin hasil olahan dan
 * tidak boleh disunting tangan; gedung-info.json kebalikannya, dan
 * karena itu dibaca terpisah saat halaman dibuka, bukan dijahit ke
 * dalam geojson-nya oleh skrip. Mengisi nama gedung cukup menyunting
 * satu berkas lalu memuat ulang halaman -- tidak perlu menjalankan
 * skrip Python apa pun lagi.
 *
 * Tiap gedung membawa:
 *   tanah   elevasi tanah di bawahnya (m dpl)  -- dasar simulasi banjir
 *   atap    elevasi atap (m dpl)
 *   tinggi  atap - tanah (m)                   -- tinggi ekstrusi LOD1
 *
 * TIGA TINGKAT DETAIL
 * -------------------
 *   lod1   fill-extrusion dari tapak: satu prisma beratap rata per
 *          gedung. Inilah LOD1 menurut definisinya.
 *   lod2   jala segitiga sungguhan dari lod2.shp, atap pelana dan
 *          limasnya ikut. Digambar js/lod2.js dengan WebGL sendiri,
 *          karena MapLibre tidak punya tipe layer untuk jala.
 *   splat  Gaussian splatting fotorealistik, digambar pluginnya.
 *
 * Hanya satu yang menyala pada satu waktu. Dulu ada pilihan keempat,
 * "2D", berupa poligon datar; dicabut karena yang diminta tiga tingkat
 * detail, dan tapak datar bukan salah satunya.
 *
 * KOTAK PEMBATAS 3D SEBAGAI TOMBOL
 * --------------------------------
 * Kotaknya digambar js/lod2.js sebagai dua belas rusuk; yang di sini
 * cuma urusan klik dan sorotnya. Sasaran kliknya BUKAN layer MapLibre:
 * tidak ada layer tak kasatmata yang menangkap klik, karena satu pun
 * fill-extrusion samar tetap menulis buffer kedalaman dan akan menutupi
 * jala LOD2 di belakangnya. Jadi uji kenanya dihitung sendiri terhadap
 * siluet kotak 3D-nya -- lihat cariDiTitik() di js/lod2.js.
 *
 * Yang dulu ada di sini dan sudah dicabut: source `bangunan-kotak`
 * berisi persegi datar hasil kotak pembatas TAPAK, diekstrusi setinggi
 * gedung. Itu bukan kotak pembatas bentuk 3D-nya; tingginya ditebak
 * dari satu angka dan alasnya mengikuti tapak, bukan jangkauan
 * sebenarnya bentuk LOD2.
 */

const SRC = 'bangunan';
const SRC_PILIH = 'bangunan-pilih';

const TINGGI = ['coalesce', ['to-number', ['get', 'tinggi']], 10];

const SEMUA_LAYER = ['bangunan-3d'];

/*
 * Warna gedung LOD 1 menurut tingginya. Dipisah jadi tetapan karena
 * sorotan kursor menyusun ulang warnanya tiap kali gedung yang
 * ditunjuk berubah.
 *
 * Sorotan mode LOD 1 memang harus lewat sini, tidak bisa menumpang
 * sorotan jala di js/lod2.js. Layer lod2 dipasang DI BAWAH
 * 'bangunan-3d', jadi apa pun yang digambarnya akan tertimpa ekstrusi
 * MapLibre yang menyusul -- diuji di layar, sorotannya hilang sama
 * sekali. Bentuknya pun akan salah: yang tergambar di mode ini blok
 * ekstrusi berdasar tapak, bukan jala LOD2 yang beratap pelana.
 *
 * Warnanya sengaja sama dengan WARNA_SOROT dan WARNA_PILIH di
 * js/lod2.js, dan dengan garis 'pilih-sorot' di bawah, supaya ketiga
 * mode memakai bahasa warna yang sama.
 */
const WARNA_LOD1 = [
  'interpolate', ['linear'], TINGGI,
  4, '#2a5f9e',
  14, '#2f6fd0',
  28, '#4b8ae0',
];
const SOROT_LOD1 = '#ffd166';
const PILIH_LOD1 = '#ffb240';

/* Tinggi lidah api maksimum di atas atap, meter. Dibuat sependek ini
   dengan sengaja: diekstrusi dari tapak gedung, lidah api setinggi
   tujuh meter pada gedung selebar 40 m terbaca sebagai balok jingga
   raksasa, bukan sebagai api. Yang memberi kesan terbakar adalah bara
   pada gedungnya sendiri, bukan tinggi lidahnya. */
const API_TINGGI = 3.5;

export class Buildings {
  constructor(map, { bangunkanGambar, lod2 } = {}) {
    this.map = map;
    this.bangunkan = bangunkanGambar || (() => map.triggerRepaint());
    this.lod2 = lod2 || null;

    this.siap = false;
    this.mode = 'splat';
    this.data = null;
    this.info = new Map();
    this.terpilih = null;

    this.banjir = null;
    this._api = false;
    this._gelungApi = null;
    this._onPilih = null;
    this._sorot = null;
  }

  /** Dipanggil main.js untuk tahu gedung mana yang diklik. */
  onPilih(fn) {
    this._onPilih = fn;
  }

  async siapkan() {
    try {
      const res = await fetch('data/gedung.geojson');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.data = await res.json();
    } catch (err) {
      console.warn('[gedung] tidak bisa dimuat:', err.message);
      console.warn('[gedung] jalankan: python tools/siapkan-gedung.py');
      return false;
    }

    if (!this.data?.features?.length) {
      console.warn('[gedung] berkasnya ada tapi kosong');
      return false;
    }

    await this._muatInfo();

    /* Nama ditempelkan ke properti fitur, bukan disimpan terpisah:
       dengan begitu seluruh kode lain -- panel, popup, ringkasan banjir
       -- cukup membaca satu objek. */
    for (const f of this.data.features) {
      const tambahan = this.info.get(f.properties.id) || {};
      f.properties.nama = tambahan.nama || `Gedung ${f.properties.id}`;
    }

    this.indeks = new Map(this.data.features.map((f) => [f.properties.id, f.properties]));

    this.map.addSource(SRC, { type: 'geojson', data: this.data });
    this.map.addSource(SRC_PILIH, { type: 'geojson', data: kosong() });

    this._pasangLayerGedung();
    this._pasangLayerPilihan();
    this._pasangKlik();

    this.siap = true;
    this.setMode(this.mode);
    return true;
  }

  /**
   * Keterangan yang diisi tangan. Tidak adanya berkas ini bukan galat:
   * tanpa itu gedung tampil sebagai "Gedung <nomor>", yang memang
   * keadaan awalnya.
   */
  async _muatInfo() {
    try {
      const res = await fetch('data/gedung-info.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const isi = await res.json();
      for (const [kunci, nilai] of Object.entries(isi.gedung || {})) {
        this.info.set(Number(kunci), nilai);
      }
    } catch (err) {
      console.warn('[gedung] data/gedung-info.json belum terbaca:', err.message);
    }
  }

  /** Keterangan tangan satu gedung, atau objek kosong. */
  keterangan(id) {
    return this.info.get(id) || {};
  }

  _pasangLayerGedung() {
    this.map.addLayer({
      id: 'bangunan-3d',
      type: 'fill-extrusion',
      source: SRC,
      layout: { visibility: 'none' },
      paint: {
        // Gedung tinggi sedikit lebih terang. Tanpa gradasi ini seluruh
        // kampus jadi satu bidang biru dan bentuknya tidak terbaca.
        'fill-extrusion-color': WARNA_LOD1,
        'fill-extrusion-height': TINGGI,
        /*
         * Buram, bukan 0,92 seperti dulu.
         *
         * Dengan orthofoto menyala di bawahnya, blok yang sedikit tembus
         * pandang memperlihatkan foto atap di baliknya, dan gedungnya
         * terbaca sebagai kaca kebiruan yang samar, bukan sebagai massa
         * bangunan. Di atas basemap gelap bedanya tidak kentara, jadi
         * dulu tidak ketahuan.
         */
        'fill-extrusion-opacity': 1,
      },
    });

  }

  /**
   * Layer khusus gedung terpilih: sorotan, bagian yang terendam, dan
   * api. Semuanya memakai satu source berisi nol atau satu fitur, jadi
   * memilih gedung lain cukup satu setData.
   */
  _pasangLayerPilihan() {
    this.map.addLayer({
      id: 'pilih-sorot',
      type: 'line',
      source: SRC_PILIH,
      layout: { 'line-join': 'round' },
      paint: { 'line-color': '#ffd166', 'line-width': 2.5, 'line-opacity': 0.95 },
    });

    // Bagian gedung yang berada di bawah muka air. Tingginya diisi
    // setiap kali muka air berubah, lewat properti `rendam`.
    this.map.addLayer({
      id: 'pilih-rendam',
      type: 'fill-extrusion',
      source: SRC_PILIH,
      paint: {
        'fill-extrusion-color': '#1b6ea8',
        'fill-extrusion-height': ['coalesce', ['to-number', ['get', 'rendam']], 0],
        'fill-extrusion-opacity': 0.75,
      },
    });

    // Bara: gedungnya sendiri memerah dan berdenyut. Inilah yang
    // paling membuatnya terbaca sebagai gedung yang terbakar; lidah api
    // di atasnya cuma pelengkap.
    this.map.addLayer({
      id: 'pilih-bara',
      type: 'fill-extrusion',
      source: SRC_PILIH,
      layout: { visibility: 'none' },
      paint: {
        'fill-extrusion-color': ['coalesce', ['get', 'warnaApi'], '#d33a14'],
        'fill-extrusion-height': TINGGI,
        'fill-extrusion-opacity': 0.5,
      },
    });

    // Lidah api di atas atap. Dasarnya atap, puncaknya atap + nyala,
    // dan `nyala` diperbarui tiap bingkai saat api menyala.
    this.map.addLayer({
      id: 'pilih-api',
      type: 'fill-extrusion',
      source: SRC_PILIH,
      layout: { visibility: 'none' },
      paint: {
        'fill-extrusion-color': ['coalesce', ['get', 'warnaApi'], '#ff7a18'],
        'fill-extrusion-base': TINGGI,
        'fill-extrusion-height': ['+', TINGGI, ['coalesce', ['to-number', ['get', 'nyala']], 0]],
        'fill-extrusion-opacity': 0.55,
      },
    });

    // Asap: kolom kelabu di atas api, lebih tinggi dan jauh lebih pucat.
    this.map.addLayer({
      id: 'pilih-asap',
      type: 'fill-extrusion',
      source: SRC_PILIH,
      layout: { visibility: 'none' },
      paint: {
        'fill-extrusion-color': '#6b6f76',
        'fill-extrusion-base': ['+', TINGGI, ['coalesce', ['to-number', ['get', 'nyala']], 0]],
        'fill-extrusion-height': [
          '+', TINGGI, ['coalesce', ['to-number', ['get', 'asap']], 0],
        ],
        'fill-extrusion-opacity': 0.09,
      },
    });
  }

  /**
   * Klik dan sorot, dihitung sendiri terhadap kotak 3D.
   *
   * Tidak memakai map.on('click', idLayer) seperti dulu, karena kotak
   * 3D-nya bukan layer MapLibre. Konsekuensinya satu pendengar untuk
   * seluruh kanvas, dan uji kenanya dijalankan di sini.
   *
   * Sorot dibatasi satu kali per bingkai. Tanpa itu, menggeser tetikus
   * cepat di atas kampus memanggil cariDiTitik() ratusan kali per
   * detik, dan tiap panggilan memproyeksikan 504 sudut.
   */
  _pasangKlik() {
    let menunggu = false;
    let titikTerakhir = null;

    const periksa = () => {
      menunggu = false;
      if (!titikTerakhir) return;
      const id = this.lod2?.cariDiTitik(titikTerakhir.x, titikTerakhir.y) ?? null;
      this.map.getCanvas().style.cursor = id == null ? '' : 'pointer';
      this._setSorot(id);
    };

    this.map.on('mousemove', (e) => {
      titikTerakhir = e.point;
      if (menunggu) return;
      menunggu = true;
      requestAnimationFrame(periksa);
    });

    this.map.on('mouseout', () => {
      titikTerakhir = null;
      this.map.getCanvas().style.cursor = '';
      this._setSorot(null);
    });

    this.map.on('click', (e) => {
      this.pilih(this.lod2?.cariDiTitik(e.point.x, e.point.y) ?? null);
    });
  }

  _setSorot(id) {
    if (id === this._sorot) return;
    this._sorot = id;
    this.lod2?.setSorot(id);
    this._warnaiLod1();
    this.bangunkan();
  }

  /**
   * Warnai ulang ekstrusi LOD 1: gedung yang ditunjuk dan yang terpilih
   * dibedakan, sisanya tetap biru menurut tinggi.
   *
   * Satu setPaintProperty untuk seluruh layer, bukan feature-state per
   * gedung. Sumbernya GeoJSON 63 fitur yang sudah ada di memori, jadi
   * menyusun ulang satu ekspresi 'case' jauh lebih murah daripada
   * menambah promoteId dan mengurus state tiap fitur -- dan ia bekerja
   * tanpa menyentuh sumber datanya sama sekali.
   */
  _warnaiLod1() {
    if (!this.map.getLayer('bangunan-3d')) return;
    const bagian = [];
    if (this.terpilih != null) bagian.push(['==', ['get', 'id'], this.terpilih], PILIH_LOD1);
    if (this._sorot != null && this._sorot !== this.terpilih) {
      bagian.push(['==', ['get', 'id'], this._sorot], SOROT_LOD1);
    }
    this.map.setPaintProperty(
      'bangunan-3d',
      'fill-extrusion-color',
      bagian.length ? ['case', ...bagian, WARNA_LOD1] : WARNA_LOD1
    );
  }

  /** Tampilkan hanya yang dipakai mode ini. */
  setMode(mode) {
    this.mode = mode;
    if (!this.siap) return;

    for (const id of SEMUA_LAYER) {
      if (!this.map.getLayer(id)) continue;
      this.map.setLayoutProperty(id, 'visibility', mode === 'lod1' ? 'visible' : 'none');
    }
    this.lod2?.setJala(mode === 'lod2');
  }

  /** Pilih satu gedung menurut nomornya, atau null untuk melepas. */
  pilih(id) {
    if (id === this.terpilih) return;
    this.terpilih = id ?? null;
    this.lod2?.setPilih(this.terpilih);
    this._warnaiLod1();

    if (this.terpilih == null) {
      this.map.getSource(SRC_PILIH)?.setData(kosong());
      this.setApi(false);
    } else {
      this._perbaruiPilihan();
    }
    this.bangunkan();
    this._onPilih?.(this.terpilih == null ? null : this.indeks.get(this.terpilih));
  }

  /** Gedung terpilih sebagai FeatureCollection, dengan properti simulasi. */
  _perbaruiPilihan(tambahan = {}) {
    if (this.terpilih == null) return;
    const asal = this.data.features.find((f) => f.properties.id === this.terpilih);
    if (!asal) return;

    const sifat = asal.properties;
    let rendam = 0;
    if (this.banjir) {
      const { tergenang, dalam } = this.banjir.periksaGedung(sifat);
      if (tergenang) rendam = Math.min(dalam, sifat.tinggi);
    }

    this.map.getSource(SRC_PILIH)?.setData({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        geometry: asal.geometry,
        properties: { ...sifat, rendam: Number(rendam.toFixed(2)), ...tambahan },
      }],
    });
  }

  /** Dipanggil main.js setiap muka air berubah. */
  perbaruiBanjir() {
    if (this.terpilih != null) this._perbaruiPilihan(this._sifatApi());
  }

  /* --------------------------------------------------------- api --- */

  setApi(nyala) {
    nyala = Boolean(nyala) && this.terpilih != null;
    if (nyala === this._api) return;
    this._api = nyala;

    for (const id of ['pilih-bara', 'pilih-api', 'pilih-asap']) {
      if (this.map.getLayer(id)) {
        this.map.setLayoutProperty(id, 'visibility', nyala ? 'visible' : 'none');
      }
    }

    if (nyala) {
      /* Satu bingkai pertama digambar langsung, tidak menunggu
         requestAnimationFrame: kalau tidak, ada satu bingkai di mana
         layernya sudah tampil tapi tinggi nyalanya belum ada, dan api
         setinggi nol itu berkedip sebagai kotak pipih. */
      this._perbaruiPilihan(this._sifatApi());
      this._mulaiApi();
    }
    else {
      if (this._gelungApi) cancelAnimationFrame(this._gelungApi);
      this._gelungApi = null;
      this._perbaruiPilihan();
    }
    this.bangunkan();
  }

  get apiMenyala() {
    return this._api;
  }

  /**
   * Nilai api untuk bingkai ini.
   *
   * Tiga gelombang sinus dengan periode yang tidak sepadan. Yang
   * dicari bukan gerak teratur melainkan kebalikannya: api yang
   * berdenyut dengan periode tunggal terbaca sebagai lampu yang
   * berkedip, sedangkan jumlah tiga gelombang yang tidak pernah
   * mengulang pola yang sama terbaca sebagai nyala.
   */
  _sifatApi() {
    if (!this._api) return {};
    const t = performance.now() / 1000;
    const kedip =
      0.55
      + 0.22 * Math.sin(t * 7.3)
      + 0.14 * Math.sin(t * 11.7 + 1.3)
      + 0.09 * Math.sin(t * 19.1 + 2.7);

    const nyala = API_TINGGI * Math.max(kedip, 0.12);
    const asap = nyala + 14 + 5 * Math.sin(t * 1.9);

    // Warnanya ikut berdenyut bersama tingginya: nyala yang tinggi lebih
    // kuning, yang rendah lebih merah. Itu yang membuatnya terlihat panas.
    const panas = Math.max(0, Math.min(1, (kedip - 0.3) / 0.6));
    const warnaApi = campur([214, 58, 20], [255, 206, 92], panas);

    return { nyala: Number(nyala.toFixed(2)), asap: Number(asap.toFixed(2)), warnaApi };
  }

  _mulaiApi() {
    const langkah = () => {
      if (!this._api) return;
      this._perbaruiPilihan(this._sifatApi());
      this.bangunkan();
      this._gelungApi = requestAnimationFrame(langkah);
    };
    this._gelungApi = requestAnimationFrame(langkah);
  }

  /** Terbangkan kamera ke satu gedung. */
  sorotKamera(id) {
    /* Kotak 3D LOD2 kalau ada; kalau lod2.json gagal dimuat, kotak
       pembatas tapaknya dari gedung.geojson. Yang kedua lebih rapat --
       ia tidak mencakup atap yang menjorok -- tapi masih mengarahkan
       kamera ke gedung yang benar. */
    const [x0, y0, x1, y1] = this.lod2?.kotak(id)?.kotak
      || this.indeks?.get(id)?.kotak
      || [];
    if (x0 === undefined) return;
    this.map.fitBounds([[x0, y0], [x1, y1]], {
      padding: { top: 120, bottom: 160, left: 420, right: 120 },
      pitch: Math.max(this.map.getPitch(), 50),
      duration: 900,
      maxZoom: 19,
    });
  }
}

function kosong() {
  return { type: 'FeatureCollection', features: [] };
}

function campur(a, b, t) {
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/** Titik tengah kotak pembatas sebuah geometri GeoJSON. */
function tengahGeometri(geom) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const telusur = (simpul) => {
    if (typeof simpul[0] === 'number') {
      x0 = Math.min(x0, simpul[0]); x1 = Math.max(x1, simpul[0]);
      y0 = Math.min(y0, simpul[1]); y1 = Math.max(y1, simpul[1]);
      return;
    }
    for (const s of simpul) telusur(s);
  };
  telusur(geom.coordinates);
  return Number.isFinite(x0) ? [(x0 + x1) / 2, (y0 + y1) / 2] : null;
}
