/**
 * Simulasi genangan.
 *
 * Satu custom layer WebGL yang menggambar permukaan air di atas peta.
 * Bentuk genangannya ditentukan DTM, tinggi mukanya ditentukan
 * pengguna lewat slider.
 *
 * CARA KERJANYA
 * -------------
 * Yang digambar cuma satu segi empat, menutup persis liputan DTM.
 * Sisanya pekerjaan shader. Tiap piksel layar yang jatuh di dalam segi
 * empat itu:
 *
 *   1. membaca elevasi tanah di titik itu dari tekstur data/dtm.png,
 *   2. membandingkannya dengan tinggi muka air yang sedang dipilih,
 *   3. piksel yang tanahnya lebih tinggi dibuang -- di situ tidak ada
 *      air, dan petanya terlihat apa adanya,
 *   4. sisanya diwarnai menurut dalam genangannya, dangkal kehijauan,
 *      dalam kebiruan, plus riak yang bergerak.
 *
 * Keuntungannya dibanding menyiapkan poligon genangan untuk tiap
 * tingkatan: tinggi airnya mulus, bukan melompat tiap 20 cm; datanya
 * 219 KB, bukan 1,1 MB; dan riaknya gratis, karena shader-nya memang
 * dijalankan ulang tiap bingkai. Alasan lengkapnya ada di kepala
 * tools/siapkan-dtm.py.
 *
 * KENAPA renderingMode '3d'
 * -------------------------
 * Supaya ikut uji kedalaman. Gedung digambar sebagai fill-extrusion
 * yang menulis buffer kedalaman, jadi air yang berada di belakang
 * sebuah gedung tertutup gedung itu dengan sendirinya. Tanpa itu air
 * akan tampak menempel di depan gedung, bukan menggenangi tanah di
 * sekitarnya.
 *
 * KETINGGIAN PERMUKAANNYA
 * -----------------------
 * Banjir itu bidang datar: satu ketinggian muka air untuk seluruh
 * daerah. Jadi segi empatnya memang dipasang mendatar, pada ketinggian
 * muka air dikurangi elevasi tanah rata-rata kampus. Di kampus yang
 * beda tingginya cuma satu-dua meter, angkanya kecil, tapi tetap
 * dihitung supaya waktu peta dimiringkan airnya benar-benar naik
 * menyentuh dinding gedung, bukan menempel di tanah.
 */

const SUMBU = 'banjir-air';

/* Dalam (meter) yang dianggap "paling dalam" untuk pewarnaan. Lebih
   dalam dari ini warnanya tidak berubah lagi. */
const DALAM_PENUH = 2.0;

const VERT = `
attribute vec3 a_pos;
attribute vec2 a_uv;
uniform mat4 u_matrix;
varying vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = u_matrix * vec4(a_pos, 1.0);
}`;

/*
 * Catatan untuk yang membaca shader ini:
 *
 * - Elevasi datang sebagai 12 bit yang dipecah ke kanal R dan G.
 *   Dirakit lagi jadi satu pecahan 0..1 lalu dipetakan ke meter.
 * - Kanal biru menandai tapak gedung; lihat di dalam shader.
 * - Kanal alfa menandai piksel berdata. Di luar liputan DTM nilainya 0,
 *   dan piksel itu dibuang; kalau tidak, daerah di luar kampus akan
 *   dianggap tanah paling rendah dan tergenang duluan.
 * - Tepinya dilembutkan sepanjang satu-dua sentimeter dalam genangan,
 *   bukan dipotong tajam. Pemotongan tajam memperlihatkan tangga piksel
 *   DTM; pelembutan ini yang membuat garis airnya terlihat alami.
 */
const FRAG = `
precision highp float;
uniform sampler2D u_dtm;
uniform float u_zmin;
uniform float u_zrentang;
uniform float u_muka;
uniform float u_waktu;
uniform float u_opasitas;
uniform vec3 u_dangkal;
uniform vec3 u_dalam;
varying vec2 v_uv;

void main() {
  vec4 c = texture2D(u_dtm, v_uv);
  if (c.a < 0.5) discard;
  // Kanal biru menandai tapak gedung. Air mengalir di sekelilingnya,
  // tidak menggenanginya -- dan ini juga yang menjaga atap gedung tetap
  // bersih waktu air digambar di atas splat, di mana tidak ada buffer
  // kedalaman yang bisa menolaknya.
  if (c.b > 0.5) discard;

  float e = (c.r * 256.0 + c.g * 255.0 / 256.0) / 256.0;
  float tanah = u_zmin + e * u_zrentang;
  float dalam = u_muka - tanah;
  if (dalam <= 0.0) discard;

  float tepi = smoothstep(0.0, 0.06, dalam);

  // Dua gelombang dengan arah dan panjang berbeda. Satu gelombang saja
  // terbaca sebagai garis-garis; dua yang tidak sepadan periodenya
  // terbaca sebagai permukaan yang bergerak.
  float riak =
      sin(v_uv.x * 420.0 + v_uv.y * 180.0 - u_waktu * 1.6) * 0.5
    + sin(v_uv.x * -260.0 + v_uv.y * 390.0 + u_waktu * 1.1) * 0.5;
  // Riak hanya terasa di air dangkal; di genangan dalam permukaannya tenang.
  riak *= 0.05 * (1.0 - smoothstep(0.0, 1.2, dalam));

  vec3 warna = mix(u_dangkal, u_dalam, clamp(dalam / ${DALAM_PENUH.toFixed(1)}, 0.0, 1.0));
  warna += riak;

  float alfa = u_opasitas * mix(0.55, 1.0, clamp(dalam / 1.2, 0.0, 1.0)) * tepi;
  gl_FragColor = vec4(warna * alfa, alfa);
}`;

function susunShader(gl, tipe, sumber) {
  const s = gl.createShader(tipe);
  gl.shaderSource(s, sumber);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(s) || 'shader gagal dikompilasi');
  }
  return s;
}

export class Banjir {
  /**
   * @param {maplibregl.Map} map
   * @param {() => void} bangunkanGambar  dari gambarSeperlunya(); dipanggil
   *        selama air bergerak, karena menaikkan muka air tidak
   *        memancarkan event peta apa pun.
   */
  constructor(map, bangunkanGambar) {
    this.map = map;
    this.bangunkan = bangunkanGambar || (() => map.triggerRepaint());

    this.meta = null;
    this.siap = false;
    this.nyala = false;
    this._diminta = false;
    this._gelungRiak = null;
    this._diAtasSplat = true;   // mode awal halaman ini memang splat
    this._matriks = null;

    /* Meter di atas acuan. Lihat data/dtm.json. */
    this.tinggi = 0;
    this._tinggiTampil = 0;

    this._gl = null;
    this._program = null;
    this._tekstur = null;
    this._bufPos = null;
    this._bufUv = null;
    this._lokasi = {};
    this._t0 = performance.now();
    this._gelung = null;
  }

  /** Muat keterangan dan tekstur DTM. Aman dipanggil dua kali. */
  async siapkan() {
    if (this.siap) return true;
    try {
      const res = await fetch('data/dtm.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.meta = await res.json();

      this._citra = await new Promise((selesai, gagal) => {
        const img = new Image();
        img.onload = () => selesai(img);
        img.onerror = () => gagal(new Error(`tidak bisa memuat ${this.meta.gambar}`));
        img.src = this.meta.gambar;
      });

      this._pasangLayer();
      this.siap = true;
      return true;
    } catch (err) {
      console.warn('[banjir] tidak bisa disiapkan:', err.message);
      console.warn('[banjir] jalankan: python tools/siapkan-dtm.py');
      return false;
    }
  }

  _pasangLayer() {
    const meta = this.meta;
    const diri = this;

    /* Sudut DTM dalam koordinat Mercator MapLibre (0..1). Urutannya
       kiri-atas, kanan-atas, kanan-bawah, kiri-bawah; dipasang jadi dua
       segitiga. */
    const sudut = meta.sudut.map((s) => maplibregl.MercatorCoordinate.fromLngLat(s, 0));
    const tengah = meta.sudut[0];
    this._unitPerMeter = maplibregl.MercatorCoordinate
      .fromLngLat(tengah, 0)
      .meterInMercatorCoordinateUnits();

    this.map.addLayer({
      id: SUMBU,
      type: 'custom',
      renderingMode: '3d',

      onAdd(_map, gl) {
        diri._gl = gl;

        const program = gl.createProgram();
        gl.attachShader(program, susunShader(gl, gl.VERTEX_SHADER, VERT));
        gl.attachShader(program, susunShader(gl, gl.FRAGMENT_SHADER, FRAG));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          throw new Error(gl.getProgramInfoLog(program) || 'program gagal di-link');
        }
        diri._program = program;

        diri._lokasi = {
          pos: gl.getAttribLocation(program, 'a_pos'),
          uv: gl.getAttribLocation(program, 'a_uv'),
          matrix: gl.getUniformLocation(program, 'u_matrix'),
          dtm: gl.getUniformLocation(program, 'u_dtm'),
          zmin: gl.getUniformLocation(program, 'u_zmin'),
          zrentang: gl.getUniformLocation(program, 'u_zrentang'),
          muka: gl.getUniformLocation(program, 'u_muka'),
          waktu: gl.getUniformLocation(program, 'u_waktu'),
          opasitas: gl.getUniformLocation(program, 'u_opasitas'),
          dangkal: gl.getUniformLocation(program, 'u_dangkal'),
          dalam: gl.getUniformLocation(program, 'u_dalam'),
        };

        diri._bufPos = gl.createBuffer();
        diri._bufUv = gl.createBuffer();

        gl.bindBuffer(gl.ARRAY_BUFFER, diri._bufUv);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
          0, 0, 1, 0, 1, 1,
          0, 0, 1, 1, 0, 1,
        ]), gl.STATIC_DRAW);

        diri._tekstur = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, diri._tekstur);
        // CLAMP_TO_EDGE, bukan REPEAT: tanpa itu piksel di tepi segi
        // empat mengambil contoh dari sisi seberang teksturnya.
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        // LINEAR: elevasi antar piksel DTM ikut dilembutkan, jadi garis
        // airnya tidak bergerigi sebesar sel 1 m.
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, diri._citra);
      },

      render(gl, args) {
        diri._gl = gl;
        /* Matriksnya disimpan walau airnya tidak digambar di sini:
           lintasan sesudah splat memakainya, dan di situ MapLibre tidak
           memberikan apa-apa. */
        diri._matriks = args?.defaultProjectionData?.mainMatrix || args;
        if (diri._diAtasSplat) return;
        diri._gambar(gl, diri._matriks, sudut, meta);
      },

      onRemove(_map, gl) {
        gl.deleteProgram(diri._program);
        gl.deleteTexture(diri._tekstur);
        gl.deleteBuffer(diri._bufPos);
        gl.deleteBuffer(diri._bufUv);
        diri._program = null;
      },
    });

    /* Air di bawah gedung, bukan di atasnya. */
    for (const id of ['lod2-jala', 'bangunan-3d', 'pilih-sorot']) {
      if (this.map.getLayer(id)) {
        this.map.moveLayer(SUMBU, id);
        break;
      }
    }

    this._pasangLintasanSplat(sudut, meta);
  }

  /**
   * Lintasan gambar kedua, sesudah splat.
   *
   * Splat tidak digambar sebagai layer MapLibre. Pluginnya menumpang
   * event `render`, yang dipancarkan SESUDAH seluruh layer peta --
   * custom layer kita termasuk -- selesai digambar. Akibatnya di mode
   * splat airnya tertutup rapat oleh splat dan sama sekali tidak
   * kelihatan, padahal di mode blok dan 2D tampil dengan benar.
   *
   * Jadi khusus di mode splat, airnya digambar ulang di pendengar
   * `render` milik kita sendiri. Pendengar dipanggil menurut urutan
   * pendaftaran, dan modul ini baru disiapkan waktu pengguna
   * menyalakan simulasi -- jauh sesudah plugin mendaftar di addControl.
   * Jadi giliran kita memang sesudah splat tergambar.
   *
   * Buffer kedalaman bingkai ini masih utuh di titik itu, jadi airnya
   * tetap tertutup gedung yang berada di depannya.
   *
   * setDirty() di akhir wajib. MapLibre menyimpan catatan sendiri
   * tentang keadaan WebGL (program, blend, cull, depth) supaya tidak
   * memasangnya berulang kali. Kita mengubahnya langsung di belakang
   * punggungnya, jadi catatan itu harus dinyatakan basi -- kalau tidak,
   * bingkai berikutnya digambar dengan keadaan yang dikira MapLibre
   * masih berlaku.
   */
  _pasangLintasanSplat(sudut, meta) {
    this.map.on('render', () => {
      if (!this.nyala || !this._diAtasSplat || !this._program || !this._matriks) return;
      this._gambar(this._gl, this._matriks, sudut, meta);
      this.map.painter?.context?.setDirty?.();
    });
  }

  /** Satu kali gambar permukaan air. Dipakai dua lintasan di atas. */
  _gambar(gl, matriks, sudut, meta) {
    const muka = meta.acuan + this._tinggiTampil;

    /* Ketinggian segi empat di atas bidang tanah MapLibre: muka air
       dikurangi elevasi tanah rata-rata. Lihat kepala berkas. */
    const tengahZ = (meta.z_min + meta.acuan) / 2;
    const z = (muka - tengahZ) * this._unitPerMeter;

    const titik = new Float32Array([
      sudut[0].x, sudut[0].y, z,
      sudut[1].x, sudut[1].y, z,
      sudut[2].x, sudut[2].y, z,
      sudut[0].x, sudut[0].y, z,
      sudut[2].x, sudut[2].y, z,
      sudut[3].x, sudut[3].y, z,
    ]);

    gl.useProgram(this._program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._bufPos);
    gl.bufferData(gl.ARRAY_BUFFER, titik, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this._lokasi.pos);
    gl.vertexAttribPointer(this._lokasi.pos, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this._bufUv);
    gl.enableVertexAttribArray(this._lokasi.uv);
    gl.vertexAttribPointer(this._lokasi.uv, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._tekstur);
    gl.uniform1i(this._lokasi.dtm, 0);

    gl.uniformMatrix4fv(this._lokasi.matrix, false, matriks);
    gl.uniform1f(this._lokasi.zmin, meta.z_min);
    gl.uniform1f(this._lokasi.zrentang, meta.z_maks - meta.z_min);
    gl.uniform1f(this._lokasi.muka, muka);
    gl.uniform1f(this._lokasi.waktu, (performance.now() - this._t0) / 1000);
    gl.uniform1f(this._lokasi.opasitas, this._diAtasSplat ? 0.62 : 0.78);
    gl.uniform3f(this._lokasi.dangkal, 0.36, 0.67, 0.74);
    gl.uniform3f(this._lokasi.dalam, 0.05, 0.25, 0.52);

    // Warna sudah dikalikan alfa di shader, jadi pemaduannya
    // premultiplied. Itu yang dipakai MapLibre untuk kanvasnya.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  /**
   * Beri tahu modul ini bahwa splat sedang tampil, supaya airnya
   * digambar di lintasan sesudahnya. Dipanggil main.js dari setMode().
   */
  setDiAtasSplat(ya) {
    this._diAtasSplat = Boolean(ya);
  }

  /**
   * Nyalakan atau matikan genangan.
   *
   * Dinyalakan, airnya naik dari nol ke tinggi yang sedang dipilih;
   * dimatikan, ia surut dulu baru layernya berhenti digambar. Keduanya
   * memakai animasi yang sama dengan setTinggi().
   */
  setNyala(nyala) {
    nyala = Boolean(nyala);
    if (nyala === this._diminta) return;
    this._diminta = nyala;

    if (nyala) {
      this.nyala = true;
      this._tinggiTampil = 0;
      this._mulaiRiak();
      this._animasikan(this.tinggi);
    } else {
      /* Tetap digambar selama airnya surut; baru berhenti sesudah
         sampai nol, supaya tidak hilang mendadak. */
      this._animasikan(0, () => {
        this.nyala = false;
        this._hentikanRiak();
      });
    }
  }

  /**
   * Riaknya bergerak menurut waktu, bukan menurut gerak peta, jadi
   * peta harus dibangunkan sendiri tiap bingkai selama air tampil.
   * Gelung ini satu-satunya yang berjalan terus, dan berhenti begitu
   * simulasinya dimatikan.
   */
  _mulaiRiak() {
    if (this._gelungRiak) return;
    const langkah = () => {
      if (!this.nyala) { this._gelungRiak = null; return; }
      this.bangunkan();
      this._gelungRiak = requestAnimationFrame(langkah);
    };
    this._gelungRiak = requestAnimationFrame(langkah);
  }

  _hentikanRiak() {
    if (this._gelungRiak) cancelAnimationFrame(this._gelungRiak);
    this._gelungRiak = null;
  }

  /** Tinggi muka air, meter di atas acuan. */
  setTinggi(meter) {
    this.tinggi = meter;
    if (this.nyala) this._animasikan(meter);
  }

  /**
   * Gerakkan muka air ke sasaran.
   *
   * Pendekatan eksponensial, bukan durasi tetap: slider bisa digeser
   * terus-menerus, dan animasi berdurasi tetap akan terus dimulai ulang
   * sehingga airnya tersendat. Dengan pendekatan eksponensial, sasaran
   * yang berubah di tengah jalan cukup mengubah arah tanpa memulai
   * apa pun dari awal.
   */
  _animasikan(sasaran, selesai) {
    this._sasaran = sasaran;
    this._selesai = selesai;
    if (this._gelung) return;

    let sebelum = performance.now();
    const langkah = (sekarang) => {
      const dt = Math.min((sekarang - sebelum) / 1000, 0.1);
      sebelum = sekarang;

      const sisa = this._sasaran - this._tinggiTampil;
      // 6 per detik: sekitar 0,4 detik untuk menempuh 90% jarak.
      this._tinggiTampil += sisa * Math.min(dt * 6, 1);

      const sampai = Math.abs(sisa) < 0.005;
      if (sampai) this._tinggiTampil = this._sasaran;

      this.bangunkan();

      if (sampai) {
        this._gelung = null;
        this._selesai?.();
        this._selesai = null;
        return;
      }
      this._gelung = requestAnimationFrame(langkah);
    };
    this._gelung = requestAnimationFrame(langkah);
  }

  /**
   * Keadaan satu gedung pada tinggi air sekarang.
   * @param {{tanah:number, tinggi:number}} gedung
   */
  periksaGedung(gedung) {
    const muka = this.meta ? this.meta.acuan + this.tinggi : 0;
    const dalam = muka - gedung.tanah;
    return {
      tergenang: this.nyala && dalam > 0,
      dalam: Math.max(dalam, 0),
    };
  }
}
