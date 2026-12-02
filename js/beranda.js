/**
 * Halaman depan Digital Twin FTSPK.
 *
 * Isinya: pita atas yang menempel saat digulir, geser paralaks pada foto,
 * penyingkapan isi saat masuk layar, angka yang dihitung naik sekali, dan
 * tiga model 3D — massa rektorat sebagai awan titik di hero, lambang ITS
 * dan lambang Teknik Geomatika di bagian bawah.
 *
 * Soal prefers-reduced-motion: gerakannya sengaja tidak dimatikan dari
 * sini. Windows mengirim sinyal itu begitu "Show animations" dipadamkan,
 * dan halaman ini tetap harus hidup di laptop tersebut. Yang dikurangi
 * hanya jarak dan lamanya, dan itu diurus css/beranda.css. Dua hal yang
 * benar-benar diputuskan di sini: paralaks, yang terikat gulir dan tidak
 * punya "versi pendek", dan jumlah konteks WebGL di layar sempit.
 */

import { buatLogo } from './logo3d.js';
import { buatLogoGeomatika } from './logo-geomatika.js';
import { buatAdegan } from './hero3d.js';

/* ------------------------------------------------- satu penanganan gulir -- */

/*
 * Pita lekat dan geser paralaks sama-sama bergantung pada posisi gulir,
 * jadi keduanya dihitung sekali per bingkai dari satu pendengar saja. Dua
 * pendengar scroll yang masing-masing membaca tata letak akan memaksa
 * peramban menghitung ulang dua kali.
 */

const pita = document.querySelector('#pita');

const hematGerak = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const berparalaks = hematGerak
  ? []
  : [...document.querySelectorAll('[data-parallax]')];

let menunggu = false;

function perbarui() {
  menunggu = false;
  const y = window.scrollY;
  const tinggiLayar = window.innerHeight;

  pita.classList.toggle('is-lekat', y > 24);

  for (const el of berparalaks) {
    const kotak = el.getBoundingClientRect();
    if (kotak.bottom < -120 || kotak.top > tinggiLayar + 120) continue;
    /* -0,5 waktu elemen di bawah layar, +0,5 waktu sudah di atasnya. */
    const bagian = (kotak.top + kotak.height / 2 - tinggiLayar / 2) / tinggiLayar;
    const jauh = Number(el.dataset.parallax) || 10;
    el.style.setProperty('--geser', `${(-bagian * jauh).toFixed(1)}px`);
  }
}

function mintaPerbarui() {
  if (menunggu) return;
  menunggu = true;
  requestAnimationFrame(perbarui);
}

perbarui();
window.addEventListener('scroll', mintaPerbarui, { passive: true });
window.addEventListener('resize', mintaPerbarui, { passive: true });

/* --------------------------------------------------------- penyingkapan -- */

/* Blok yang bersebelahan disingkap bertahap, bukan serempak. Tundanya
   dibatasi di lima: lebih dari itu, yang terakhir terasa tertinggal. */
const pengamatMuncul = new IntersectionObserver((entri) => {
  for (const e of entri) {
    if (!e.isIntersecting) continue;
    const el = e.target;
    const urut = [...el.parentElement.children].indexOf(el);
    el.style.setProperty('--tunda', `${Math.min(urut, 5) * 70}ms`);
    el.classList.add('is-muncul');
    pengamatMuncul.unobserve(el);
  }
}, { rootMargin: '0px 0px -10% 0px', threshold: 0.12 });

for (const el of document.querySelectorAll('[data-muncul]')) {
  pengamatMuncul.observe(el);
}

/* ------------------------------------------------------- angka dihitung -- */

const format = new Intl.NumberFormat('id-ID');

function hitungNaik(el, akhir) {
  const lama = hematGerak ? 450 : 1600;
  const awal = performance.now();

  function langkah(t) {
    const p = Math.min(1, (t - awal) / lama);
    const halus = 1 - Math.pow(1 - p, 4);
    el.textContent = format.format(Math.round(akhir * halus));
    if (p < 1) requestAnimationFrame(langkah);
  }
  requestAnimationFrame(langkah);
}

const pengamatAngka = new IntersectionObserver((entri) => {
  for (const e of entri) {
    if (!e.isIntersecting) continue;
    hitungNaik(e.target, Number(e.target.dataset.hitung));
    pengamatAngka.unobserve(e.target);
  }
}, { threshold: 0.6 });

for (const el of document.querySelectorAll('[data-hitung]')) {
  pengamatAngka.observe(el);
}

/* ------------------------------------------------------- penanda bagian -- */

const tautanNav = [...document.querySelectorAll('.pita__nav a')];
const bagian = tautanNav
  .map((a) => document.querySelector(a.getAttribute('href')))
  .filter(Boolean);

if (bagian.length) {
  const pengamatBagian = new IntersectionObserver((entri) => {
    for (const e of entri) {
      if (!e.isIntersecting) continue;
      for (const a of tautanNav) {
        a.classList.toggle('is-kini', a.getAttribute('href') === `#${e.target.id}`);
      }
    }
  }, { rootMargin: '-45% 0px -50% 0px' });

  for (const s of bagian) pengamatBagian.observe(s);
}

/* ------------------------------------------------------------- model 3D -- */

/**
 * Hentikan gelung gambar begitu kanvasnya keluar layar. Tiga konteks
 * WebGL di satu halaman tidak perlu sama-sama menggambar terus-menerus,
 * dan ketiganya memang tidak pernah terlihat bersamaan.
 */
function jedaSaatLuarLayar(kanvas, adegan) {
  if (!adegan?.jeda) return;
  const pengamat = new IntersectionObserver((entri) => {
    for (const e of entri) {
      if (e.isIntersecting) adegan.lanjut();
      else adegan.jeda();
    }
  }, { rootMargin: '140px' });
  pengamat.observe(kanvas);
}

/** Pasang keterangan pengganti kalau WebGL tidak bisa dipakai. */
function tandaiGagal(kanvas, gagal, tombol = []) {
  if (kanvas) kanvas.hidden = true;
  if (gagal) gagal.hidden = false;
  for (const b of tombol) b.disabled = true;
}

/* -- awan titik rektorat di hero ---------------------------------------- */

/*
 * Ini satu-satunya model yang dinyalakan di layar sempit. Ia hero-nya,
 * dan awan titik justru bagian paling murah dari tiga ragam itu: tidak
 * ada bahan, tidak ada cahaya yang dihitung ulang, cuma titik.
 */
const kanvasMassa = document.querySelector('#hero-3d');
const tombolRagam = [...document.querySelectorAll('.ragam button')];

const massa = kanvasMassa ? buatAdegan(kanvasMassa, { ragamAwal: 'titik' }) : null;

if (kanvasMassa && !massa) {
  tandaiGagal(kanvasMassa, document.querySelector('#panggung-gagal'), tombolRagam);
} else if (massa) {
  jedaSaatLuarLayar(kanvasMassa, massa);

  for (const b of tombolRagam) {
    b.addEventListener('click', () => {
      for (const lain of tombolRagam) {
        lain.setAttribute('aria-pressed', String(lain === b));
      }
      massa.setRagam(b.dataset.ragam);
    });
  }
}

/* -- dua lambang di bawah ------------------------------------------------ */

/*
 * Di layar sempit kedua lambang diganti gambar datarnya yang sudah ada di
 * kaki halaman: tiga konteks WebGL sekaligus terlalu berat untuk ponsel,
 * dan keterangan di bawahnya sudah menjelaskan apa yang dilihat.
 */
const layarSempit = window.matchMedia('(max-width: 760px)').matches;

/** Nyalakan satu lambang begitu hampir masuk layar. */
function pasangLambang(selKanvas, selGagal, buat) {
  const kanvas = document.querySelector(selKanvas);
  if (!kanvas) return;

  if (layarSempit) {
    kanvas.closest('figure')?.setAttribute('hidden', '');
    return;
  }

  const pemicu = new IntersectionObserver((entri) => {
    for (const e of entri) {
      if (!e.isIntersecting) continue;
      pemicu.disconnect();

      const adegan = buat(kanvas);
      if (!adegan) {
        tandaiGagal(kanvas, document.querySelector(selGagal));
        return;
      }
      jedaSaatLuarLayar(kanvas, adegan);
    }
  }, { rootMargin: '300px' });

  pemicu.observe(kanvas);
}

pasangLambang('#logo-3d', '#logo-gagal', buatLogo);
pasangLambang('#geomatika-3d', '#geomatika-gagal', buatLogoGeomatika);
