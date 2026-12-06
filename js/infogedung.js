/**
 * Semua penanda DOM yang melayang di atas peta: nomor tiap gedung,
 * tombol (i) di atas gedung terpilih, dan pop-up keterangannya.
 *
 * KENAPA DOM, BUKAN LAYER MAPLIBRE
 * --------------------------------
 * Dua alasan, dan keduanya terukur.
 *
 * Yang pertama: ketinggian. Marker MapLibre dan layer symbol sama-sama
 * hanya menerima bujur-lintang dan selalu menempel di permukaan tanah.
 * Begitu kamera dimiringkan -- dan halaman ini memang dibuka dengan
 * pitch 55 derajat -- penandanya duduk di kaki gedung, bukan di atasnya,
 * dan pada gedung setinggi 35 m jaraknya ratusan piksel dari tempat yang
 * dimaksud.
 *
 * Yang kedua, dan ini yang menentukan: di mode splat, layer MapLibre
 * apa pun tidak terlihat. Pluginnya menggambar splat pada event
 * `render`, yaitu sesudah SELURUH layer peta selesai -- jadi nomor
 * gedung yang digambar sebagai layer symbol memang tergambar, lalu
 * langsung tertimpa gaussian. Dicoba lebih dulu sebagai layer symbol,
 * dan di mode splat nomornya hilang tanpa sisa. Elemen DOM di atas
 * kanvas tidak bisa tertimpa apa pun yang digambar di dalam kanvas.
 *
 * Harganya: penempatan dan penghindaran tabrakan jadi urusan sendiri.
 * Itu yang dikerjakan _letakkanNomor() di bawah.
 *
 * Posisinya diperbarui pada event `render`, bukan `move`. `move` tidak
 * dipancarkan waktu kamera bergerak karena easeTo atau karena splat
 * memanggil triggerRepaint, jadi penandanya akan tertinggal di tempat
 * lama selama animasi kamera berjalan.
 *
 * KETERANGAN YANG DIISI TANGAN
 * ----------------------------
 * Dari data/gedung-info.json, dibaca js/buildings.js. Gedung yang belum
 * diisi tetap membuka pop-up: yang tampil keterangan hasil ukur
 * (tinggi, elevasi tanah, elevasi atap) ditambah satu baris yang
 * menyebut nomor gedungnya dan berkas mana yang perlu disunting. Itu
 * yang membuat 63 gedung tanpa nama tetap bisa dikerjakan satu per
 * satu: klik gedungnya, baca nomornya, isi nomor itu di berkasnya.
 */

const KOSONG = '—';

/* Jarak minimum antarnomor di layar, piksel. Di bawah ini yang satu
   disembunyikan. 63 gedung di kampus seluas 500 m berarti pada zoom
   rendah nomornya pasti bertumpuk, dan tumpukan angka jauh lebih buruk
   daripada sebagian angka yang hilang. */
const JARAK_NOMOR = 30;

export class InfoGedung {
  /**
   * @param {maplibregl.Map} map
   * @param {import('./lod2.js').Lod2} lod2
   * @param {import('./buildings.js').Buildings} buildings
   */
  constructor(map, lod2, buildings) {
    this.map = map;
    this.lod2 = lod2;
    this.buildings = buildings;

    this.id = null;
    this._terbuka = false;
    this._nomorTampil = true;
    this._nomor = new Map();   // id -> elemen span

    this.penanda = document.getElementById('penanda-info');
    this.popup = document.getElementById('popup-gedung');
    this.lapisan = document.getElementById('penanda-lapisan');

    this._pasang();
  }

  _pasang() {
    this.penanda?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.buka();
    });

    this.popup?.querySelector('#popup-tutup')
      ?.addEventListener('click', () => this.tutup());
    this.popup?.querySelector('[data-tirai]')
      ?.addEventListener('click', () => this.tutup());

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this._terbuka) this.tutup();
    });

    this.map.on('render', () => this._letakkanSemua());
  }

  /* ----------------------------------------------------- nomor gedung -- */

  /**
   * Buat satu span per gedung. Dipanggil main.js sesudah buildings dan
   * lod2 siap, karena sebelum itu belum ada daftar gedungnya.
   */
  siapkanNomor() {
    if (!this.lapisan) return;
    /* Hanya span nomor yang dibuang, bukan seluruh isi wadah: tombol (i)
       juga tinggal di dalamnya. */
    for (const el of this._nomor.values()) el.remove();
    this._nomor.clear();

    for (const id of this.buildings.indeks?.keys() || []) {
      const el = document.createElement('span');
      el.className = 'nomor-gedung';
      el.textContent = String(id);
      /* Tidak bisa diklik: kliknya milik kanvas di belakangnya, yang
         menjalankan uji kena terhadap kotak 3D. Nomor yang menangkap
         klik justru akan menghalangi gedung yang ditunjuknya sendiri. */
      el.setAttribute('aria-hidden', 'true');
      this.lapisan.append(el);
      this._nomor.set(id, el);
    }
    this.setNomor(this._nomorTampil);
  }

  setNomor(tampil) {
    this._nomorTampil = Boolean(tampil);
    /* Kelas, bukan `hidden` pada wadahnya: wadah yang disembunyikan ikut
       menyembunyikan tombol (i) yang tinggal di dalamnya. */
    this.lapisan?.classList.toggle('is-tanpa-nomor', !this._nomorTampil);
    this.map.triggerRepaint();
  }

  _letakkanSemua() {
    if (this.id != null) this._letakkanPenanda();
    if (this._nomorTampil && this._nomor.size) this._letakkanNomor();
  }

  /**
   * Tempatkan semua nomor, lalu sembunyikan yang bertabrakan.
   *
   * Yang dekat kamera menang. Urutannya penting: tanpa itu, gedung di
   * latar belakang bisa menyingkirkan nomor gedung di depannya, dan
   * nomor yang tersisa justru menunjuk bangunan yang paling sulit
   * dikenali.
   */
  _letakkanNomor() {
    const titik = [];
    for (const [id, el] of this._nomor) {
      /* Gedung terpilih tidak dinomori: tombol (i) berdiri di tempat yang
         sama dan keduanya akan saling menutupi. Nomornya tetap terbaca,
         di kepala pop-up. */
      const t = id === this.id ? null : this.lod2?.proyeksiPuncak(id, 0.5);
      if (!t || !t.diLayar) {
        el.style.visibility = 'hidden';
        continue;
      }
      titik.push({ el, x: t.x, y: t.y, jauh: t.jarak });
    }

    titik.sort((a, b) => a.jauh - b.jauh);

    const dipakai = [];
    for (const t of titik) {
      const tabrakan = dipakai.some(
        (d) => Math.abs(d.x - t.x) < JARAK_NOMOR && Math.abs(d.y - t.y) < JARAK_NOMOR
      );
      if (tabrakan) {
        t.el.style.visibility = 'hidden';
        continue;
      }
      dipakai.push(t);
      t.el.style.visibility = 'visible';
      t.el.style.transform = `translate(${t.x}px, ${t.y}px) translate(-50%, -50%)`;
    }
  }

  /* --------------------------------------------------- penanda (i) -- */

  /** Gedung terpilih berubah. null berarti tidak ada yang terpilih. */
  setGedung(sifat) {
    this.id = sifat?.id ?? null;
    if (this.id == null) {
      if (this.penanda) this.penanda.hidden = true;
      this.tutup();
      return;
    }
    if (this.penanda) {
      this.penanda.hidden = false;
      this.penanda.setAttribute('aria-label', `Tampilkan informasi ${sifat.nama}`);
    }
    this._letakkanPenanda();
    if (this._terbuka) this._isi();
  }

  _letakkanPenanda() {
    if (!this.penanda) return;
    const t = this.lod2?.proyeksiPuncak(this.id, 3);
    if (!t || !t.diLayar) {
      this.penanda.style.visibility = 'hidden';
      return;
    }
    this.penanda.style.visibility = 'visible';
    this.penanda.style.transform = `translate(${t.x}px, ${t.y}px) translate(-50%, -100%)`;
  }

  /* ----------------------------------------------------------- popup -- */

  buka() {
    if (this.id == null || !this.popup) return;
    this._isi();
    this.popup.hidden = false;
    this._terbuka = true;
    this.popup.querySelector('#popup-tutup')?.focus();
  }

  tutup() {
    if (!this.popup) return;
    this.popup.hidden = true;
    this._terbuka = false;
  }

  _isi() {
    const sifat = this.buildings.indeks?.get(this.id);
    if (!sifat) return;
    const tangan = this.buildings.keterangan(this.id);

    this.popup.querySelector('#popup-nomor').textContent = `Gedung nomor ${this.id}`;
    this.popup.querySelector('#popup-judul').textContent = sifat.nama;

    this._isiFoto(tangan.foto);
    this._isiData(sifat, tangan);

    const catatan = this.popup.querySelector('#popup-catatan');
    const adaIsi = tangan.nama || tangan.departemen || tangan.fungsi;
    catatan.textContent = adaIsi
      ? (tangan.keterangan || '')
      : `Belum ada keterangan untuk gedung ini. Isi entri "${this.id}" di `
        + 'data/gedung-info.json, lalu muat ulang halaman.';
    catatan.hidden = !catatan.textContent;
  }

  _isiFoto(daftar) {
    const wadah = this.popup.querySelector('#popup-foto');
    wadah.textContent = '';

    if (!Array.isArray(daftar) || daftar.length === 0) {
      const kosong = document.createElement('p');
      kosong.className = 'popup__tanpafoto';
      kosong.textContent = 'Belum ada foto.';
      wadah.append(kosong);
      return;
    }

    for (const f of daftar) {
      if (!f?.berkas) continue;
      const sosok = document.createElement('figure');
      sosok.className = 'popup__bingkai';

      const img = document.createElement('img');
      img.src = f.berkas;
      img.alt = f.keterangan || '';
      img.loading = 'lazy';
      /* Berkas yang disebut di gedung-info.json belum tentu ada --
         berkas itu diisi tangan. Yang gagal dimuat dibuang dari DOM
         supaya tidak menyisakan kotak ikon rusak. */
      img.addEventListener('error', () => sosok.remove());
      sosok.append(img);

      if (f.keterangan) {
        const teks = document.createElement('figcaption');
        teks.textContent = f.keterangan;
        sosok.append(teks);
      }
      wadah.append(sosok);
    }
  }

  _isiData(sifat, tangan) {
    const dl = this.popup.querySelector('#popup-data');
    dl.textContent = '';

    const baris = [
      ['Departemen', tangan.departemen],
      ['Fungsi', tangan.fungsi],
      ['Jumlah lantai', tangan.lantai],
      ['Tahun', tangan.tahun],
      ['Tinggi bangunan', `${angka(sifat.tinggi)} m`],
      ['Elevasi tanah', `${angka(sifat.tanah)} m dpl`],
      ['Elevasi atap', `${angka(sifat.atap)} m dpl`],
    ];

    const banjir = this.buildings.banjir;
    if (banjir?.nyala) {
      const { tergenang, dalam } = banjir.periksaGedung(sifat);
      baris.push(['Genangan', tergenang ? `${angka(dalam, 2)} m di lantai dasar` : 'aman']);
    }

    for (const [nama, nilai] of baris) {
      const dt = document.createElement('dt');
      dt.textContent = nama;
      const dd = document.createElement('dd');
      const teks = nilai === 0 ? '0' : (nilai || '');
      dd.textContent = teks === '' ? KOSONG : String(teks);
      dd.classList.toggle('is-kosong', teks === '');
      dl.append(dt, dd);
    }
  }
}

function angka(v, desimal = 1) {
  return Number(v).toLocaleString('id-ID', {
    minimumFractionDigits: desimal,
    maximumFractionDigits: desimal,
  });
}
