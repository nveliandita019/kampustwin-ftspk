/**
 * Peralihan antarhalaman.
 *
 * Dipakai index.html dan peta.html. Tugasnya cuma satu: menutup layar
 * dengan bidang Parchment sebelum pindah halaman, supaya perpindahan
 * tidak berupa kedipan putih mentah.
 *
 * Penyingkapan waktu halaman dimuat BUKAN urusan berkas ini — itu animasi
 * CSS murni di css/transisi.css, supaya halaman tidak pernah tertinggal
 * tertutup kalau JavaScript gagal. Alasan lengkapnya ada di sana.
 *
 * Berkas ini tidak mengimpor apa pun, termasuk GSAP. Sengaja: ia harus
 * tetap bekerja walau peta atau beranda gagal memuat modulnya.
 */

const layar = document.querySelector('.layar-transisi');
const hematGerak = window.matchMedia('(prefers-reduced-motion: reduce)');

/*
 * Kembali lewat tombol Back mengambil halaman dari cache peramban apa
 * adanya — termasuk kelas .is-menutup yang terpasang sesaat sebelum
 * pindah. Tanpa baris ini, halaman yang dibuka dengan Back muncul
 * tertutup rapat.
 */
window.addEventListener('pageshow', () => {
  layar?.classList.remove('is-menutup');
});

/** Lamanya transisi dibaca dari CSS, tidak ditulis ulang di sini. */
function lamaTransisi() {
  if (!layar) return 0;
  const nilai = getComputedStyle(layar).transitionDuration.split(',')[0].trim();
  const detik = nilai.endsWith('ms')
    ? parseFloat(nilai) / 1000
    : parseFloat(nilai);
  return Number.isFinite(detik) ? detik * 1000 : 0;
}

/** Tautan yang pantas diberi peralihan: halaman lain di situs ini. */
function tautanDalam(a) {
  if (!a) return false;
  if (a.target === '_blank' || a.hasAttribute('download')) return false;
  if (a.origin !== window.location.origin) return false;
  if (!a.pathname.endsWith('.html')) return false;
  /* Tautan ke halaman yang sedang dibuka bukan perpindahan. */
  return a.pathname !== window.location.pathname;
}

document.addEventListener('click', (e) => {
  if (!layar || hematGerak.matches) return;

  /* Klik kanan, klik tengah, dan klik dengan Ctrl/Cmd/Shift membuka tab
     baru atau menu. Halaman ini tidak boleh ikut menutup. */
  if (e.defaultPrevented || e.button !== 0) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

  const a = e.target.closest('a[href]');
  if (!tautanDalam(a)) return;

  e.preventDefault();
  layar.classList.add('is-menutup');

  const tujuan = a.href;
  let sudahPindah = false;

  const pindah = () => {
    if (sudahPindah) return;
    sudahPindah = true;
    window.location.href = tujuan;
  };

  /*
   * Dua pemicu, dan yang pertama tiba yang menang. transitionend adalah
   * yang benar, tapi ia tidak pernah tiba kalau tabnya disembunyikan di
   * tengah transisi — dan pengguna yang kembali akan menemukan halaman
   * tertutup tanpa pernah pindah. Penghitung waktu menutup celah itu.
   */
  layar.addEventListener('transitionend', pindah, { once: true });
  setTimeout(pindah, lamaTransisi() + 120);
});
