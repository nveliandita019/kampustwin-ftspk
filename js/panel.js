/**
 * Semua wiring DOM panel kontrol. Modul ini tidak tahu apa-apa soal
 * MapLibre atau splat -- ia hanya memanggil handler yang dikirim main.js
 * dan menyediakan fungsi untuk memperbarui tampilan.
 */

import { LAYERS } from './config.js';

const $ = (sel) => document.querySelector(sel);

/* Pencacah waktu penanda muat; satu saja, dibersihkan di setLoading. */
let jamMuat = null;

export function initPanel(handlers = {}) {
  pasangAkordeon();
  pasangLipat();

  pasangSegmented('#seg-mode', 'mode', (v) => handlers.onMode?.(v));
  pasangSegmented('#seg-basemap', 'basemap', (v) => handlers.onBasemap?.(v));

  const barisLayer = bangunDaftarLayer((id, aktif) => handlers.onLayer?.(id, aktif));
  pasangOpasitas((v) => handlers.onOpacity?.(v));
  const banjir = pasangBanjir(handlers);
  const api = pasangApi(handlers);

  $('#gedung-sorot')?.addEventListener('click', () => handlers.onSorotGedung?.());
  $('#gedung-info')?.addEventListener('click', () => handlers.onInfoGedung?.());

  const nomor = $('#nomor-nyala');
  nomor?.addEventListener('change', () => handlers.onNomor?.(nomor.checked));

  return {
    ...banjir,
    ...api,
    setStatus(teks, keadaan = 'siap') {
      const el = $('#status');
      el.dataset.state = keadaan;
      el.querySelector('span').textContent = teks;
    },

    /*
     * Penanda muat.
     *
     * Waktu yang berjalan ikut ditampilkan karena loadSplat() tidak
     * melaporkan kemajuan sama sekali -- tidak ada persentase jujur
     * yang bisa ditampilkan, tapi "sudah 6 detik" tetap memberi tahu
     * pengguna bahwa sesuatu masih bergerak dan belum menggantung.
     *
     * Pencacahnya dimatikan rapi setiap kali penanda ditutup. Tanpa
     * itu, memuat ulang splat berkali-kali akan meninggalkan satu
     * setInterval hidup untuk tiap pemuatan.
     */
    setLoading(tampil, teks = 'Memuat splat', detail = '') {
      $('#loading').hidden = !tampil;
      clearInterval(jamMuat);
      jamMuat = null;

      if (!tampil) return;

      $('#loading-text').textContent = teks;
      $('#loading-detail').textContent = detail;

      const mulai = performance.now();
      const cap = $('#loading-waktu');
      const tulis = () => {
        cap.textContent = `${((performance.now() - mulai) / 1000).toFixed(1)} s`;
      };
      tulis();
      jamMuat = setInterval(tulis, 100);
    },

    setInfoSplat(teks) {
      $('#info-splat').textContent = teks;
    },

    setCatatanMode(teks) {
      $('#mode-note').textContent = teks;
    },

    /** Matikan slider opasitas kalau plugin tidak mengizinkannya. */
    matikanOpasitas(alasan) {
      const s = $('#splat-opacity');
      s.disabled = true;
      s.title = alasan;
      $('#splat-opacity-out').textContent = 'n/a';
    },

    /** 'siap' | 'galat' | 'memuat' untuk satu baris layer. */
    setStatusLayer(id, keadaan, catatan) {
      const b = barisLayer.get(id);
      if (!b) return;
      b.input.disabled = keadaan === 'galat';
      if (keadaan === 'galat') {
        b.input.checked = false;
        b.small.textContent = catatan || 'tidak tersedia di GeoServer';
      } else if (catatan) {
        b.small.textContent = catatan;
      }
    },

    setModeAktif(mode) {
      terapkanSegmented('#seg-mode', 'mode', mode);
    },

    /** Matikan satu tingkat detail kalau datanya tidak ada. */
    setModeTersedia(mode, ada, alasan) {
      const btn = $(`#seg-mode [data-mode="${mode}"]`);
      if (!btn) return;
      btn.disabled = !ada;
      if (!ada) btn.title = alasan || 'data belum tersedia';
    },

    /**
     * Isi bagian "Gedung".
     * @param {object|null} g properti gedung, atau null kalau tidak ada
     *        yang terpilih.
     */
    setGedung(g) {
      $('#gedung-kosong').hidden = Boolean(g);
      $('#gedung-isi').hidden = !g;

      const sakelarApi = $('#api-nyala');
      sakelarApi.disabled = !g;
      $('#api-sub').textContent = g
        ? `nyalakan di ${g.nama}`
        : 'pilih gedung dulu';
      if (!g) sakelarApi.checked = false;

      if (!g) return;
      $('#gedung-nama').textContent = g.nama;
      $('#gedung-tinggi').textContent = `${angka(g.tinggi)} m`;
      $('#gedung-tanah').textContent = `${angka(g.tanah)} m`;
      $('#gedung-atap').textContent = `${angka(g.atap)} m`;
    },

    /** Baris keterangan genangan di gedung terpilih. */
    setBanjirGedung(teks) {
      const el = $('#gedung-banjir');
      if (el) el.textContent = teks;
    },

    /** Ringkasan sekampus: berapa gedung yang tergenang. */
    setRingkasBanjir(teks) {
      const el = $('#banjir-ringkas');
      if (el) el.textContent = teks;
    },
  };
}

/* Angka Indonesia: koma desimal, tanpa pemisah ribuan yang mengganggu
   di angka sekecil ini. */
function angka(v, desimal = 1) {
  return Number(v).toLocaleString('id-ID', {
    minimumFractionDigits: desimal,
    maximumFractionDigits: desimal,
  });
}

/* --------------------------------------------------------------- banjir -- */

function pasangBanjir(handlers) {
  const sakelar = $('#banjir-nyala');
  const atur = $('#banjir-atur');
  const geser = $('#banjir-tinggi');
  const out = $('#banjir-tinggi-out');

  const tulis = () => { out.textContent = `${angka(geser.value, 2)} m`; };
  tulis();

  sakelar.addEventListener('change', () => {
    atur.hidden = !sakelar.checked;
    handlers.onBanjir?.(sakelar.checked, Number(geser.value));
  });

  /* `input`, bukan `change`: airnya ikut bergerak selama slider masih
     ditarik, bukan baru melompat waktu dilepas. */
  geser.addEventListener('input', () => {
    tulis();
    handlers.onTinggiBanjir?.(Number(geser.value));
  });

  return {
    setBanjirTersedia(ada, alasan) {
      sakelar.disabled = !ada;
      if (!ada) {
        sakelar.checked = false;
        atur.hidden = true;
        $('#banjir-sub').textContent = alasan || 'data DTM belum ada';
      }
    },
  };
}

/* ------------------------------------------------------------------ api -- */

function pasangApi(handlers) {
  const sakelar = $('#api-nyala');
  sakelar.addEventListener('change', () => handlers.onApi?.(sakelar.checked));
  return {
    setApiAktif(nyala) {
      sakelar.checked = Boolean(nyala);
    },
  };
}

/* ------------------------------------------------------------- akordeon -- */

function pasangAkordeon() {
  for (const head of document.querySelectorAll('.sect__head')) {
    const sect = head.closest('.sect');
    head.setAttribute('aria-expanded', sect.dataset.open === 'true' ? 'true' : 'false');
    head.addEventListener('click', () => {
      const buka = sect.dataset.open !== 'true';
      sect.dataset.open = String(buka);
      head.setAttribute('aria-expanded', String(buka));
    });
  }
}

function pasangLipat() {
  const panel = $('#panel');
  const btn = $('#panel-collapse');

  /* Lebar panel diteruskan ke CSS supaya skala peta di kiri bawah bisa
     menghindar. Dibaca dari gaya terhitung, bukan ditulis ulang sebagai
     angka di sini -- kalau --panel-w atau --rail-w diubah di CSS, yang
     ini ikut tanpa disentuh. */
  const geser = (lipat) => {
    const gaya = getComputedStyle(document.documentElement);
    const lebar = gaya.getPropertyValue(lipat ? '--rail-w' : '--panel-w').trim();
    const jarak = gaya.getPropertyValue('--sp-5').trim() || '24px';
    document.documentElement.style.setProperty(
      '--panel-geser', `calc(${lebar} + ${jarak})`
    );
  };
  geser(false);

  btn.addEventListener('click', () => {
    const lipat = !panel.classList.contains('is-collapsed');
    panel.classList.toggle('is-collapsed', lipat);
    btn.setAttribute('aria-expanded', String(!lipat));
    btn.title = lipat ? 'Buka panel' : 'Lipat panel';
    geser(lipat);
  });
}

/* ------------------------------------------------------------ segmented -- */

function pasangSegmented(sel, attr, onPilih) {
  const grup = $(sel);
  if (!grup) return;
  grup.addEventListener('click', (e) => {
    const btn = e.target.closest(`[data-${attr}]`);
    if (!btn || btn.getAttribute('aria-pressed') === 'true') return;
    terapkanSegmented(sel, attr, btn.dataset[attr]);
    onPilih(btn.dataset[attr]);
  });
}

function terapkanSegmented(sel, attr, nilai) {
  const grup = $(sel);
  if (!grup) return;
  for (const b of grup.querySelectorAll(`[data-${attr}]`)) {
    b.setAttribute('aria-pressed', String(b.dataset[attr] === nilai));
  }
}

/* ---------------------------------------------------------- daftar layer -- */

function bangunDaftarLayer(onToggle) {
  const wadah = $('#layer-list');
  const peta = new Map();

  for (const d of LAYERS) {
    const row = document.createElement('div');
    row.className = 'row';

    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.background = d.warna || 'var(--text-2)';

    const label = document.createElement('span');
    label.className = 'row__label';
    const nama = document.createElement('span');
    nama.textContent = d.nama;
    const small = document.createElement('small');
    small.textContent = d.catatan || d.typeName;
    label.append(nama, small);

    const sw = document.createElement('label');
    sw.className = 'switch';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = Boolean(d.aktif);
    input.setAttribute('aria-label', d.nama);
    const track = document.createElement('span');
    track.className = 'switch__track';
    sw.append(input, track);

    input.addEventListener('change', () => onToggle(d.id, input.checked));

    row.append(swatch, label, sw);
    wadah.append(row);
    peta.set(d.id, { row, input, small });
  }

  return peta;
}

/* -------------------------------------------------------------- opasitas -- */

function pasangOpasitas(onUbah) {
  const s = $('#splat-opacity');
  const out = $('#splat-opacity-out');
  s.addEventListener('input', () => {
    out.textContent = `${s.value}%`;
    onUbah(Number(s.value) / 100);
  });
}
