/**
 * Ganti foto halaman depan.
 *
 *   node tools/ganti-foto.mjs                        lihat daftar slot
 *   node tools/ganti-foto.mjs <slot> <berkas-baru>   ganti satu slot
 *
 * Di Windows ada pembungkusnya di akar proyek: ganti-foto.bat
 *
 * ---------------------------------------------------------------------------
 * CARA PALING MUDAH SEBENARNYA TIDAK BUTUH PERINTAH INI
 *
 * Semua foto halaman depan ada di satu folder: gambar/beranda/. Tiap slot
 * punya satu berkas dengan nama tetap. Kalau foto baru Anda berjenis sama
 * dengan yang lama (sama-sama .jpg), cukup timpa berkasnya di folder itu
 * lalu muat ulang halaman. Tidak ada kode yang perlu diubah.
 *
 * Perintah ini untuk dua hal yang tidak bisa diselesaikan dengan menimpa:
 *
 *   1. Jenis berkasnya berbeda — foto baru Anda .png atau .webp, sedangkan
 *      slotnya terdaftar .jpg. Alamat di css/foto.css harus ikut berubah,
 *      dan itu yang dikerjakan perintah ini.
 *
 *   2. Anda ingin yang lama tersimpan. Berkas lama tidak dihapus, melainkan
 *      dipindahkan ke gambar/beranda/arsip/ dengan cap waktu, jadi
 *      penggantian apa pun bisa dibatalkan dengan menyalinnya balik.
 *
 * ---------------------------------------------------------------------------
 * KENAPA LEWAT css/foto.css, BUKAN index.html
 *
 * Halaman ini memasang fotonya sebagai latar CSS (background-image), bukan
 * sebagai <img>. Jadi tidak ada atribut width/height yang perlu dijaga tetap
 * cocok, dan tidak ada alasan menulis ulang index.html setiap kali foto
 * diganti — satu berkas kecil berisi daftar alamat sudah cukup.
 *
 * Akibatnya index.html tidak pernah disentuh perintah ini. Satu-satunya
 * berkas yang berubah adalah css/foto.css, dan isinya mudah dibaca kalau
 * suatu saat perlu diperbaiki dengan tangan.
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const DI_SINI = path.dirname(fileURLToPath(import.meta.url));
const AKAR = path.resolve(DI_SINI, '..');
const FOLDER = path.join(AKAR, 'gambar', 'beranda');
const ARSIP = path.join(FOLDER, 'arsip');
const PETA = path.join(AKAR, 'css', 'foto.css');

const JENIS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

/*
 * Daftar slot. Urutannya mengikuti urutan munculnya di halaman, supaya
 * keluaran `ganti-foto.bat` tanpa argumen terbaca seperti menggulir
 * halamannya dari atas ke bawah.
 *
 * Nama slot di sini harus sama persis dengan nama variabel di css/foto.css,
 * dikurangi awalan "--foto-".
 */
const SLOT = [
  ['menu', 'Pita foto di menu layar penuh'],
  ['hero', 'Foto besar paling atas, di belakang judul'],
  ['tentang', 'Latar berkabut di bagian "Apa itu kembaran digital"'],
  ['dep-sipil', 'Galeri departemen — Teknik Sipil'],
  ['dep-arsitektur', 'Galeri departemen — Arsitektur'],
  ['dep-lingkungan', 'Galeri departemen — Teknik Lingkungan'],
  ['dep-pwk', 'Galeri departemen — Perencanaan Wilayah dan Kota'],
  ['dep-geomatika', 'Galeri departemen — Teknik Geomatika'],
  ['dep-geofisika', 'Galeri departemen — Teknik Geofisika'],
  ['fitur-banjir', 'Layar kemampuan 1 — Simulasi Banjir'],
  ['fitur-kebakaran', 'Layar kemampuan 2 — Simulasi Kebakaran'],
  ['fitur-angin', 'Layar kemampuan 3 — Kecepatan & Arah Angin'],
  ['fitur-cuaca', 'Layar kemampuan 4 — Ramalan Cuaca'],
  ['fitur-gedung', 'Layar kemampuan 5 — Informasi Tiap Gedung'],
  ['detail', 'Latar berkabut di bagian "Tingkat Detail Model"'],
  ['detail-lebar', 'Pita foto lebar setelah bagian tingkat detail'],
  ['model-lod1', 'Kartu model — LOD1'],
  ['model-lod2', 'Kartu model — LOD2'],
  ['model-splat', 'Kartu model — Gaussian Splatting'],
  ['akses', 'Latar bagian "Akses" di kaki halaman'],
];

const NAMA_SLOT = new Set(SLOT.map(([id]) => id));

/* ---------------------------------------------------- pembaca ukuran -- */

/**
 * Ukuran asli gambar, dibaca dari kepala berkasnya.
 * Mengembalikan { lebar, tinggi } atau null kalau formatnya tidak dikenal.
 *
 * Ukurannya tidak dipakai halaman ini — CSS yang mengatur tampilnya. Tapi
 * tetap dibaca untuk dua alasan: memastikan berkasnya memang gambar yang
 * utuh sebelum disalin, dan memberi peringatan kalau resolusinya terlalu
 * kecil untuk foto selebar layar.
 *
 * Hanya 64 KiB pertama yang dibaca; penanda ukuran ketiga format ini selalu
 * ada di awal berkas.
 */
function ukuranGambar(berkas) {
  const fd = fs.openSync(berkas, 'r');
  const buf = Buffer.alloc(Math.min(65536, fs.statSync(berkas).size));
  fs.readSync(fd, buf, 0, buf.length, 0);
  fs.closeSync(fd);

  /* -- PNG: delapan bita tanda tangan, lalu bongkah IHDR ---------------- */
  if (buf.length > 24 && buf.toString('ascii', 1, 4) === 'PNG') {
    return { lebar: buf.readUInt32BE(16), tinggi: buf.readUInt32BE(20) };
  }

  /* -- WebP: RIFF....WEBP, lalu salah satu dari tiga ragam bongkah ------ */
  if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF'
      && buf.toString('ascii', 8, 12) === 'WEBP') {
    const ragam = buf.toString('ascii', 12, 16);

    if (ragam === 'VP8X') {
      /* Lebar dan tinggi disimpan dikurangi satu, 24 bita little-endian. */
      return {
        lebar: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
        tinggi: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)),
      };
    }
    if (ragam === 'VP8 ') {
      return {
        lebar: buf.readUInt16LE(26) & 0x3fff,
        tinggi: buf.readUInt16LE(28) & 0x3fff,
      };
    }
    if (ragam === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return {
        lebar: 1 + (b & 0x3fff),
        tinggi: 1 + ((b >> 14) & 0x3fff),
      };
    }
    return null;
  }

  /* -- JPEG: dirunut segmen demi segmen sampai menemukan SOF ------------ */
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) { i += 1; continue; }

      const tanda = buf[i + 1];

      /* 0xC0-0xCF adalah SOF (awal bingkai) KECUALI tiga ini, yang
         kebetulan jatuh di rentang yang sama tapi bukan SOF. */
      const sof = tanda >= 0xc0 && tanda <= 0xcf
        && tanda !== 0xc4 && tanda !== 0xc8 && tanda !== 0xcc;

      if (sof) {
        return {
          tinggi: buf.readUInt16BE(i + 5),
          lebar: buf.readUInt16BE(i + 7),
        };
      }

      /* Segmen tanpa muatan: lewati dua bita saja. */
      if (tanda === 0xd8 || tanda === 0xd9 || (tanda >= 0xd0 && tanda <= 0xd7)) {
        i += 2;
        continue;
      }

      i += 2 + buf.readUInt16BE(i + 2);
    }
  }

  return null;
}

/* ------------------------------------------------------------ bantu -- */

function gagal(pesan) {
  console.error(`\nganti-foto: ${pesan}\n`);
  process.exit(1);
}

function kib(bita) {
  return `${Math.round(bita / 1024)} KB`;
}

function capWaktu() {
  /* 2026-12-06-2143 — urut kalau diurutkan sebagai teks. */
  return new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
}

function bacaPeta() {
  try {
    return fs.readFileSync(PETA, 'utf8');
  } catch (sebab) {
    gagal(`css/foto.css tidak bisa dibaca: ${sebab.message}`);
  }
}

/**
 * Berkas yang sedang dipakai sebuah slot, dibaca dari css/foto.css.
 * Mengembalikan nama berkasnya, atau null kalau slotnya masih kosong (none).
 */
function berkasSlot(isiPeta, id) {
  const pola = new RegExp(`--foto-${id}\\s*:\\s*([^;]+);`);
  const cocok = isiPeta.match(pola);

  if (!cocok) return undefined;        // slotnya tidak ada di berkas
  const nilai = cocok[1].trim();
  if (nilai === 'none') return null;   // ada, tapi belum berisi

  const berkas = nilai.match(/\/([^/'"]+)['"]?\s*\)/);
  return berkas ? berkas[1] : null;
}

/* ----------------------------------------------------------- daftar -- */

function daftar() {
  const isiPeta = bacaPeta();

  console.log('\nSlot foto halaman depan');
  console.log(`Semua berkasnya ada di: gambar/beranda/\n`);

  let kosong = 0;

  for (const [id, pakai] of SLOT) {
    const berkas = berkasSlot(isiPeta, id);

    let keadaan;
    if (berkas === undefined) {
      keadaan = 'TIDAK TERDAFTAR di css/foto.css';
    } else if (berkas === null) {
      kosong += 1;
      keadaan = `belum ada — taruh "${id}.jpg" di gambar/beranda/`;
    } else {
      const lengkap = path.join(FOLDER, berkas);
      if (!fs.existsSync(lengkap)) {
        keadaan = `${berkas} — TERDAFTAR TAPI BERKASNYA HILANG`;
      } else {
        const u = ukuranGambar(lengkap);
        const besar = kib(fs.statSync(lengkap).size);
        keadaan = u
          ? `${berkas} — ${u.lebar}x${u.tinggi}, ${besar}`
          : `${berkas} — ukuran tak terbaca, ${besar}`;
      }
    }

    console.log(`  ${id.padEnd(17)} ${keadaan}`);
    console.log(`  ${''.padEnd(17)} ${pakai}`);
    console.log('');
  }

  console.log('Dua cara mengganti foto:\n');
  console.log('  1. Timpa berkasnya langsung di gambar/beranda/ dengan nama yang');
  console.log('     sama, lalu muat ulang halaman. Paling cepat, tanpa perintah.\n');
  console.log('  2. Kalau jenis berkasnya berbeda (.png / .webp):\n');
  console.log('       ganti-foto.bat <slot> "C:\\jalan\\ke\\foto-baru.png"\n');

  if (kosong) {
    console.log(`Masih ada ${kosong} slot kosong. Halaman tetap tampil utuh —`);
    console.log('yang muncul gradien bawaan beserta nama berkas yang ditunggu.\n');
  }
}

/* ------------------------------------------------------------ ganti -- */

function ganti(id, asal) {
  if (!NAMA_SLOT.has(id)) {
    gagal(`slot "${id}" tidak ada. Jalankan tanpa argumen untuk melihat daftarnya.`);
  }
  if (!fs.existsSync(asal)) {
    gagal(`berkas "${asal}" tidak ditemukan.`);
  }

  const jenis = path.extname(asal).toLowerCase();
  if (!JENIS.has(jenis)) {
    gagal(`"${jenis}" bukan jenis gambar yang dipakai halaman ini. Yang bisa: ${[...JENIS].join(', ')}`);
  }

  const ukuran = ukuranGambar(asal);
  if (!ukuran) {
    gagal(`ukuran "${asal}" tidak terbaca. Berkasnya mungkin rusak atau bukan gambar.`);
  }
  if (ukuran.lebar < 1000) {
    console.warn(`\nPeringatan: lebarnya cuma ${ukuran.lebar}px. Beberapa slot di`);
    console.warn('halaman ini menampilkan foto selebar layar, jadi yang di bawah');
    console.warn('1000px bisa terlihat kabur di layar besar.\n');
  }

  let isiPeta = bacaPeta();
  const lama = berkasSlot(isiPeta, id);

  if (lama === undefined) {
    gagal(`css/foto.css tidak punya baris "--foto-${id}". Berkasnya mungkin sudah disunting dengan tangan.`);
  }

  /* -- arsipkan yang lama, jangan dihapus ------------------------------- */
  let diarsipkan = null;
  if (lama) {
    const berkasLama = path.join(FOLDER, lama);
    if (fs.existsSync(berkasLama)) {
      fs.mkdirSync(ARSIP, { recursive: true });
      const jenisLama = path.extname(lama);
      const namaArsip = `${path.basename(lama, jenisLama)}-${capWaktu()}${jenisLama}`;
      diarsipkan = path.join(ARSIP, namaArsip);
      fs.renameSync(berkasLama, diarsipkan);
    }
  }

  /* -- salin yang baru dengan nama slotnya ------------------------------ */
  fs.mkdirSync(FOLDER, { recursive: true });
  const namaTujuan = `${id}${jenis}`;
  const tujuan = path.join(FOLDER, namaTujuan);
  fs.copyFileSync(asal, tujuan);

  /* -- tulis ulang satu baris di css/foto.css --------------------------- */
  const pola = new RegExp(`(--foto-${id}\\s*:\\s*)[^;]+;`);
  isiPeta = isiPeta.replace(pola, `$1url('gambar/beranda/${namaTujuan}');`);
  fs.writeFileSync(PETA, isiPeta);

  console.log(`\nSlot "${id}" diganti.\n`);
  console.log(`  berkas baru   gambar/beranda/${namaTujuan}  (${ukuran.lebar}x${ukuran.tinggi}, ${kib(fs.statSync(tujuan).size)})`);
  if (diarsipkan) {
    console.log(`  yang lama     gambar/beranda/arsip/${path.basename(diarsipkan)}`);
  }
  console.log('  css/foto.css  alamat slotnya diperbarui');
  console.log('  index.html    tidak disentuh\n');
  console.log('Muat ulang halamannya di peramban untuk melihat hasilnya.');
  console.log('Kalau fotonya belum berubah, muat ulang sambil menahan Shift');
  console.log('supaya peramban tidak memakai salinan lamanya.\n');
  console.log('Satu hal yang masih perlu dikerjakan sendiri: tulis asal dan');
  console.log('lisensi fotonya di gambar/SUMBER.md. Kalau dari Wikimedia, nama');
  console.log('pemotretnya wajib ikut.\n');
}

/* ------------------------------------------------------------- jalan -- */

const argumen = process.argv.slice(2).filter((a) => a !== '--daftar');

if (argumen.length === 0) {
  daftar();
} else if (argumen.length === 2) {
  ganti(argumen[0], path.resolve(argumen[1]));
} else {
  gagal('argumennya dua: <slot> <berkas-baru>. Tanpa argumen untuk melihat daftar.');
}
