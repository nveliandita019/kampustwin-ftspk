# Sumber gambar

Dua asal, dua aturan pakai. Keduanya wajib tetap disebut di kaki
`index.html`.

## Laman resmi ITS

Foto-foto berikut diambil dari situs resmi departemen di lingkungan
FT-SPK ITS. Hak ciptanya ada pada ITS. Dipakai di sini untuk tugas
kuliah tentang fakultas itu sendiri — **bukan untuk publikasi umum**.
Sebelum halaman ini dipasang di luar kampus, ganti berkasnya dengan foto
kelompok sendiri, atau minta izin ke humas departemen yang bersangkutan.

| Berkas | Objek | Sumber |
| --- | --- | --- |
| `total-station.jpg` | Total station di halaman Teknik Geomatika | https://www.its.ac.id/tgeomatika/ |
| `lab-beton-sipil.jpg` | Uji lentur balok beton, Teknik Sipil | https://www.its.ac.id/tsipil/ |
| `pameran-arsitektur.jpg` | Pameran tugas akhir Arsitektur | https://www.its.ac.id/arsitektur/ |
| `halaman-kampus.jpg` | Halaman dalam gedung departemen | https://www.its.ac.id/tgeomatika/fasilitas/ |
| `gedung-pwk.jpg` | Gedung Perencanaan Wilayah dan Kota | https://www.its.ac.id/pwk/ |
| `laboratorium.jpg` | Laboratorium Teknik Lingkungan | https://www.its.ac.id/tlingkungan/ |
| `lapangan-geofisika.jpg` | Kerja lapangan Teknik Geofisika | https://www.its.ac.id/tgeofisika/ |

Yang dipilih sengaja cuma foto alat, ruang, gedung, dan orang yang tidak
terlihat wajahnya. Foto rapat, foto bersama, dan potret dilewati supaya
tidak ada wajah orang yang terpampang tanpa izinnya.

`lab-beton-sipil.jpg` **sudah dipotong** dari aslinya yang 3840x2160:
pojok kiri atasnya memuat wajah, dan pita teks "Flexure Test of Concrete
Beam" terbakar di tepi bawah. Yang tersisa cuma punggung, helm, dan
alat. Kalau suatu saat diganti dengan berkas aslinya, potongan itu harus
diulang.

## Wikimedia Commons

Lisensi Creative Commons Attribution-ShareAlike. Nama pemotret wajib ikut
ditampilkan.

| Berkas | Objek | Pemotret | Lisensi | Halaman berkas |
| --- | --- | --- | --- | --- |
| `perpustakaan.jpg` | Perpustakaan ITS pada malam hari | Itsmis | CC BY-SA 4.0 | https://commons.wikimedia.org/wiki/File:ITS_Library.jpg |
| `gedung-contoh.jpg` | Salinan `gedung-pwk.jpg` | — | ikut berkas asalnya | lihat baris `gedung-pwk.jpg` |
| `lab-lingkungan.jpg` | Salinan `laboratorium.jpg` | — | ikut berkas asalnya | lihat baris `laboratorium.jpg` |
| `survei-gedung.jpg` | Salinan `total-station.jpg` | — | ikut berkas asalnya | lihat baris `total-station.jpg` |

Berkasnya sudah diperkecil dari aslinya supaya halaman depan ringan.

## Cara menggantinya

Semua foto halaman depan sekarang ada di satu folder sendiri,
`gambar/beranda/`, satu berkas per slot. Berkas-berkas di `gambar/`
adalah sumbernya; yang di `gambar/beranda/` salinan yang benar-benar
tampil.

Cara tercepat tidak perlu perintah apa pun: timpa berkasnya di
`gambar/beranda/` dengan nama yang sama, lalu muat ulang halaman.
Fotonya tidak dipasang lewat `<img src>` melainkan lewat variabel CSS
di `css/foto.css`, dan di templat ini foto adalah `background-image`,
jadi tidak ada atribut `width`/`height` yang bisa jadi bohong kalau
nisbahnya berubah.

Kalau ekstensinya berbeda, atau Anda ingin yang lama diarsipkan
otomatis:

```powershell
ganti-foto.bat
```

Tanpa argumen ia menampilkan kedua puluh slot beserta berkas dan
ukuran yang sedang dipakai. Dengan `ganti-foto.bat <slot> <berkas>` ia
mengarsipkan yang lama ke `gambar/beranda/arsip/`, menyalin yang baru,
dan memperbarui satu baris di `css/foto.css`. `index.html` tidak pernah
disentuhnya. Penjelasan lengkapnya di `tools/README.md`.

Yang tetap harus dikerjakan sendiri sesudahnya: tabel di berkas ini,
dan -- untuk foto Wikimedia -- baris kredit di kaki `index.html`.

## Slot mana memakai berkas apa

Kedua puluh slot sudah terisi foto sementara, supaya halaman dapat
dinilai utuh. Semuanya salinan dari berkas di `gambar/`, dan memang
untuk diganti. Tiap kotak foto di halaman memuat nama berkasnya di
pojok, jadi Anda tahu persis mana yang harus ditimpa.

| Slot | Berkas di `gambar/beranda/` | Asalnya |
| --- | --- | --- |
| `hero` | `hero.jpg` | `halaman-kampus.jpg` |
| `menu` | `menu.jpg` | `halaman-kampus.jpg` |
| `tentang` | `tentang.jpg` | `perpustakaan.jpg` |
| `fitur-banjir` | `fitur-banjir.jpg` | `gedung-contoh.jpg` |
| `fitur-kebakaran` | `fitur-kebakaran.jpg` | `lab-lingkungan.jpg` |
| `fitur-angin` | `fitur-angin.jpg` | `halaman-kampus.jpg` |
| `fitur-cuaca` | `fitur-cuaca.jpg` | `gedung-pwk.jpg` |
| `fitur-gedung` | `fitur-gedung.jpg` | `survei-gedung.jpg` |
| `dep-sipil` | `dep-sipil.jpg` | `lab-beton-sipil.jpg` |
| `dep-arsitektur` | `dep-arsitektur.jpg` | `pameran-arsitektur.jpg` |
| `dep-lingkungan` | `dep-lingkungan.jpg` | `laboratorium.jpg` |
| `dep-pwk` | `dep-pwk.jpg` | `gedung-pwk.jpg` |
| `dep-geomatika` | `dep-geomatika.jpg` | `total-station.jpg` |
| `dep-geofisika` | `dep-geofisika.jpg` | `lapangan-geofisika.jpg` |
| `detail` | `detail.jpg` | `laboratorium.jpg` |
| `detail-lebar` | `detail-lebar.jpg` | `halaman-kampus.jpg` |
| `model-lod1` | `model-lod1.jpg` | `gedung-contoh.jpg` |
| `model-lod2` | `model-lod2.jpg` | `gedung-pwk.jpg` |
| `model-splat` | `model-splat.jpg` | `survei-gedung.jpg` |
| `akses` | `akses.jpg` | `halaman-kampus.jpg` |

Beberapa slot kebetulan berasal dari berkas yang sama, tapi tiap slot
tetap memegang salinannya sendiri. Jadi mengganti satu slot tidak pernah
diam-diam mengganti slot lain.

Kalau semua foto sudah Anda ganti dan tanda nama berkas di pojok tidak
diperlukan lagi, tambahkan `data-tanpa-label` pada `<body>` di
`index.html`. Satu kata, tidak perlu menyentuh CSS.

## Kewajiban kredit yang sedang berlaku

`perpustakaan.jpg` dipakai sebagai slot `tentang` di bagian "Apa itu
digital twin?". Fotonya malam hari, dan di templat ini bagian itu
memang bagian berkabut yang gelap, jadi cocok.

Karena ia tampil, lisensi CC BY-SA 4.0-nya berlaku penuh: nama Itsmis
**wajib** tertulis di halaman. Sekarang ada di baris kredit pada kaki
`index.html`, bersama tautan lisensi dan halaman berkasnya di Wikimedia
Commons.

**Kalau slot `tentang` diganti dengan foto lain, baris kredit itu ikut
diganti atau dihapus.** Komentar di atasnya di `index.html` mengatakan
hal yang sama, supaya tidak terlewat.

Slot `akses` sempat memakai berkas yang sama, lalu diganti ke
`halaman-kampus.jpg`: foto perpustakaan yang gelap membuat nama-nama
penyusun di atasnya nyaris tak terbaca. Tabir bagian itu juga sudah
dinaikkan dari .5 ke .78 supaya aman untuk foto seterang maupun segelap
apa pun.

## Logo

`LOGO/` memuat dua berkas asli dari Anda, `Logo-its-biru-transparan.png`
dan `Logo kelompok 1.png`. Keduanya tidak dipakai langsung: yang tampil
di halaman adalah `LOGO/its.png` (420 px, 70 KB) dan
`LOGO/geomatika.png` (240 px, 32 KB), salinan yang sudah diperkecil.
Yang asli 267 KB untuk ditampilkan selebar 180 px -- tujuh kali lebih
berat daripada perlunya, dan ikut diunduh setiap orang yang membuka
halaman.

Warna palet halaman diambil dari kedua berkas itu: `#0067AA` dari logo
ITS, `#EE5505` dari logo Geomatika. Keduanya dibaca langsung dari
pikselnya, bukan dikira-kira.

Kalau Anda mengganti logonya, perkecil juga salinannya, atau ubah
`index.html` supaya menunjuk berkas yang baru.

Perhatikan hurufnya: folder itu bernama `LOGO`, huruf besar semua, dan
itulah yang ditulis di `index.html`. Di Windows huruf besar-kecil tidak
dibedakan, jadi `logo/its.png` pun jalan di XAMPP -- tapi server Linux
membedakannya, dan di sana jalur yang salah huruf akan 404. Kalau Anda
mengganti nama foldernya jadi huruf kecil, ganti juga ketiga jalur di
`index.html`.
