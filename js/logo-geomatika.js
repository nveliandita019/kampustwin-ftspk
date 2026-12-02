/**
 * Lambang Teknik Geomatika sebagai benda 3D.
 *
 * Di logo datarnya ada dua hal: busur oranye yang melingkari hampir satu
 * putaran penuh, dan bola biru bergaris meridian di dalamnya. Keduanya
 * dibangun dari persamaan, sama seperti lambang ITS di js/logo3d.js --
 * tidak ada berkas model yang perlu diunduh.
 *
 * Satu keputusan yang perlu dicatat. Di logo datar, bola itu digambar
 * dua warna: biru tua di bagian atas, biru muda di bawahnya. Itu bukan
 * dua benda, melainkan cara gambar datar menyatakan sisi yang terkena
 * cahaya dan sisi yang teduh. Begitu jadi bola sungguhan, pembagian itu
 * tidak perlu digambar lagi -- pencahayaan adegannya menghasilkannya
 * sendiri, dan hasilnya tetap benar dari sudut mana pun bola diputar.
 * Jadi di sini bolanya satu, bukan dua cakram yang ditumpuk.
 *
 * Garis meridiannya benda sungguhan, bukan tekstur: cincin tipis yang
 * dipasang pada lintang dan bujur tertentu. Dengan begitu garisnya punya
 * tebal yang terbaca waktu lambang diputar, dan tidak pernah buram
 * seberapa pun dekat kameranya.
 *
 * three.js dipin di 0.178.0 lewat importmap di index.html.
 */

import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/* Ukuran. Jari-jari luar busur = 1, semua ukuran lain relatif ke itu.  */
/* ------------------------------------------------------------------ */

const R_BOLA = 0.520;      /* jari-jari bola                           */
const R_BUSUR = 0.845;     /* jari-jari sumbu busur oranye             */
const TEBAL_BUSUR = 0.155; /* jari-jari penampang busur                */

/*
 * Busur menganga di kanan atas, persis seperti logonya. TorusGeometry
 * mulai menyapu dari sudut 0 berlawanan arah jarum jam, jadi panjang
 * sapuannya ditulis di sini dan titik mulainya diatur lewat rotasi.
 */
const SAPUAN = 292;        /* derajat                                   */
const MULAI_BUSUR = 62;    /* derajat, ujung bawah celah                */

/* Lintang tempat garis sejajar dipasang, derajat. Khatulistiwa ikut. */
const LINTANG = [-58, -30, 0, 30, 58];
/* Berapa meridian, dibagi rata sekeliling bola. */
const MERIDIAN = 6;
const TEBAL_GARIS = 0.0115;

const WARNA = {
  oranye: 0xe8520e,
  oranyeTua: 0xc8430a,
  biru: 0x2e8bc9,
  biruTua: 0x0c6cb5,
  garis: 0xf6fbff,
};

const rad = (d) => (d * Math.PI) / 180;

function bahan(warna, { kilap = 0.34, logam = 0, lapis = 0.4 } = {}) {
  return new THREE.MeshPhysicalMaterial({
    color: warna,
    roughness: kilap,
    metalness: logam,
    clearcoat: lapis,
    clearcoatRoughness: 0.25,
    envMapIntensity: 1.05,
  });
}

/**
 * Peta lingkungan digambar di kanvas, bukan diunduh.
 *
 * Halaman depannya gelap, jadi gradasinya pun gelap: terang di puncak,
 * nyaris hitam di dasar. Peta lingkungan yang terang -- seperti yang
 * dipakai lambang ITS di halaman putih dulu -- akan membuat lambang ini
 * tampak seperti tempelan yang disorot lampu studio di atas latar hitam.
 */
function lingkungan(perender) {
  const k = document.createElement('canvas');
  k.width = 16;
  k.height = 128;
  const g = k.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, '#dfe9f2');
  grad.addColorStop(0.38, '#7f93a8');
  grad.addColorStop(0.58, '#26303c');
  grad.addColorStop(1.0, '#07090c');
  g.fillStyle = grad;
  g.fillRect(0, 0, 16, 128);

  const tekstur = new THREE.CanvasTexture(k);
  tekstur.mapping = THREE.EquirectangularReflectionMapping;
  tekstur.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(perender);
  const peta = pmrem.fromEquirectangular(tekstur).texture;
  pmrem.dispose();
  tekstur.dispose();
  return peta;
}

const mudah = (t) => 1 - Math.pow(1 - t, 3);

/**
 * @param {HTMLCanvasElement} kanvas
 * @returns {{hancurkan: Function, jeda: Function, lanjut: Function}|null}
 *   null kalau WebGL tidak tersedia.
 */
export function buatLogoGeomatika(kanvas) {
  let perender;
  try {
    perender = new THREE.WebGLRenderer({
      canvas: kanvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch (e) {
    return null;
  }
  if (!perender.getContext()) return null;

  perender.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  perender.toneMapping = THREE.NeutralToneMapping;
  perender.toneMappingExposure = 1.15;
  perender.outputColorSpace = THREE.SRGBColorSpace;

  const adegan = new THREE.Scene();
  adegan.environment = lingkungan(perender);

  const kamera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);

  adegan.add(new THREE.HemisphereLight(0xdbe8f5, 0x0a1118, 0.75));

  const utama = new THREE.DirectionalLight(0xffffff, 2.1);
  utama.position.set(2.6, 3.0, 4.0);
  adegan.add(utama);

  /* Cahaya tepi dari belakang-kiri. Di latar hitam, tanpa ini siluet
     lambang lenyap ke dalam latar begitu diputar membelakangi kamera. */
  const tepi = new THREE.DirectionalLight(0x8fc4ef, 1.35);
  tepi.position.set(-3.6, 1.2, -2.2);
  adegan.add(tepi);

  const lambang = new THREE.Group();
  adegan.add(lambang);

  const bagian = [];
  const buang = [];

  function pasang(mesh, tunda, lompat = 0) {
    mesh.userData.z = mesh.position.z;
    mesh.userData.tunda = tunda;
    mesh.userData.lompat = lompat;
    bagian.push(mesh);
    lambang.add(mesh);
    buang.push(mesh.geometry);
    return mesh;
  }

  /* -- busur oranye --------------------------------------------------- */

  const busur = new THREE.Mesh(
    new THREE.TorusGeometry(R_BUSUR, TEBAL_BUSUR, 20, 112, rad(SAPUAN)),
    bahan(WARNA.oranye, { kilap: 0.3 }),
  );
  busur.rotation.z = rad(MULAI_BUSUR);
  pasang(busur, 0);

  /*
   * TorusGeometry memotong ujungnya rata, menyisakan dua cincin pipih
   * yang terlihat berlubang dari samping. Dua bola seukuran penampangnya
   * menutup lubang itu sekaligus memberi ujung yang membulat, seperti
   * ujung busur di logonya.
   */
  for (const [i, derajat] of [MULAI_BUSUR, MULAI_BUSUR + SAPUAN].entries()) {
    const tutup = new THREE.Mesh(
      new THREE.SphereGeometry(TEBAL_BUSUR, 24, 18),
      bahan(i === 0 ? WARNA.oranye : WARNA.oranyeTua, { kilap: 0.3 }),
    );
    tutup.position.set(R_BUSUR * Math.cos(rad(derajat)), R_BUSUR * Math.sin(rad(derajat)), 0);
    pasang(tutup, 0.05 + i * 0.04);
  }

  /* -- bola ----------------------------------------------------------- */

  const bola = new THREE.Mesh(
    new THREE.SphereGeometry(R_BOLA, 64, 48),
    bahan(WARNA.biru, { kilap: 0.26, lapis: 0.55 }),
  );
  pasang(bola, 0.16, 0.12);

  /* -- garis lintang dan bujur ---------------------------------------- */

  /*
   * Kutub bola ditaruh di sumbu Y. Dengan begitu garis lintang adalah
   * cincin mendatar -- torus bawaan three.js berbaring di bidang XY,
   * jadi perlu direbahkan seperempat putaran -- sementara garis bujur
   * adalah lingkaran besar yang melewati kutub, yaitu torus bawaan itu
   * sendiri, tinggal diputar mengelilingi sumbu Y.
   *
   * Jari-jarinya dilebihkan 0,004 dari jari-jari bola supaya garisnya
   * duduk di atas permukaan, bukan separuh tenggelam di dalamnya.
   */
  const R_GARIS = R_BOLA + 0.004;
  const bahanGaris = bahan(WARNA.garis, { kilap: 0.3, lapis: 0.3 });

  LINTANG.forEach((lintang, i) => {
    const r = R_GARIS * Math.cos(rad(lintang));
    /* Cincin di dekat kutub mengecil; di bawah ambang ini ia jadi titik
       dan lebih baik tidak digambar sama sekali. */
    if (r < 0.05) return;
    const m = new THREE.Mesh(
      new THREE.TorusGeometry(r, TEBAL_GARIS, 10, 72),
      bahanGaris,
    );
    m.rotation.x = Math.PI / 2;
    m.position.y = R_GARIS * Math.sin(rad(lintang));
    pasang(m, 0.22 + i * 0.03, 0.12);
  });

  for (let i = 0; i < MERIDIAN; i++) {
    const m = new THREE.Mesh(
      new THREE.TorusGeometry(R_GARIS, TEBAL_GARIS, 10, 96),
      bahanGaris,
    );
    m.rotation.y = (i / MERIDIAN) * Math.PI;
    pasang(m, 0.34 + i * 0.025, 0.12);
  }

  /* ---------------------------------------------------------------- */
  /* Ukuran kanvas                                                     */
  /* ---------------------------------------------------------------- */

  function ukurUlang() {
    const induk = kanvas.parentElement || kanvas;
    const l = Math.max(induk.clientWidth, 1);
    const t = Math.max(induk.clientHeight, 1);
    perender.setSize(l, t, false);
    kamera.aspect = l / t;
    const muat = Math.min(1, kamera.aspect / 0.95);
    kamera.position.z = 4.2 / Math.max(muat, 0.52);
    kamera.updateProjectionMatrix();
  }

  const pengamatUkuran = new ResizeObserver(ukurUlang);
  pengamatUkuran.observe(kanvas.parentElement || kanvas);
  ukurUlang();

  /* ---------------------------------------------------------------- */
  /* Putar: seret, panah, dan ayunan pelan waktu didiamkan              */
  /* ---------------------------------------------------------------- */

  let yaw = 0;
  let pitch = 0;
  let yawTarget = -0.22;
  let pitchTarget = -0.1;
  let menyeret = false;
  let xTerakhir = 0;
  let yTerakhir = 0;
  let diamSejak = performance.now();

  function sentuh() {
    diamSejak = performance.now();
  }

  function turun(e) {
    menyeret = true;
    xTerakhir = e.clientX;
    yTerakhir = e.clientY;
    kanvas.setPointerCapture?.(e.pointerId);
    kanvas.classList.add('is-seret');
    sentuh();
  }

  function gerak(e) {
    if (!menyeret) return;
    yawTarget += (e.clientX - xTerakhir) * 0.0075;
    pitchTarget += (e.clientY - yTerakhir) * 0.0055;
    pitchTarget = THREE.MathUtils.clamp(pitchTarget, -0.55, 0.55);
    xTerakhir = e.clientX;
    yTerakhir = e.clientY;
    sentuh();
  }

  function naik(e) {
    menyeret = false;
    kanvas.releasePointerCapture?.(e.pointerId);
    kanvas.classList.remove('is-seret');
    sentuh();
  }

  kanvas.addEventListener('pointerdown', turun);
  kanvas.addEventListener('pointermove', gerak);
  kanvas.addEventListener('pointerup', naik);
  kanvas.addEventListener('pointercancel', naik);

  kanvas.tabIndex = 0;
  kanvas.setAttribute('role', 'img');
  kanvas.setAttribute(
    'aria-label',
    'Lambang Departemen Teknik Geomatika dalam bentuk tiga dimensi: ' +
      'bola bumi biru bergaris lintang dan bujur, dilingkari busur ' +
      'oranye. Bisa diputar dengan menyeret atau dengan tombol panah.',
  );

  kanvas.addEventListener('keydown', (e) => {
    const langkah = 0.16;
    if (e.key === 'ArrowLeft') yawTarget -= langkah;
    else if (e.key === 'ArrowRight') yawTarget += langkah;
    else if (e.key === 'ArrowUp') pitchTarget = Math.max(pitchTarget - langkah, -0.55);
    else if (e.key === 'ArrowDown') pitchTarget = Math.min(pitchTarget + langkah, 0.55);
    else return;
    e.preventDefault();
    sentuh();
  });

  /* ---------------------------------------------------------------- */
  /* Gelung gambar                                                     */
  /* ---------------------------------------------------------------- */

  const MASUK = 1400; /* ms */
  let mulai = 0;
  let hidup = true;
  let jalan = true;
  let pinta = 0;

  function bingkai(waktu) {
    if (!hidup) return;
    pinta = requestAnimationFrame(bingkai);
    if (!jalan) return;
    if (!mulai) mulai = waktu;

    const lewat = waktu - mulai;

    for (const m of bagian) {
      const p = THREE.MathUtils.clamp(
        (lewat - m.userData.tunda * MASUK) / (MASUK * 0.55),
        0,
        1,
      );
      const e = mudah(p);
      m.scale.setScalar(0.6 + 0.4 * e);
      m.position.z = m.userData.z - (1 - e) * (0.45 + m.userData.lompat);
      m.visible = p > 0;
    }

    const masuk = THREE.MathUtils.clamp(lewat / MASUK, 0, 1);

    /* Bumi berputar pelan selama tidak disentuh. Arahnya ke timur,
       seperti bumi sungguhan dilihat dari atas kutub utara. */
    if (!menyeret && waktu - diamSejak > 1600) {
      yawTarget += 0.0022;
      const angguk = Math.sin(waktu * 0.00022) * 0.09;
      pitchTarget += (angguk - pitchTarget) * 0.02;
    }

    yaw += (yawTarget - yaw) * 0.08;
    pitch += (pitchTarget - pitch) * 0.08;

    const buka = (1 - mudah(masuk)) * -0.8;

    lambang.rotation.y = yaw + buka;
    lambang.rotation.x = pitch;
    lambang.rotation.z = (1 - mudah(masuk)) * 0.14;

    kamera.lookAt(0, 0, 0);
    perender.render(adegan, kamera);
  }

  pinta = requestAnimationFrame(bingkai);

  return {
    jeda() {
      jalan = false;
    },
    lanjut() {
      jalan = true;
    },
    hancurkan() {
      hidup = false;
      cancelAnimationFrame(pinta);
      pengamatUkuran.disconnect();
      kanvas.removeEventListener('pointerdown', turun);
      kanvas.removeEventListener('pointermove', gerak);
      kanvas.removeEventListener('pointerup', naik);
      kanvas.removeEventListener('pointercancel', naik);
      buang.forEach((g) => g.dispose());
      adegan.environment?.dispose();
      perender.dispose();
    },
  };
}
